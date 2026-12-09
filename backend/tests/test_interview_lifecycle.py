"""Run: GOOGLE_API_KEY=synthetic PYTHONPATH=backend python -m unittest discover -s backend/tests."""
import asyncio
import json
import unittest
import socket
from contextlib import asynccontextmanager
from fastapi import FastAPI
import uvicorn
from websockets.asyncio.client import connect
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from app.routers import interview
from app.services.session_store import session_store


@asynccontextmanager
async def local_server():
    """Bind only a new loopback port; never reuse or stop another service."""
    app = FastAPI()
    app.include_router(interview.router)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, log_level="error", lifespan="off"))
        serving = asyncio.create_task(server.serve(sockets=[listener]))
        try:
            for _ in range(100):
                if server.started:
                    break
                if serving.done():
                    await serving
                await asyncio.sleep(.01)
            if not server.started:
                raise TimeoutError("Isolated Uvicorn did not start")
            yield f"ws://127.0.0.1:{port}/ws/interview"
        finally:
            server.should_exit = True
            await asyncio.wait_for(serving, 3)


async def event_of_type(ws, event_type):
    async with asyncio.timeout(3):
        while True:
            event = json.loads(await ws.recv())
            if event["type"] == event_type:
                return event


class Socket:
    def __init__(self):
        self.input = asyncio.Queue()
        self.output = asyncio.Queue()
        self.closed = False

    async def accept(self): pass
    async def receive(self): return await self.input.get()
    async def send_json(self, data): await self.output.put(data)
    async def send_bytes(self, data): pass
    async def close(self, **kwargs): self.closed = True
    def command(self, **data): self.input.put_nowait({"text": json.dumps(data)})


class Lifecycle(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        session_store.sessions.clear()
        session_store.last_seen.clear()
        self.responses = asyncio.Queue()
        async def receive():
            while True:
                yield await self.responses.get()
        self.live = SimpleNamespace(receive=receive, send_client_content=AsyncMock(), send_realtime_input=AsyncMock())
        async def finish_turn(**kwargs):
            if "turns" not in kwargs:
                await self.responses.put(SimpleNamespace(server_content=SimpleNamespace(
                    model_turn=None, output_transcription=None, input_transcription=None, turn_complete=True)))
        self.live.send_client_content.side_effect = finish_turn
        self.context = AsyncMock()
        self.context.__aenter__.return_value = self.live
        self.score = {"overall_score": 7.5, "summary": "Synthetic feedback"}
        self.patches = [
            patch.object(interview.session_manager, "connect", AsyncMock(return_value=self.context)),
            patch.object(interview.queries, "create_session", AsyncMock(return_value="db-1")),
            patch.object(interview.queries, "record_transcript", AsyncMock()),
            patch.object(interview.queries, "save_scorecard", AsyncMock()),
            patch.object(interview.evaluator, "generate_scorecard", AsyncMock(return_value=self.score)),
        ]
        for p in self.patches: p.start()
        self.addCleanup(lambda: [p.stop() for p in reversed(self.patches)])

    async def start(self):
        ws = Socket()
        task = asyncio.create_task(interview.interview_ws(ws))
        ws.command(type="start", role_id="software_engineer")
        ack = await asyncio.wait_for(ws.output.get(), 1)
        self.assertEqual(ack["type"], "session_id")
        return ws, task, ack["session_id"]

    async def test_end_evaluates_latest_transcript_once_and_preserves_raw_score(self):
        ws, task, sid = await self.start()
        sc = SimpleNamespace(model_turn=None, output_transcription=None,
                             input_transcription=SimpleNamespace(text="Final answer"), turn_complete=False)
        await self.responses.put(SimpleNamespace(server_content=sc))
        self.assertEqual((await ws.output.get())["text"], "Final answer")
        ws.command(type="end")
        ws.command(type="end")
        result = await asyncio.wait_for(ws.output.get(), 1)
        if result["type"] == "turn_complete":
            result = await asyncio.wait_for(ws.output.get(), 1)
        await asyncio.wait_for(task, 1)
        self.assertEqual(result["type"], "scorecard")
        self.assertEqual(result["data"]["overall_score"], 7.5)
        interview.evaluator.generate_scorecard.assert_awaited_once()
        self.assertIn("Final answer", interview.evaluator.generate_scorecard.call_args.args[0])
        interview.queries.save_scorecard.assert_awaited_once_with("db-1", 7.5, self.score)
        self.context.__aexit__.assert_awaited_once()
        self.assertIsNone(session_store.get(sid))
        self.assertTrue(ws.closed)

    async def test_expired_reconnect_never_starts(self):
        ws = Socket()
        ws.command(type="reconnect", session_id="expired")
        await interview.interview_ws(ws)
        result = await ws.output.get()
        self.assertEqual(result["code"], "session_expired")
        interview.queries.create_session.assert_not_awaited()

    async def test_end_drains_final_transcription_before_snapshot(self):
        ws, task, sid = await self.start()
        async def flush(**kwargs):
            sc = SimpleNamespace(model_turn=None, output_transcription=None,
                                 input_transcription=SimpleNamespace(text="Last flushed words"), turn_complete=True)
            await self.responses.put(SimpleNamespace(server_content=sc))
        self.live.send_client_content.side_effect = flush
        ws.command(type="end")
        while True:
            result = await asyncio.wait_for(ws.output.get(), 5)
            if result["type"] == "scorecard":
                break
        await task
        self.assertIn("Last flushed words", interview.evaluator.generate_scorecard.call_args.args[0])

    async def test_unresponsive_final_turn_cannot_hold_end_forever(self):
        ws, task, sid = await self.start()
        self.live.send_client_content.side_effect = None
        ws.command(type="end")
        result = await asyncio.wait_for(ws.output.get(), 2)
        await asyncio.wait_for(task, 1)
        self.assertEqual(result["type"], "scorecard")
        self.assertIsNone(session_store.get(sid))
        self.context.__aexit__.assert_awaited_once()

    async def test_upstream_close_during_end_does_not_steal_finalization(self):
        ws, task, sid = await self.start()
        async def close_during_flush(**kwargs):
            await self.responses.put(RuntimeError("synthetic upstream closed"))
        self.live.send_client_content.side_effect = close_during_flush
        ws.command(type="end")
        result = await asyncio.wait_for(ws.output.get(), 2)
        await asyncio.wait_for(task, 2)
        self.assertEqual(result["type"], "scorecard")
        interview.evaluator.generate_scorecard.assert_awaited_once()
        self.context.__aexit__.assert_awaited_once()

    async def test_upstream_input_failure_is_actionable_and_releases_session(self):
        ws, task, sid = await self.start()
        self.live.send_realtime_input.side_effect = RuntimeError("synthetic upstream failure")
        ws.input.put_nowait({"bytes": b"\x00\x00"})
        result = await asyncio.wait_for(ws.output.get(), 1)
        await asyncio.wait_for(task, 1)
        self.assertEqual(result["code"], "session_failed")
        self.assertTrue(ws.closed)
        self.assertIsNone(session_store.get(sid))
        self.context.__aexit__.assert_awaited_once()

    async def test_persistence_failure_does_not_lose_feedback(self):
        ws, task, sid = await self.start()
        interview.queries.save_scorecard.side_effect = RuntimeError("synthetic DB failure")
        ws.command(type="end")
        result = await asyncio.wait_for(ws.output.get(), 1)
        if result["type"] == "turn_complete":
            result = await asyncio.wait_for(ws.output.get(), 1)
        await task
        self.assertEqual(result["type"], "scorecard")
        self.assertFalse(result["history_saved"])
        self.assertEqual(result["data"], self.score)
        self.assertIsNone(session_store.get(sid))

    async def test_evaluation_failure_is_terminal(self):
        ws, task, sid = await self.start()
        interview.evaluator.generate_scorecard.side_effect = RuntimeError("synthetic evaluation failure")
        ws.command(type="end")
        result = await asyncio.wait_for(ws.output.get(), 1)
        if result["type"] == "turn_complete":
            result = await asyncio.wait_for(ws.output.get(), 1)
        await task
        self.assertEqual(result["code"], "evaluation_failed")
        interview.queries.save_scorecard.assert_not_awaited()
        self.context.__aexit__.assert_awaited_once()
        self.assertIsNone(session_store.get(sid))
        self.assertTrue(ws.closed)

    async def test_disconnect_expiry_cancels_blocked_receive_and_closes_upstream(self):
        ws, task, sid = await self.start()
        ws.input.put_nowait({"type": "websocket.disconnect", "code": 1006})
        await task
        self.assertIsNotNone(session_store.get(sid))
        await session_store.cleanup(max_age=-1)
        self.assertIsNone(session_store.get(sid))
        self.context.__aexit__.assert_awaited_once()
        interview.evaluator.generate_scorecard.assert_not_awaited()

    async def test_resume_history_and_old_socket_disconnect_do_not_detach_new_socket(self):
        old, old_task, sid = await self.start()
        new = Socket()
        new.command(type="reconnect", session_id=sid)
        new_task = asyncio.create_task(interview.interview_ws(new))
        self.assertEqual((await new.output.get())["type"], "history")
        old.input.put_nowait({"type": "websocket.disconnect", "code": 1006})
        await old_task
        self.assertIs(session_store.get(sid)["websocket"], new)
        new.command(type="end")
        result = await asyncio.wait_for(new.output.get(), 1)
        if result["type"] == "turn_complete":
            result = await asyncio.wait_for(new.output.get(), 1)
        self.assertEqual(result["type"], "scorecard")
        await new_task
        interview.evaluator.generate_scorecard.assert_awaited_once()

    async def test_intentional_navigation_releases_upstream_without_evaluation(self):
        ws, task, sid = await self.start()
        ws.input.put_nowait({"type": "websocket.disconnect", "code": 1000})
        await task
        self.assertIsNone(session_store.get(sid))
        self.context.__aexit__.assert_awaited_once()
        interview.evaluator.generate_scorecard.assert_not_awaited()

    async def test_real_websocket_smoke_on_isolated_loopback(self):
        async with local_server() as url:
            async with connect(url, open_timeout=2) as ws:
                await ws.send(json.dumps({"type": "start", "role_id": "software_engineer"}))
                ack = json.loads(await asyncio.wait_for(ws.recv(), 2))
                self.assertEqual(ack["type"], "session_id")
                await ws.send(json.dumps({"type": "end"}))
                result = json.loads(await asyncio.wait_for(ws.recv(), 2))
                if result["type"] == "turn_complete":
                    result = json.loads(await asyncio.wait_for(ws.recv(), 2))
                self.assertEqual(result["data"]["overall_score"], 7.5)
                self.assertTrue(result["history_saved"])
                await asyncio.wait_for(ws.wait_closed(), 2)
                self.assertIsNone(session_store.get(ack["session_id"]))

    async def test_real_transport_resume_flush_and_raw_feedback(self):
        async with local_server() as url:
            async with connect(url) as old:
                await old.send(json.dumps({"type": "start", "role_id": "frontend_developer",
                                           "difficulty": "Hard", "voice_name": "Puck",
                                           "job_description": "Synthetic job context"}))
                sid = (await event_of_type(old, "session_id"))["session_id"]
                await self.responses.put(SimpleNamespace(server_content=SimpleNamespace(
                    model_turn=None, output_transcription=SimpleNamespace(text="Saved speech."),
                    input_transcription=None, turn_complete=False)))
                self.assertEqual((await event_of_type(old, "transcript"))["text"], "Saved speech.")
                # Real abnormal disconnect retains the session for explicit resume.
                await old.close(code=1011)
            async with connect(url) as resumed:
                await resumed.send(json.dumps({"type": "reconnect", "session_id": sid}))
                history = await event_of_type(resumed, "history")
                self.assertEqual([row["text"] for row in history["history"]], ["Saved speech."])
                await resumed.send(b"\x01\x00" * 160)
                async def flush(**kwargs):
                    await self.responses.put(SimpleNamespace(server_content=SimpleNamespace(
                        model_turn=None, output_transcription=None,
                        input_transcription=SimpleNamespace(text="Final flushed answer."), turn_complete=True)))
                self.live.send_client_content.side_effect = flush
                await resumed.send(json.dumps({"type": "end"}))
                result = await event_of_type(resumed, "scorecard")
                self.assertEqual(result["data"]["overall_score"], 7.5)
                await asyncio.wait_for(resumed.wait_closed(), 2)
            interview.session_manager.connect.assert_awaited_once()
            interview.queries.create_session.assert_awaited_once()
            interview.evaluator.generate_scorecard.assert_awaited_once()
            transcript, context = interview.evaluator.generate_scorecard.call_args.args
            self.assertIn("Saved speech.", transcript)
            self.assertIn("Final flushed answer.", transcript)
            self.assertEqual(context, "Synthetic job context")
            self.assertEqual(self.live.send_realtime_input.await_count, 1)
            self.context.__aexit__.assert_awaited_once()
            self.assertIsNone(session_store.get(sid))

    async def test_real_transport_evaluation_failure_then_expired_resume(self):
        interview.evaluator.generate_scorecard.side_effect = RuntimeError("Synthetic failure")
        async with local_server() as url:
            async with connect(url) as ws:
                await ws.send(json.dumps({"type": "start", "role_id": "software_engineer"}))
                sid = (await event_of_type(ws, "session_id"))["session_id"]
                await ws.send(json.dumps({"type": "end"}))
                result = await event_of_type(ws, "error")
                self.assertEqual(result["code"], "evaluation_failed")
                await asyncio.wait_for(ws.wait_closed(), 2)
            async with connect(url) as expired:
                await expired.send(json.dumps({"type": "reconnect", "session_id": sid}))
                self.assertEqual((await event_of_type(expired, "error"))["code"], "session_expired")
                await asyncio.wait_for(expired.wait_closed(), 2)
            interview.queries.create_session.assert_awaited_once()
            interview.queries.save_scorecard.assert_not_awaited()
            self.context.__aexit__.assert_awaited_once()
            self.assertIsNone(session_store.get(sid))
