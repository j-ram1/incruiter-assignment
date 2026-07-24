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

---

## Why each decision was taken

**Why a web page, not an app or extension.** The rules forbid installing anything on the candidate's machine and explicitly allow "a normal web page." The browser is the *only* zero-install surface that can reach the evidence (camera, mic, timing), and only via permission prompts the candidate sees. Rejected: desktop agent / extension (violate rule #1); server-only analysis (a server can't see a webcam).

**Why detect behaviour instead of the tool.** Stealth overlays defeat screen-share, recordings, and the process list by design — "look for the app" loses by construction. But the listen → generate → read loop is unavoidable, and each stage leaks an observable trace. Rejected: screen-scraping, process detection, network sniffing (another app's traffic is invisible to a web page anyway).

**Why these four primary signals.** Each maps to one stage of the loop (generate → latency; display → gaze; read → cadence; the words → AI-text), uses a different sensor, and fails independently — so their *co-occurrence* is informative even though each alone is weak.

**Why the weights 0.30 / 0.28 / 0.20 / 0.12.** Ordered by how hard the signal is to produce innocently and to suppress deliberately. Verbatim-AI content is the strongest single tell; reading-gaze next (note-readers look similar); latency has too many honest explanations (thinking) to lead; cadence is weakest — some people are naturally fluent. Hand-tuned against scripted honest/cheater sessions, not trained — stated openly.

**Why latency peaks at 2.5–8 s and tapers after 12 s.** Under ~1.2 s the answer must be the candidate's own (nothing can transcribe + generate faster). 2.5–8 s matches hear → generate → begin reading. Past ~12 s the likelier story is genuine struggle, so the score *drops* — otherwise slow honest thinkers become a false-alarm machine.

**Why context signals are capped at +12.** Honesty: second monitors and resized windows are overwhelmingly legitimate, and stealth overlays are click-through (they never steal focus) — so absence proves nothing and presence proves little. Safety: +12 keeps all context combined below the 33 "suspicious" line, so environment alone *mathematically cannot* flag an honest candidate. Validated: an early build let context-only reach 48 ("suspicious"); the cap brought it to 7 ("clean").

**Why window-layout / fullscreen signals exist at all.** Interviews are 100% laptop. On one screen a copilot must physically go somewhere: second monitor, side-docked window, or floating stealth overlay. The first two are cheaply observable from the page; the third isn't — which is why these stay capped context, never primary evidence.

**Why correlation decides, not any single threshold.** Each signal alone convicts innocent people (slow thinkers, articulate speakers, note-glancers, fluent talkers). The one pattern honest behaviour doesn't produce is the ordered co-occurrence on the *same answer*: silent gap → then fluent reading-gaze delivery of essay-register text. Signatures therefore dominate the score (+14 each). This is the project's central idea and its main false-alarm defence.

**Why three bands at 33/66 instead of yes/no.** Bands match reviewer actions: clean = no action, suspicious = watch/probe, high-risk = verify with follow-ups. Cutoffs are tuned so scripted honest sessions land ~25 and scripted cheating lands 77–100, with margin both sides.

**Why unobserved signals are excluded, not zeroed.** Camera off shouldn't make anyone look cleaner (or guiltier); the weighted mean renormalises over observed channels only.

**Why an LLM judge with an offline fallback.** "Reads like verbatim AI" is a semantic judgement (register, structure, coverage) that regexes do badly and LLMs do well; Azure OpenAI was available. The offline heuristic fallback (fillers, enumeration, sentence length, lexical diversity) exists because the demo must run in one command with zero API setup and cannot die on an API error — which paid off in production when a misconfigured key returned 401 and the system degraded gracefully.

**Why all heavy processing runs in-browser.** MediaPipe (gaze) and Web Audio (VAD) run client-side so raw camera frames and audio never reach our server — only 0–1 scores and the transcript do. Minimal data retention per the privacy ground rule.

**Why the browser's Web Speech API instead of Whisper.** Zero-install, real-time captions, no audio upload to *our* server. Trade-off disclosed rather than hidden: Chrome's recognizer sends audio to Google's speech service; local Whisper is the documented next step. We chose not to claim a privacy guarantee we didn't have.

**Why a TTS "interviewer" asks the questions.** Latency needs a precise question-end timestamp; synthesized speech provides it exactly. With a human interviewer this becomes interviewer-side VAD — noted as future work, not claimed.

**Why the candidate never sees their score.** Realism (no platform shows candidates a cheating meter) and safety: live feedback would let a cheater A/B-test which behaviours move the score and learn to evade. Only the reviewer sees it.

**Why the demo ships a simulated copilot overlay.** Judges need a reproducible cheating scenario without installing real cheating software. Only the *tool* is simulated; the detected behaviour — real silent gap, real reading-gaze, real read-aloud delivery of AI text — is genuine.

**Why Node.js + Express + WebSocket, one service.** "Runnable in one command" is a deliverable; one process serves the candidate page, reviewer dashboard, ingest API, and live push. WebSockets over polling because evidence should appear the moment it fires.

**Why in-memory sessions, no auth.** Hackathon scope — persistence and reviewer auth add nothing to the detection story being judged. Known limitation, stated: a restart clears sessions.

**Why Render for deployment.** The submission needs a working URL; camera/mic require HTTPS; the live dashboard requires WebSockets. Render's free tier provides both with zero code changes. Rejected: GitHub Pages (no server), Vercel serverless (no WebSockets), tunnels (die with the laptop).

## Built with

Node.js + Express + WebSocket · MediaPipe Tasks Vision (Apache-2.0) · Web Audio / Web Speech APIs · Azure OpenAI (optional, graceful fallback). All work created during the event; open-source libraries cited.
