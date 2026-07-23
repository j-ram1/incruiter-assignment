# Presentation outline (3–5 min)

> Speaker notes + slide beats. ~40s per slide. Live demo is slide 5.

---

### Slide 1 — The problem (30s)
- AI "interview copilots" (Cluely, Parakeet, FinalRound) listen to the interviewer and feed the candidate an answer on a **floating overlay the interviewer never sees**.
- Built to be **invisible to screen-share, recording, and task manager**. Traditional proctoring sees nothing.
- **Two hard rules:** zero install on the candidate's machine; must beat "stealth mode".

### Slide 2 — The insight (40s)
- You can't see the overlay — so **don't look for it**. Looking at the shared screen / task manager is exactly what these tools defeat.
- A copilot **has to listen and answer**. That leaves a **behavioural fingerprint** a normal web page can observe *with consent*.
- Detect the *behaviour the cheating causes*, not the tool.

### Slide 3 — Four fused signals (50s)
- **Reading-gaze** (MediaPipe, in-browser): reading fed text ≠ recalling from memory.
- **Answer-onset latency** (Web Audio): the silent gap while it hears → generates → is read.
- **Read-aloud cadence**: steady, filler-free delivery.
- **Answer authenticity** (Azure OpenAI / offline): "reads like verbatim AI".
- Zero install: all in the browser. No raw A/V reaches our server — only scores + transcript (note: Chrome's captions use Google's speech service).

### Slide 4 — The defensible bit: correlation (40s)
- Any one signal has an innocent explanation (slow thinker, articulate candidate, second monitor).
- **The copilot signature = these signals correlating on the same answer.**
- Output is **clean / suspicious / high-risk** with evidence — never an auto-reject.

### Slide 5 — LIVE DEMO (90s)
1. Candidate + reviewer side by side.
2. **Honest answer** in my own words → stays **CLEAN**.
3. Toggle "act as a cheater" → simulated overlay appears after a generation delay → I read it.
4. Reviewer flags **COPILOT SIGNATURE**, score jumps to **HIGH-RISK**, evidence timeline fills in.
- (Fallback: `node test.mjs` prints honest ≈26 clean vs cheating ≈92 high-risk.)

### Slide 6 — Honesty: what it can't catch (30s)
- Misses: memorised/paraphrased answers, audio-only earpiece, very natural readers.
- Won't false-alarm on: second monitor, one slow answer, tab-switching.
- A reviewer aid, not a gate. No overclaiming.

### Slide 7 — What's next (20s)
- Per-candidate calibration warm-up; lip-sync vs. audio cross-check; system-audio-capture detection.
- **Ask:** clever, working, honest partial detection — with a clear-eyed view of the limits.
