# backend/app/routers/interview.py
import json
import asyncio
import uuid
import time
import logging
from jose import jwt
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from google.genai import types
from app.services.gemini_session import GeminiSessionManager
from app.services.evaluator import EvaluatorService
from app.services.session_store import session_store
from app.config import settings
from app.utils.prompts import INTERVIEWER_SYSTEM_PROMPT, ROLE_CONFIGS, DIFFICULTY_CONFIGS
from app.db import queries
from app.services.auth import SECRET_KEY, ALGORITHM

router = APIRouter()
session_manager = GeminiSessionManager()
evaluator = EvaluatorService()
logger = logging.getLogger(__name__)

@router.websocket("/ws/interview")
async def interview_ws(websocket: WebSocket):
    await websocket.accept()
    
    session_id = None
    session_data = None
    
    try:
        # Wait for the first message (should be "start" or "reconnect")
        message = await asyncio.wait_for(websocket.receive(), 15)
        if "text" in message:
            data = json.loads(message["text"])
            
            if data["type"] == "reconnect":
                session_id = data.get("session_id")
                session_data = session_store.get(session_id)
                if session_data and not session_data.get("completed"):
                    logger.info(f"Session reconnected: {session_id}")
                    # Update the websocket in the relay task if necessary
                    session_data["websocket"] = websocket
                    session_data["disconnected_at"] = None
                    # Restore transcript history
                    await websocket.send_json({
                        "type": "history", 
                        "history": session_data["transcript_history"]
                    })
                else:
                    logger.info(f"Reconnect failed, session not found: {session_id}")
                    await websocket.send_json({"type": "error", "code": "session_expired",
                                               "message": "This interview expired and cannot be resumed. Start a new practice."})
                    await websocket.close(code=1000)
                    return

            if data["type"] == "start":
                session_id = str(uuid.uuid4())
                logger.info(f"Starting new session: {session_id}")
                role_id = data.get("role_id", "software_engineer")
                difficulty = data.get("difficulty", "Medium")
                voice_name = data.get("voice_name", "Kore")
                job_description = data.get("job_description")
                token = data.get("token")
                
                user_id = None
                if token:
                    try:
                        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
                        user_id = payload.get("sub")
                    except jwt.JWTError:
                        logger.warning("Invalid or expired token received for WebSocket connection.")
                
                role_config = ROLE_CONFIGS.get(role_id, ROLE_CONFIGS["software_engineer"])
                diff_config = DIFFICULTY_CONFIGS.get(difficulty, DIFFICULTY_CONFIGS["Medium"])
                
                combined_config = {**role_config, **diff_config}
                system_prompt = INTERVIEWER_SYSTEM_PROMPT.format(**combined_config)

                if job_description:
                    system_prompt += f"\n\nContext: Use this JD for specific requirements: {job_description}"
                
                # Create DB session
                db_session_id = None
                try:
                    db_session_id = await asyncio.wait_for(queries.create_session(
                        role_id, 
                        role_config["role_name"], 
                        role_config["interview_type"],
                        user_id
                    ), 10)
                except Exception as e:
                    logger.error(f"DB Error creating session: {e}")

                # Connect to Gemini
                try:
                    logger.info(f"Attempting to connect to Gemini model: {session_manager.model}")
                    genai_session = await session_manager.connect(system_prompt, voice_name=voice_name)
                    # We enter the context here but the relay task will manage it
                    live_session = await asyncio.wait_for(genai_session.__aenter__(), 15)
                    logger.info("Successfully connected to Gemini Live session")
                except Exception as genai_err:
                    logger.error(f"Gemini Connection Error: {genai_err}", exc_info=True)
                    await websocket.send_json({"type": "error", "code": "upstream_unavailable",
                                               "message": "The interviewer service is unavailable. Retry or review your setup."})
                    await websocket.close(code=1011)
                    return
                
                session_data = {
                    "session_id": session_id,
                    "db_session_id": db_session_id,
                    "live_session": live_session,
                    "genai_session": genai_session,
                    "transcript_history": [],
                    "job_description": job_description,
                    "websocket": websocket,
                    "relay_task": None,
                    "completed": False,
                    "disconnected_at": None,
                    "audio_activity_started": False,
                    "candidate_turn_opened": False,
                    "interviewer_speaking": False,
                    "relay_ready": asyncio.Event(),
                    "writes": set(),
                    "start_time": time.time()
                }
                session_store.save(session_id, session_data)
                await websocket.send_json({"type": "session_id", "session_id": session_id})
                
                # Start relay task - this task now OWNS the session lifecycle
                relay_task = asyncio.create_task(relay_gemini_to_browser(session_id))
                session_data["relay_task"] = relay_task

                # Force the AI to start speaking immediately
                logger.info("Sending initial prompt to trigger AI greeting...")
                await asyncio.wait_for(session_data["relay_ready"].wait(), 5)
                await asyncio.wait_for(live_session.send_client_content(
                    turns=types.Content(
                        role="user",
                        parts=[types.Part(text="Hello, I am ready for my interview.")],
                    ),
                    turn_complete=True,
                ), 5)

            if not session_data:
                logger.warning("Session data missing, closing connection")
                await websocket.close(code=1000)
                return

            # Main WebSocket loop - just relays input
            while True:
                try:
                    message = await websocket.receive()
                except WebSocketDisconnect:
                    logger.info(f"WebSocket disconnected for session: {session_id}")
                    # Update session data to reflect missing websocket
                    if session_data and session_data.get("websocket") is websocket:
                        session_data["websocket"] = None
                        session_data["disconnected_at"] = time.time()
                    break

                if message.get("type") == "websocket.disconnect":
                    if message.get("code") == 1000 and session_data.get("websocket") is websocket:
                        await dispose_session(session_id, session_data)
                    break
                if session_data.get("websocket") is not websocket or session_data["completed"]:
                    break

                if "bytes" in message:
                    # Do not let microphone audio barge in while the
                    # interviewer is speaking: explicit activity turns treat it
                    # as an interruption and cut the reply off.
                    if session_data.get("interviewer_speaking"):
                        continue
                    try:
                        if not session_data["audio_activity_started"]:
                            await asyncio.wait_for(
                                session_data["live_session"].send_realtime_input(
                                    activity_start=types.ActivityStart()
                                ),
                                5,
                            )
                            session_data["audio_activity_started"] = True
                        await asyncio.wait_for(session_data["live_session"].send_realtime_input(
                            audio=types.Blob(data=message["bytes"], mime_type="audio/pcm;rate=16000")
                        ), 5)
                    except Exception as e:
                        logger.warning(f"Failed to send realtime input (session may be closed): {e}")
                        raise
                elif "text" in message:
                    data = json.loads(message["text"])
                    if data["type"] == "end":
                        logger.info(f"Session ended by user: {session_id}")
                        session_data["completed"] = True
                        await finalize_session(session_id, session_data)
                        break
                    elif data["type"] == "interrupted":
                        logger.info(f"Frontend sent 'interrupted' signal for session: {session_id}")
                        pass
                    elif data["type"] == "client_turn_complete":
                        logger.info(f"Frontend sent 'client_turn_complete' for session: {session_id}")
                        session_data["last_turn_complete_time"] = time.time()
                        try:
                            if session_data["audio_activity_started"]:
                                await asyncio.wait_for(
                                    session_data["live_session"].send_realtime_input(
                                        activity_end=types.ActivityEnd()
                                    ),
                                    5,
                                )
                                session_data["audio_activity_started"] = False
                        except Exception as e:
                            logger.error(f"Failed to send end_of_turn to Gemini: {e}")
                            raise
    
    except WebSocketDisconnect:
        # Don't delete the session on disconnect to allow reconnection
        logger.info(f"WebSocket disconnected (handled): {session_id}")
        pass
    except Exception as e:
        logger.error(f"WebSocket error in session {session_id}: {e}", exc_info=True)
        if session_data and not session_data.get("completed"):
            try:
                await websocket.send_json({"type": "error", "code": "session_failed", "message": "The interview could not continue. Start a new practice."})
            except Exception:
                pass
            await dispose_session(session_id, session_data)
    finally:
        if session_data and session_data.get("websocket") is websocket:
            session_data["websocket"] = None
            session_data["disconnected_at"] = time.time()


async def close_upstream(session_data):
    task = session_data.get("relay_task")
    if task and task is not asyncio.current_task() and not task.done():
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    if not session_data.get("upstream_closed"):
        session_data["upstream_closed"] = True
        try:
            await asyncio.wait_for(session_data["genai_session"].__aexit__(None, None, None), 5)
        except Exception:
            logger.warning("Upstream close failed")
    writes = list(session_data.get("writes", []))
    if writes:
        try:
            await asyncio.wait_for(asyncio.gather(*writes, return_exceptions=True), 10)
        except asyncio.TimeoutError:
            logger.warning("Transcript persistence timed out")
        session_data["writes"].clear()


async def dispose_session(session_id, session_data):
    await close_upstream(session_data)
    socket = session_data.get("websocket")
    if socket:
        try:
            await socket.close(code=1000)
        except Exception:
            pass
    session_store.delete(session_id)


async def finalize_session(session_id, session_data):
    # The receive owner marks completed before any await: End can only win once.
    try:
        # Give the upstream a bounded chance to flush its last transcription.
        # The relay remains the sole transcript writer until the final turn
        # boundary; an unresponsive service cannot hold End indefinitely.
        session_data["final_turn"] = asyncio.Event()
        try:
            await asyncio.wait_for(session_data["live_session"].send_client_content(turn_complete=True), 2)
            await asyncio.wait_for(session_data["final_turn"].wait(), 1)
        except Exception:
            pass
        await close_upstream(session_data)
        transcript = "\n".join(f"{row['speaker']}: {row['text']}" for row in session_data["transcript_history"])
        scorecard = await asyncio.wait_for(evaluator.generate_scorecard(transcript, session_data.get("job_description")), 60)
        saved = False
        if session_data.get("db_session_id"):
            try:
                await asyncio.wait_for(queries.save_scorecard(session_data["db_session_id"], scorecard.get("overall_score"), scorecard), 10)
                saved = True
            except Exception:
                logger.warning("Feedback available but persistence failed")
        await session_data["websocket"].send_json({"type": "scorecard", "data": scorecard, "history_saved": saved})
    except Exception:
        socket = session_data.get("websocket")
        if socket:
            try:
                await socket.send_json({"type": "error", "code": "evaluation_failed",
                                        "message": "Feedback could not be prepared. This interview cannot be retried; start a new practice."})
            except Exception:
                pass
    finally:
        await dispose_session(session_id, session_data)

async def relay_gemini_to_browser(session_id: str):
    session_data = session_store.get(session_id)
    if not session_data:
        logger.error(f"Relay task could not find session: {session_id}")
        return
        
    live_session = session_data["live_session"]
    genai_session = session_data["genai_session"]
    transcript_history = session_data["transcript_history"]
    db_session_id = session_data.get("db_session_id")
    start_time = session_data["start_time"]
    
    logger.info(f"Relay task started for session: {session_id}")
    
    try:
        session_data["relay_ready"].set()
        while True:
            async for response in live_session.receive():
                # IMPORTANT: Do not break the loop if websocket is temporarily missing
                # during a reconnection event.
                session_data = session_store.get(session_id)
                if not session_data:
                    logger.info(f"Relay loop: session_id {session_id} removed from store, exiting.")
                    break
                
                websocket = session_data.get("websocket")
                sc = response.server_content
                
                if sc:
                    if getattr(sc, 'interrupted', False):
                        session_data["interviewer_speaking"] = False
                        if websocket:
                            await websocket.send_json({"type": "interrupted"})
                    if getattr(sc, 'turn_complete', False):
                        session_data["interviewer_speaking"] = False
                        logger.info(f"Gemini Server reported: TURN COMPLETE")
                
                if sc and sc.model_turn:
                    for part in sc.model_turn.parts:
                        if part.inline_data:
                            # Log latency for the first chunk of a turn
                            last_tc = session_data.get("last_turn_complete_time")
                            if last_tc:
                                latency = (time.time() - last_tc) * 1000
                                logger.info(f"AI response latency: {latency:.2f}ms")
                                session_data["last_turn_complete_time"] = None # Reset so we only log once per turn

                            if websocket and not session_data["completed"]:
                                session_data["interviewer_speaking"] = True
                                try:
                                    await websocket.send_bytes(part.inline_data.data)
                                except Exception as e:
                                    logger.debug(f"Could not send bytes to websocket: {e}")
                
                if sc and sc.output_transcription:
                    text = sc.output_transcription.text
                    ts = int((time.time() - start_time) * 1000)
                    transcript_history.append({"speaker": "interviewer", "text": text, "timestamp": ts})
                    
                    if db_session_id:
                        session_data["writes"].add(asyncio.create_task(queries.record_transcript(db_session_id, "interviewer", text, ts)))
                    
                    if websocket:
                        try:
                            await websocket.send_json({"type": "transcript", "speaker": "interviewer", "text": text})
                        except Exception as e:
                            logger.debug(f"Could not send transcript to websocket: {e}")
                    
                if sc and sc.input_transcription:
                    text = sc.input_transcription.text
                    ts = int((time.time() - start_time) * 1000)
                    transcript_history.append({"speaker": "candidate", "text": text, "timestamp": ts})
                    
                    if db_session_id:
                        session_data["writes"].add(asyncio.create_task(queries.record_transcript(db_session_id, "candidate", text, ts)))
                    
                    if websocket:
                        try:
                            await websocket.send_json({"type": "transcript", "speaker": "candidate", "text": text})
                        except Exception as e:
                            logger.debug(f"Could not send input transcript to websocket: {e}")
                    
                if sc and getattr(sc, 'turn_complete', False):
                    if session_data.get("final_turn"):
                        session_data["final_turn"].set()
                    # Open the first candidate turn as soon as the greeting
                    # completes. This prevents a delayed browser audio chunk
                    # from making "Finish answer" a no-op.
                    if not session_data["candidate_turn_opened"] and not session_data["completed"]:
                        try:
                            await asyncio.wait_for(
                                live_session.send_realtime_input(
                                    activity_start=types.ActivityStart()
                                ),
                                5,
                            )
                            session_data["audio_activity_started"] = True
                            session_data["candidate_turn_opened"] = True
                        except Exception as e:
                            logger.warning(f"Could not open candidate audio turn: {e}")
                    if websocket:
                        try:
                            await websocket.send_json({"type": "turn_complete"})
                        except: pass
            
            # Check if session was deleted during the receive yield
            if not session_store.get(session_id):
                break
                
    except Exception as e:
        logger.error(f"Relay error for {session_id}: {e}", exc_info=True)
        if session_data.get("completed"):
            # End already owns terminal delivery. A closing upstream must not
            # close its browser or replace an available result with relay error.
            if session_data.get("final_turn"):
                session_data["final_turn"].set()
            return
        websocket = session_data.get("websocket")
        if websocket:
            try:
                await websocket.send_json({"type": "error", "code": "upstream_failed", "message": "The interviewer connection failed. Start a new practice."})
            except Exception:
                pass
        await dispose_session(session_id, session_data)

