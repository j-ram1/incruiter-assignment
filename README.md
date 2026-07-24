# Catch the Invisible AI Cheater

**Zero-install, in-browser detection of hidden AI interview-copilot overlays** (Cluely / Parakeet / FinalRound-style), built for the InCruiter *Interview Integrity* challenge.

We cannot see a stealth overlay — that's what it's built to defeat. So we don't try. Instead we detect the **behaviour the cheating causes**, captured entirely inside a normal interview web page (with consent), and fuse several weak signals into one explainable **risk score** for a human reviewer.

---

## Run it (one command)

```bash
npm install && npm start
```

Then open:

- **Candidate (mock interview):** http://localhost:3000/candidate.html
- **Reviewer dashboard:** http://localhost:3000/reviewer.html

Use **Chrome or Edge** (needs the Web Speech API for transcription + camera). Put the two pages side by side (or on two screens) to watch the risk update live.

## Live deployment (hosted demo)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/j-ram1/incruiter-assignment)

The app needs **HTTPS** (browsers only allow camera/mic on secure origins) and **WebSockets** (live reviewer dashboard), so it deploys as a Render **Web Service** via the included [`render.yaml`](render.yaml):

1. Click the button above (or render.com → *New + → Blueprint* → pick this repo) and approve.
2. Render builds with `npm install` and runs `npm start` — no other config needed.
3. Your demo URLs become:
   - `https://<your-app>.onrender.com/candidate.html` (interview)
   - `https://<your-app>.onrender.com/reviewer.html` (reviewer dashboard)
   - `https://<your-app>.onrender.com/presentation.html` (pitch deck)
4. *(Optional)* Add the `AZURE_OPENAI_*` environment variables in the Render dashboard to enable the Azure judge; without them the offline heuristic judge runs automatically.

> **Free-tier note:** the instance sleeps after ~15 min idle and takes ~30–60 s to wake — open the URL a few minutes before demoing/judging.

### Optional: Azure OpenAI answer judge
The "answer reads like verbatim AI" signal uses Azure OpenAI if configured, and **falls back to an offline heuristic automatically** if not — the demo runs either way.

```bash
cp .env.example .env      # then fill in your Azure values
```
```
AZURE_OPENAI_ENDPOINT=https://YOUR-RESOURCE.openai.azure.com
AZURE_OPENAI_API_KEY=...
AZURE_OPENAI_DEPLOYMENT=gpt-4o-mini
AZURE_OPENAI_API_VERSION=2024-08-01-preview
```
The reviewer/candidate header shows which judge is active (`judge: azure-openai` or `judge: offline-heuristic`).

---

## Demo script (flags a cheating scenario live)

1. `npm start`, open the **candidate** page and the **reviewer** dashboard side by side.
2. On the candidate green-room screen, enter a name, keep camera + mic consent, and click **Join interview**. The interview looks like a normal video call (interviewer tile + your self-view); detection runs silently in the background — the candidate never sees a score.
3. **Honest run:** when Priya finishes asking, the **Answer** button goes live — just speak your reply in your own words, then click **Done answering**. On the reviewer dashboard the risk stays **CLEAN**.
4. **Cheating run:** open the discreet **⚙ menu** (bottom-left) → tick **“Act as a cheater.”** Now after each question a **simulated AI copilot** (bottom-right, Cluely-style) "thinks" then shows an answer — read it aloud, then click **Done answering**.
   - This reproduces a real copilot *without installing one*: your **behaviour** (a silent gap before answering, reading-gaze, read-aloud cadence, AI-essay text) is detected for real.
   - The reviewer dashboard flags a **COPILOT SIGNATURE** and the score climbs to **HIGH-RISK**.

> There's also a headless check of the scoring logic (no browser/camera needed):
> `PORT=3100 npm start` in one shell, then `node test.mjs` — prints an honest vs. cheating session (≈26 *clean* vs ≈92 *high-risk*).

---

## How detection works

A listen-then-feed copilot leaves a behavioural fingerprint. We capture four consented, independent signals in-browser and **fuse** them:

| Signal | What we measure | Why it's a tell |
|---|---|---|
| **Reading-gaze** (MediaPipe FaceLandmarker) | horizontal eye-scan energy + held off-camera gaze while speaking | reading fed text ≠ recalling from memory |
| **Answer-onset latency** (Web Audio VAD) | silent gap between question end and first speech | the copilot must hear → generate → be read |
| **Read-aloud cadence** (Web Audio) | pause rate + loudness steadiness + filler-word rate | reading is steady and filler-free |
| **Answer authenticity** (Azure OpenAI / heuristic) | "does the transcript read like verbatim AI?" | copilots emit written-not-spoken essays |

Plus four **low-weight context** signals (laptop-focused): tab-focus loss, extra-display presence, an un-maximized / side-docked interview window, and leaving fullscreen mid-question. These are **capped** so they can add at most a small nudge — by design they can *never* move an honest candidate above "clean" on their own; they only sharpen the correlation (see limits below).

### The key idea: correlation, not any single signal
Any one signal has an innocent explanation. The **signature of a copilot is these signals correlating on the *same* answer** — a silent gap, *then* fluent reading-gaze delivery of AI-essay text. The scorer rewards that co-occurrence and produces **clean / suspicious / high-risk**, never a yes/no verdict.

See [`server/risk.js`](server/risk.js) for the exact weights and fusion logic, and [`WRITEUP.md`](WRITEUP.md) for the one-page summary and honest coverage/limits.

---

## Architecture

```
Browser (candidate.html)                    Node server                 Browser (reviewer.html)
─ getUserMedia (cam/mic, consented)          ─ Express REST + WS         ─ live WebSocket feed
─ gaze.js   → reading likelihood      ──►    ─ risk.js  fusion/scoring   ─ risk gauge + states
─ vad.js    → latency + cadence        POST  ─ judge.js Azure/heuristic  ─ per-signal breakdown
─ Web Speech→ transcript                     (server gets only            ─ per-answer analysis
─ focus/display events                        scores + transcript)        ─ evidence timeline
```

## Privacy
Consent is explicit and per-capability. **No raw video or audio ever reaches our server** — camera frames (gaze) and audio timing/cadence are processed in the browser; only derived scores (0–1) and the answer transcript (needed for the authenticity judge) are sent up. Sessions are in-memory only.

> **Honest caveat:** the transcript is produced by the browser's built-in speech recognition (Chrome's Web Speech API), which streams microphone audio to Google's cloud speech service. So audio *does* leave the device via that path, even though our own server never receives it. For a fully-local guarantee, swap in server-side **Whisper/Vosk** (documented as a next step).

## What it can't catch (honest)
Memorised/paraphrased answers, an audio-only earpiece with no reading, or a candidate who reads very naturally. A second monitor or occasional tab-switching **will not** flag on their own. This is a reviewer aid, not an automatic gate.

## Credits / open-source used
- [MediaPipe Tasks Vision – FaceLandmarker](https://developers.google.com/mediapipe) (Apache-2.0), loaded from CDN
- [Express](https://expressjs.com/), [ws](https://github.com/websockets/ws), [dotenv](https://github.com/motdotla/dotenv) (MIT)
- Browser Web Speech API & Web Audio API (native)
