# InterviewPilot

InterviewPilot helps Candidates prepare through voice-based Practice Interviews and feedback.

## Features

- Voice-based interview sessions with AI interviewer
- Mic check and audio setup flow
- Real-time transcription and response
- Post-interview scorecard with detailed feedback
- Responsive Practice/Progress workspace with system-aware light and dark themes

## Hosted demo analytics

The hosted demo at `voice.roshanvrazak.co.uk` uses self-hosted Umami for page
visits under the **InterviewPilot** website in the Homelab team. The tracker is
restricted to that hostname and excludes URL queries and fragments. It does not
track interview answers, transcripts, microphone audio, or form inputs. Session
replay is disabled. Local development does not send analytics.

## Stack

- **Frontend:** React + Vite + Tailwind CSS
- **Backend:** FastAPI (Python)
- **Infrastructure:** Docker Compose

## Getting Started

### Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Set GOOGLE_API_KEY in .env before starting.
python -m uvicorn app.main:app --reload
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

### Browser verification

```bash
cd frontend
npm ci
npm test -- --workers=2
npm run build
```

The deterministic suite uses synthetic microphone input and intercepted HTTP/
WebSocket services on isolated frontend port 3106. No credentials or running
backend are needed. See [fixture contracts and test setup](frontend/tests/README.md).

### Docker

```bash
docker-compose up
```
