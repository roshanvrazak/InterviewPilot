# Deterministic browser checks

Full integrated journey commands, isolation notes and the strictly opt-in
real microphone/Gemini smoke are in [`docs/verification.md`](../../docs/verification.md).

From `frontend/`:

```sh
npm ci
npm test -- --workers=2
npm run build
```

Tests start an isolated Vite server on **127.0.0.1:3106**, using strict-port mode
and refusing to reuse an existing server. Set `PLAYWRIGHT_PORT` for another
unoccupied port. Never reuse 3000/8000 (unrelated services).

The test dependencies require Node 22.12+ (verified here with Node 26).
The default Chromium executable is `/usr/bin/chromium`; override it with
`PLAYWRIGHT_CHROMIUM_PATH` where needed. No backend, database, model credentials,
paid service, or real voice recording is needed.

## Shared seams

Import `test` and `expect` from `./fixtures`. Request the `service` fixture to
install HTTP and WebSocket routes **before** navigating. These intercept the
existing service URLs, including currently hardcoded localhost URLs; they never
connect to the real backend. New HTTP requests must get explicit fixture data.
Tests may override individual HTTP routes after fixture installation.

- Auth fixtures use synthetic accounts/tokens. Sign in through the real form.
- History/analytics use the actual API contracts (empty by default).
- Document upload returns synthetic text; PDF export returns a synthetic download
  payload, not a PDF-rendering integration test.
- `service.messages` captures outbound JSON strings and binary PCM buffers.
- A real `start` message receives a synthetic `session_id`.
- `service.send(event)`, `service.audio(Buffer)`, and `service.close()` drive
  server events explicitly; no replacement WebSocket class/test-only UI routes.
- `service.feedbackOnEnd(scorecard)` controls the result sent on `end`.
  This baseline response is immediate, exercising the existing recorder/result
  ordering. The guest test also sends a result after End is observed and the
  ending screen is painted. Later lifecycle/feedback slices must cover missing
  recordings and terminal failure; this fixture does **not** prove backend
  finalization works.
- Chromium receives generated, non-silent 48kHz mono WAV input from
  `node_modules/.cache/interviewpilot-media/`. The actual getUserMedia, AudioContext,
  AudioWorklet and MediaRecorder paths remain in use. Context grants microphone;
  denial tests should explicitly change browser permissions in an isolated context.
- Guest flow enters practice with the single final Start interview action.

Shell tests cover theme initialization/override persistence, live system changes,
keyboard skip navigation, guest and signed-in navigation, axe accessibility,
reduced-motion and widths 320/768/1024/1440 in both themes. Guest journey checks
actual PCM delivery, transcript events, Finish answer wire message and feedback.
The live indicator is now a compact static icon, with no animated canvas.
Synthetic screenshots/traces stay in ignored
`test-results/`; inspect screenshots as well as passing assertions.

## Progress and recent practice

Run the ticket-12 slice on its isolated port:

```sh
PLAYWRIGHT_PORT=3112 npm test -- tests/progress.spec.ts --workers=2
```

These tests sign in through the real form and override only the existing HTTP
endpoints. History fixtures use `role_name`, `interview_type`, `started_at`,
`status` and `overall_score`. The database default `active` means incomplete
history, not proof of a currently live interview. Only completed rows display
available scores. Analytics' `total_interviews` counts completed interviews;
scores remain on the persisted 0–10 scale, including numeric zero. No completed
interviews means no average, not a fabricated zero score.

Coverage includes Practice's three most recent rows, full Progress history,
empty/loading/error/retry states, independent endpoint availability, malformed
data, expired sign-in without navigation, pending responses after logout/account
change, guest privacy, keyboard controls, axe, both themes and four viewport
widths with reduced motion. No historical report, trend or recording-detail
capability is implied. Screenshots are synthetic and stay in `test-results/`.

## Design contract

The shell's job is to orient a Candidate and get them into practice, not advertise.
Use warm neutral surfaces, readable secondary text, restrained teal, shared
`btn-primary`/`btn-secondary` states, and `aria-current` plus underline for active
navigation. The narrow header wraps rather than hiding Practice/Progress behind
a menu. Do not add fictional recent activity, metrics, or guest-history attachment.
Global tokens and solid surfaces keep the incremental screens usable; live,
feedback, account and Progress behavior remain with their dedicated tickets.

`App.tsx` owns the single `navigateTo` seam. Recovery #9 should attach its active
practice confirmation and resource lifecycle there, including account actions.
No new router or backend lifecycle changes were introduced by the shell.

## One-start setup (#7)

Run in an isolated worktree: `PLAYWRIGHT_PORT=3107 npm test -- --workers=2`.
The production path is role → difficulty → optional job description → microphone
check → **Start interview**; there is no second start screen. App owns the draft,
so Back, account/Progress navigation and recoverable retries retain it.

`setup.spec.ts` and `setup-upload.spec.ts` cover the setup controls, all four roles
and three difficulties, supported voice payloads, signed-in/guest continuity,
PDF/DOCX success/pending/failure/manual fallback, stale response cancellation,
real Chromium microphone denial/retry and native input levels, StrictMode single
start, failed acquisition/connection cleanup, and responsive keyboard/axe checks.
`media-observer.ts` observes native media streams and AudioContexts. The late
acquisition test delays returning **real acquired media**, not a replacement
stream; release assertions observe real track/context states. Permission tests
use CDP `Browser.setPermission` scoped to the test's browserContextId.
Guest completion also checks that owned media is released.

Voice identifiers: the backend passes `voice_name` unchanged into
`google.genai.types.PrebuiltVoiceConfig`. The existing default **Kore** is shown in
[Google's Live guide](https://ai.google.dev/gemini-api/docs/live-guide#change-voice-and-language);
**Kore** and **Puck** are explicitly listed in
[Google's Live supported voices](https://cloud.google.com/vertex-ai/generative-ai/docs/live-api/configure-language-voice#voices-supported).
The existing 2.5 native-audio model uses the documented 30-preset voice family;
no model/API migration is included. Removed unverified Aoife/Charli/Fenris UI
options (the documented identifiers include Aoede/Fenrir, not those spellings).
No previews or invented personality claims. This verifies documented IDs and wire
configuration, not a paid/live-service audition.

The JD request optionally honors `VITE_API_URL`; its default and multipart
`POST /api/parse-jd` contract are unchanged. No other HTTP endpoints are migrated.
Browser service fixtures never connect to the unrelated localhost:8000 service.

## Account checks (#11)

`account.spec.ts` uses the real forms and synthetic HTTP responses to check native
validation, login form encoding, registration JSON, independent pending/success/error
feedback, duplicate prevention, failure retry, form switching and request cancellation.
Registration retains the existing explicit sign-in step; it does not silently sign in.
Failures retain email but clear passwords and never render service-provided details.
The suite also checks guest live completion without account requests/prompts, sign-out,
keyboard focus, axe and 320/768/1024/1440px light/dark reduced-motion layouts.

Run on an isolated account-slice port with:

```sh
PLAYWRIGHT_PORT=3111 npm test -- tests/account.spec.ts --workers=2
```

Account success remains visible until the Candidate continues to Practice or uses
workspace navigation. Setup persistence and active-navigation confirmation belong to
their shared App owners; these tests do not claim the pre-existing lifecycle or
backend authentication implementation has been redesigned.

## Readable live practice (#8)

Run: `PLAYWRIGHT_PORT=3108 npm test -- live.spec.ts --workers=2`.

The screen's job is following the conversation and controlling transmission:
latest streamed AI interviewer speech stays visible, desktop transcript sits
alongside it by default, and mobile uses a native modal transcript with explicit
keyboard containment, Escape, close and trigger focus return. Distraction-free
mode hides the desktop panel, not the speech or transcript access. Reuse existing
warm-neutral/teal tokens in both themes; reject glowing orbs, fake question counts,
and inferred question/category alignment.

`live.spec.ts` uses actual native capture/playback and controlled WS events:
source completion (not `turn_complete`) ends speaking; buffered chunks stay
speaking until drained. Raw transcript chunks concatenate verbatim, including
spaces supplied by the service. `turn_complete` separates the next turn;
restored history coalesces adjacent same-speaker chunks by the same rule. History
has no turn-boundary metadata, so no additional boundaries are invented.
Transcript text is deliberately not an ARIA live region; concise audio statuses
are announced instead. Auto-scroll follows only while already near the tail.

Tests check outbound PCM silence during mute and resumption without another
capture/start, keyboard Finish answer without End, disconnected/non-listening
state, restored speaker grouping, scroll preservation, reversible focus mode,
empty/delayed speech, modal keyboard focus and axe. Both themes at
320/768/1024/1440px use reduced motion and synthetic screenshots. Short bounded
observation windows test the *absence* of outbound audio; they do not synchronize
server transcript delivery.

Lifecycle remains deliberately separate: #9 owns End confirmation, reconnect,
expired-session handling, safe exit and backend finalization; #10 owns feedback
and optional recordings. Existing End behavior is retained. The current page
stops queued speech on disconnect and gates outgoing PCM/Finish on active
connection, without introducing another retry/session owner. `interrupted` stops
queued playback if sent, but this slice does not change the backend relay.

## Recovery and safe exits (#9)

`recovery.spec.ts` exercises explicit session resume (never a second Start),
handshake-gated PCM, capped retry, expired-session failure, End confirmation,
evaluation failure, closed preparation connection, feedback without a recorder,
native beforeunload protection and guarded workspace navigation. Native dialogs
trap Tab, support Escape/focus return, and are checked with axe and narrow/light/
dark/reduced-motion layouts. Existing setup/account/guest tests now confirm the
new in-app destructive actions rather than accepting `window.confirm`.

Run with `PLAYWRIGHT_PORT=3109 npm test -- --workers=2`.
Fixtures prove browser behavior, not backend evaluation: the separate
`backend/tests/test_interview_lifecycle.py` suite exercises that owner, including
real Uvicorn transport journeys on newly allocated loopback ports with fake external services.

Feedback handoff carries `hadJobDescription`, `historySaved` (database persistence
only), optional Candidate microphone `audioBlob`, and legacy unaligned `segments`.
It waits at most one second for native recorder flush; recording is never a
prerequisite for feedback. There is no evaluation retry or historical-detail API.

## Improvement-first feedback (#10)

Run: `PLAYWRIGHT_PORT=3110 npm test -- feedback.spec.ts guest-flow.spec.ts --workers=2`.

Feedback follows the existing warm-neutral/teal workspace: actionable provided
tips/gaps first, actual summary next, plain /10 scores/category feedback, then
whole Candidate microphone recording. No inferred strengths, letter grades,
readiness/relevance claims or category-index replay. Generated text is treated
as text; absent/malformed optional fields are omitted or labeled unavailable.
Numeric zero is a score; null, strings, nonfinite and out-of-range values are not.
JD match is independently 0–100 and only displayed/exported with JD context.

`ScorecardPage` accepts optional `hadJobDescription`; an explicit boolean wins
over `scorecard.hadJobDescription === true`. Absent context means no JD claims.
`scorecard.audioBlob` is optional transient media, not part of the PDF payload.
Object URLs are revoked on replacement/unmount or after download; pending export
is guarded against duplicate requests and aborted when leaving feedback.
Native audio controls play only the Candidate microphone, not interviewer audio;
missing/empty/unsupported/corrupt media leaves feedback and export available.

Tests use real App navigation, capture/worklet/MediaRecorder and controlled
HTTP/WS responses, with narrow native recorder-output fault injection for empty
and corrupt blobs. They cover ordering, numeric units, optional fields, separate
JD percentages, playback via keyboard, PDF pending/failure/repeated download,
serialized payload, native object-URL cleanup, another guest practice, heading
focus, axe and 320/768/1024/1440 light/dark reduced-motion screenshots.
PDF HTTP fixtures are synthetic artifacts, not evidence of a running backend.
The PDF generator public boundary has a separate defensive generation check:

```sh
# From backend/, with requirements installed in your Python environment:
python -m unittest discover -s tests -p test_pdf_generator.py
```

#9 owns feedback preparation/failure, result/recording arrival races, recovery,
App context handoff and terminal cleanup. Fixture feedback does not prove Gemini
evaluation/finalization. No test-only routes or production shortcuts are added.
