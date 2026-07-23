# Catch the Invisible AI Cheater — 1-page write-up

## What I built
A **zero-install web tool** that detects, during a live interview, when a candidate is using a hidden AI-copilot overlay (Cluely / Parakeet / FinalRound-style), and presents the evidence to a human reviewer as a **risk score** — not an automatic verdict. It runs from the interview page itself: a candidate mock-interview page and a live reviewer dashboard, backed by a small Node server. One command: `npm install && npm start`.

## The core idea
These tools are *built* to be invisible to screen-share, recording, and the task manager — so looking for the app is a losing game. But a copilot has to **listen to the question and feed back an answer**, and that leaves a behavioural fingerprint I *can* observe from a normal web page with consent. I capture four independent signals and **fuse** them:

1. **Reading-gaze** — MediaPipe FaceLandmarker runs in-browser and estimates gaze. Reading fed text off an overlay produces horizontal eye-scan energy and a held off-camera gaze while speaking — unlike recalling from memory.
2. **Answer-onset latency** — a Web Audio VAD measures the silent gap between the end of the question and the first word. A copilot imposes a consistent multi-second floor (hear → generate → read).
3. **Read-aloud cadence** — pause rate, loudness steadiness, and filler-word rate. Reading is steady and filler-free; spontaneous speech is not.
4. **Answer authenticity** — an LLM judge (Azure OpenAI, with an offline heuristic fallback) rates how much the transcript reads like verbatim, "written-not-spoken" AI output.

Four extra context signals — tab-focus loss, extra-display presence, an un-maximized/side-docked interview window, and leaving fullscreen mid-question (the last two target "where does the overlay physically fit on one laptop screen?") — are included but **capped**: they can add at most a small nudge and can *never* push an honest candidate above "clean" alone, because stealth overlays are click-through and second monitors are legitimate.

## Why this is defensible, not a gimmick
No single signal is proof; each has an innocent explanation (a slow thinker, an articulate candidate, a second monitor). **The copilot's real signature is correlation**: a silent gap, *then* fluent reading-gaze delivery of AI-essay text, on the *same* answer. The scorer only escalates to **high-risk** when the hard-to-fake-together signals co-occur, and it outputs **clean / suspicious / high-risk** with a full evidence trail for a human.

## Reviewer experience
The dashboard shows the live score and state, each signal's value + weight + *why* + *its honest limitation*, per-answer analysis (with the transcript and the judge's rationale), and a timestamped evidence timeline that highlights "COPILOT SIGNATURE" answers. It opens with a "what this can & can't catch" panel.

## Coverage & limits (honest)
- **Catches well:** the common case — reading a fed answer off-screen after a generation delay, in AI-essay register. Validated end-to-end: a scripted honest session scores ≈26 (*clean*), a cheating session ≈92 (*high-risk*).
- **Can miss:** a candidate who memorises/paraphrases the fed answer, an audio-only earpiece with no reading, or someone who reads very naturally and fast.
- **Won't false-alarm on:** a second monitor, one slow answer, or occasional tab-switching — by design these can't push a score to high-risk alone.
- **Dependencies:** best in Chromium browsers (Web Speech API); the face model and speech service need internet. The offline heuristic judge weakens the content signal but the demo still runs without any API key.

## Privacy
Consent is explicit and per-capability (camera / mic / display). **No raw audio or video ever reaches our server** — camera frames (gaze) and audio timing/cadence are processed in the browser, and only derived 0–1 scores plus the answer transcript are sent up; sessions are in-memory only. One honest caveat: the browser's built-in speech recognition (e.g. Chrome's Web Speech API) streams microphone audio to its own cloud speech service to produce the transcript, so audio does leave the device via that path. A fully-local option (Whisper/Vosk) is a documented next step for deployments that need it.

## What's next
Per-candidate calibration (baseline latency/cadence from a warm-up question), a browser-native lip-sync vs. audio-onset cross-check, and detection of the tell-tale system-audio capture some tools use.
