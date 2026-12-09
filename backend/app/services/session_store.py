# backend/app/services/session_store.py
import time
from typing import Dict, Any

class SessionStore:
    def __init__(self):
        self.sessions: Dict[str, Any] = {}
        self.last_seen: Dict[str, float] = {}

    def save(self, session_id: str, session: Any):
        self.sessions[session_id] = session
        self.last_seen[session_id] = time.time()

    def get(self, session_id: str):
        if session_id in self.sessions:
            return self.sessions[session_id]
        return None

    def delete(self, session_id: str):
        if session_id in self.sessions:
            del self.sessions[session_id]
            del self.last_seen[session_id]

    async def cleanup(self, max_age: int = 60):
        from app.routers.interview import dispose_session
        now = time.time()
        expired = [sid for sid, data in self.sessions.items()
                   if data.get("disconnected_at") is not None and now - data["disconnected_at"] > max_age]
        for sid in expired:
            await dispose_session(sid, self.sessions[sid])

session_store = SessionStore()
