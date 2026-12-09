# Integrated Candidate journey verification

## Deterministic checks (no model credentials)

From a clean checkout with Node 22.12+, Chromium and Python dependencies installed:

```sh
cd frontend
npm ci --ignore-scripts
PLAYWRIGHT_PORT=3113 npm test -- --workers=2
npm run build
```

Run browser commands **serially**: Playwright cleans `test-results` at startup,
even when a second invocation subsequently refuses the occupied server port.
Never reuse another server. Screenshots/traces contain synthetic data only and
remain ignored under `frontend/test-results/`.

From the repository root, using a Python environment with
`backend/requirements.txt` installed:

```sh
GOOGLE_API_KEY=synthetic \
DATABASE_URL=postgresql://synthetic:synthetic@127.0.0.1:1/synthetic \
PYTHONPATH=backend python -m unittest discover -s backend/tests -v
```

The browser suite uses real Chromium capture, AudioWorklet, playback and recording
with generated microphone input; HTTP and WebSocket endpoints are controlled
synthetic boundaries. `integrated.spec.ts` traverses full signed-in journeys with
Tab/Enter at 375/1440px, light/dark and reduced motion, checks axe at each major
screen, downloads feedback, checks actual history fields and units, signs out,
and repeats as a guest. Predecessor suites retain granular failure/race tests.

Backend tests exercise the real handler/store and three real Uvicorn/WebSocket
transport journeys, binding only newly allocated loopback ports. They cover
success, retained-session resume, final transcription flush, unchanged raw score,
evaluation failure and expired resume. Only upstream/evaluator/persistence
boundaries are fake. These are not evidence of real Google service availability
or real database transactions.

## Recorded verification evidence

Run on 2026-12-09 from the integration-based final-review worktree
(`dc59bec` ancestor), with synthetic credentials/data only:

* Backend suite:
  `GOOGLE_API_KEY=synthetic DATABASE_URL=postgresql://synthetic:synthetic@127.0.0.1:1/synthetic PYTHONPATH=backend /tmp/opencode/interviewpilot-venv/bin/python -m unittest discover -s backend/tests -v`
  — **16 tests passed**. The suite emitted expected synthetic-boundary traceback/log
  messages for exercised upstream failures; no test failed.
* Production build:
  `cd frontend && npm ci --ignore-scripts && npm run build`
  — **passed** (`tsc` and Vite production build completed). npm reported eight
  dependency audit findings (1 low, 2 moderate, 5 high), and the build reported
  stale Browserslist data and a Node deprecation warning; these are environment/
  dependency maintenance findings, not test failures.
* Complete browser suite:
  `cd frontend && PLAYWRIGHT_PORT=3194 npm test -- --workers=2`
  — **147 tests passed** in Chromium. The suite used synthetic HTTP/WebSocket
  boundaries and generated media; it did not use Google credentials or a live
  service. The first post-change run had one stale wording assertion; that test
  and the corresponding user-facing copy were corrected, then the full suite
  passed.
* Visual, keyboard, accessibility, and motion review: the passing suite exercised
  320/375px narrow layouts and 768/1024/1440px desktop layouts in light and dark
  themes, including reduced-motion cases, keyboard traversal/dialog focus and
  Escape/focus return, axe checks, responsive overflow/control checks, and the
  live transcript/audio states. No unexpected application console errors or
  network failures were reported by those browser checks. This is automated
  rendered-browser evidence rather than a subjective pixel-by-pixel design
  sign-off; no screenshots or traces were added to the repository.
* The optional real microphone/Gemini smoke was **not run**: no claim is made
  about live Google availability, quota, model response, or real database
  transactions.

## Optional real microphone/Gemini smoke — NOT part of tests

**Not run automatically.** This consumes Google quota and sends microphone speech
to Google. Run only after explicitly accepting that cost/privacy trade-off and
checking Live/evaluator model availability and quota. Use synthetic spoken
content, headphones, a dedicated browser profile, and no personal job description.
Never record screens, traces, HARs, environment output, credentials or raw logs.

1. Stop if ports **3113** or **8113** are already occupied; do not stop their
   owners. Install backend requirements in your own disposable virtualenv.
   Put your own Google credential only in the local ignored `backend/.env` or
   process environment; do not paste it into commands or versioned files.
   Existing model IDs and SDK/API-version setup are intentionally unchanged.
2. In `backend/`, explicitly opt in and launch a loopback backend with all Python
   logging disabled **before imports**, including existing credential-fragment
   logging. The dummy DB URL avoids contacting a real database; guest history is
   deliberately unavailable. Do not enable shell tracing or redirect output.

   ```sh
   INTERVIEWPILOT_LIVE_SMOKE=1 \
   DATABASE_URL=postgresql://synthetic:synthetic@127.0.0.1:1/synthetic \
   python - <<'PY'
   import os
   import logging
   if os.environ.get("INTERVIEWPILOT_LIVE_SMOKE") != "1":
       raise SystemExit("Explicit live-smoke opt-in required")
   logging.disable(logging.CRITICAL)
   import uvicorn
   uvicorn.run("app.main:app", host="127.0.0.1", port=8113,
               log_config=None, access_log=False, reload=False)
   PY
   ```

3. In another terminal, from `frontend/`, start:

   ```sh
   VITE_WS_URL=ws://127.0.0.1:8113/ws/interview \
   npm run dev -- --host 127.0.0.1 --port 3113 --strictPort
   ```

4. Open `http://127.0.0.1:3113` in the dedicated profile, allow microphone and
   select a role/difficulty. Stay a guest and use only pasted synthetic JD text
   if desired. Check input level → Start once → listen for real audio → speak
   synthetic content → mute/unmute → Finish answer → cancel End → confirm End.
   Confirm microphone release and either actual feedback or actionable failure.
   Check outcome/state and audible playback, **not exact model wording, numeric
   score, response time or account availability**. Stop after one short interview;
   do not repeatedly retry quota/service failures.
5. This WS-only invocation intentionally does **not** test account, document
   upload, Progress or PDF HTTP services: those still use legacy localhost:8000
   URLs, and backend CORS only allows the legacy origin. **Do not use those
   controls or probe ports 3000/8000**, which may belong to unrelated services.
   HTTP/export behavior is covered deterministically, not claimed live.
6. Close the dedicated browser and Ctrl-C only the two processes you launched.
   Record only a sanitized pass/fail, whether audio/transcript/End worked and
   service/model availability limitations. Never attach credentials, speech,
   raw backend logs, screenshots or environment files to reports.
