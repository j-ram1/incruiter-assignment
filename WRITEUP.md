# Catch the Invisible AI Cheater — Write-up

**Ram Jangala · InCruiter Interview Integrity Challenge**
Live demo: [incruiter-integrity.onrender.com/candidate.html](https://incruiter-integrity.onrender.com/candidate.html) · Reviewer: [/reviewer.html](https://incruiter-integrity.onrender.com/reviewer.html) · Code: [github.com/j-ram1/incruiter-assignment](https://github.com/j-ram1/incruiter-assignment) · Run locally: `npm install && npm start`

## What I built

A **zero-install** interview platform that detects hidden AI copilot overlays (Cluely / Parakeet / FinalRound-style) during a live interview. The candidate just opens a web page — a realistic video-interview experience with consent, camera, live captions, and questions. Detection runs silently in-browser and streams to a **live reviewer dashboard** showing a risk score (**clean / suspicious / high-risk**), per-signal breakdown, and a time-stamped evidence trail. It is a signal for a human reviewer — **never an automatic verdict.**

## The core idea

Stealth overlays are invisible to screen-share, recordings, and the task manager **by design** — hunting for the tool is a losing game. But every copilot must **listen → generate → be read aloud**, and that loop leaves behavioural fingerprints a consented web page *can* observe.

## How it detects

Four **primary signals**, each scored 0–1 per answer, fused with weights:

| Signal (weight) | Measured with | Why it betrays a copilot |
|---|---|---|
| **Answer authenticity** (0.30) | Azure OpenAI judge (offline heuristic fallback) | Fed answers read like *written* AI essays, not spontaneous speech |
| **Reading-gaze** (0.28) | MediaPipe FaceLandmarker, in-browser | Reading fed text = rhythmic horizontal eye sweeps held off-camera while speaking |
| **Onset latency** (0.20) | Web Audio voice-activity detection | The tool must hear → generate → be read: a consistent 2.5–8 s silent gap |
| **Read-aloud cadence** (0.12) | Pause rate, loudness steadiness, filler words | Reading is steady and filler-free; genuine speech isn't |

Four **context signals** (tab-focus loss, extra display, un-maximized/side-docked window, fullscreen exit) are **capped at +12 points — below the "suspicious" line — so environment alone can never flag an honest candidate.**

**The decider is correlation, not any single metric.** An answer earns a **copilot signature** only when AI-likeness ≥ 60% **and** latency ≥ 60% **and** reading-gaze *or* cadence ≥ 60% co-occur — the one pattern honest behaviour doesn't produce. Risk = weighted blend + signature bonus → **< 33 clean · 33–65 suspicious · ≥ 66 high-risk.**

## Validated results

| Scenario (scripted, reproducible via `node test.mjs`) | Risk | Outcome |
|---|---|---|
| Honest answers (fillers, fast onset, own words) | ~25 | **clean**, 0 signatures |
| Copilot pattern (4 s gaps, reading-gaze, AI-essay text) | 77–100 | **high-risk**, 2 signatures |
| Environment only (half-screen window + fullscreen exit) | 7 | **clean** — context can't flag alone |

## Coverage & limits — honest

- **Catches well:** the common case — reading a fed answer off-screen after a generation delay, in AI-essay register.
- **Can miss:** candidates who memorise/paraphrase the fed answer, audio-only earpieces (no reading), or very natural readers.
- **Won't flag alone:** a second monitor, one slow answer, tab-switching, or a resized window.
- **Not yet built:** per-candidate calibration (baseline warm-up), lip-sync vs. audio cross-check, interviewer-side question timing. Thresholds are hand-tuned, not trained on real interview data.
- **Privacy:** per-capability consent; camera frames and audio are analysed in-browser and our server receives only derived scores + the transcript. Caveat: Chrome's built-in speech recognition sends audio to Google's speech service to produce that transcript; a fully-local transcriber (Whisper) is the documented next step.

We do not claim to "detect Cluely/Parakeet/FinalRound" — the tools are unobservable by design. We detect the **behavioural signature of being fed answers**, present the evidence, and let a human decide.

## Built with

Node.js + Express + WebSocket · MediaPipe Tasks Vision (Apache-2.0) · Web Audio / Web Speech APIs · Azure OpenAI (optional, graceful fallback). All work created during the event; open-source libraries cited.
