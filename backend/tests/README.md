# Deterministic lifecycle verification

Use a disposable environment with `backend/requirements.txt` installed:

```sh
GOOGLE_API_KEY=synthetic \
DATABASE_URL=postgresql://synthetic:synthetic@127.0.0.1:1/synthetic \
PYTHONPATH=backend python -m unittest discover -s backend/tests -v
```

No real Google or database credentials are needed. Upstream, evaluation and
persistence are replaced at their external service boundaries. Tests drive the
real WebSocket handler and process-local store; three tests additionally use real
Uvicorn/WebSocket connections on newly allocated loopback ports (no server reuse).
See `docs/verification.md` for full journey commands and strictly optional live smoke.

End requests the final turn with a bounded transcription flush, cancels/awaits
the upstream relay, closes its context, drains bounded pending
transcript writes, evaluates a transcript snapshot once (60-second limit), saves
the raw score and completed status transactionally, and emits the existing
`scorecard` event. `history_saved` reports database persistence separately; it
does not attach guest practice to an account. Evaluation failure is terminal.

Reconnect only restores an existing non-finalizing session. `session_expired`
never falls through to Start. Abnormal connection loss retains the session for
five minutes measured from disconnect; relay traffic cannot extend that window.
Normal client close (1000) intentionally releases upstream without evaluation.
Shutdown and expiry explicitly cancel blocked receive tasks and close contexts.
