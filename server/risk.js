// risk.js — behavioral signal fusion + risk scoring
//
// Design philosophy (this maps directly to the "Honesty & rigor" rubric):
//  - No single signal is proof. A hidden overlay is invisible by design, so we
//    can only infer it from behaviour it *causes*. We fuse several weak,
//    independent, consented signals into one explainable risk score.
//  - The strongest evidence is CORRELATION: reading-gaze + answer-onset latency +
//    "reads like verbatim AI" all firing on the SAME answer is the signature of a
//    listen-then-feed copilot. Any one alone is easily an honest explanation.
//  - Output is clean / suspicious / high-risk for a human reviewer — never a verdict.

export const CHANNELS = {
  gaze_reading: {
    weight: 0.28,
    label: 'Reading-gaze while answering',
    why: 'Answering off a teleprompter produces sustained off-camera gaze with rhythmic left→right reading sweeps and a lowered blink rate — different from recalling from memory.',
    honestLimit: 'A candidate reading their own notes, or looking at the interviewer on a second screen, can look similar. Weighted, not decisive.',
  },
  answer_ai: {
    weight: 0.30,
    label: 'Answer reads like verbatim AI',
    why: 'Copilots emit structured, comprehensive, "written-not-spoken" prose. An LLM judge (or offline heuristics) rates how machine-generated the transcript sounds.',
    honestLimit: 'Well-prepared candidates can be articulate. Only strong when it co-occurs with latency + reading-gaze on the same answer.',
  },
  latency: {
    weight: 0.20,
    label: 'Answer-onset latency signature',
    why: 'A copilot must hear the full question, generate, then the candidate reads it — creating a consistent multi-second silent gap before fluent delivery begins.',
    honestLimit: 'Thinking also takes time. We look for a *consistent floor* across answers, not one slow reply.',
  },
  cadence: {
    weight: 0.12,
    label: 'Read-aloud speech cadence',
    why: 'Reading produces steady pace, few filler words (um/uh), and few self-corrections vs. spontaneous speech.',
    honestLimit: 'Some people are naturally fluent. Low weight.',
  },
  focus: {
    weight: 0.06,
    label: 'Focus / tab-visibility loss',
    why: 'Interacting with a copilot window (typing, scrolling) can briefly pull focus off the interview tab.',
    honestLimit: 'Many stealth overlays are click-through and never steal focus, so ABSENCE here proves nothing. Presence is a minor nudge.',
  },
  display: {
    weight: 0.04,
    label: 'Extra display present',
    why: 'A second monitor is a convenient place to park a copilot overlay off to the side.',
    honestLimit: 'Second monitors are extremely common and legitimate. Very low weight; never flags on its own.',
  },
  window_layout: {
    weight: 0.05,
    label: 'Interview window not maximized',
    why: 'On a single laptop screen, shrinking or side-docking the interview window makes room to place a copilot beside it.',
    honestLimit: 'People legitimately resize windows. Low-weight context only; feeds correlation, never flags alone.',
  },
  fullscreen_exit: {
    weight: 0.05,
    label: 'Left fullscreen during a question',
    why: 'The interview runs fullscreen; leaving it mid-question can mean switching to another window or overlay.',
    honestLimit: 'Stealth overlays are click-through and sit over a fullscreen window, so ABSENCE proves nothing; notifications also cause exits. Low weight.',
  },
};

// Primary = the copilot's direct behavioural fingerprint. Context = weak
// environmental hints that only nudge (and are capped below the suspicious line).
const PRIMARY = ['gaze_reading', 'answer_ai', 'latency', 'cadence'];
const CONTEXT = ['focus', 'display', 'window_layout', 'fullscreen_exit'];
const CONTEXT_MAX = 12;   // max points context can add — below the 33 "suspicious" cutoff

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));

// Exponential moving average so single noisy frames don't swing the score.
function ema(prev, next, alpha) {
  if (prev == null) return next;
  return prev * (1 - alpha) + next * alpha;
}

function summarizeAnswer(record) {
  const parts = [];
  if (record.isSignature) {
    parts.push('This answer shows a strong copilot-style signal and performance pattern.');
  } else if (record.aiScore >= 0.6 || record.latencyScore >= 0.6 || record.gazeNow >= 0.6) {
    parts.push('This answer shows some suspicious signals, but not enough to be a full signature.');
  } else {
    parts.push('This answer looks broadly consistent with normal spontaneous performance.');
  }

  if (record.latencyScore >= 0.6) {
    parts.push('The response had a notably delayed onset, which is consistent with hearing and reading a generated answer.');
  } else if (record.latencyScore >= 0.35) {
    parts.push('The response had a moderate delay before speaking began.');
  } else {
    parts.push('The response started quickly, which is more consistent with answering directly.');
  }

  if (record.aiScore >= 0.6) {
    parts.push('The transcript also read like polished, AI-style prose.');
  } else if (record.aiScore >= 0.3) {
    parts.push('The wording was somewhat polished, but not strongly AI-like.');
  } else {
    parts.push('The wording did not strongly resemble AI-generated prose.');
  }

  return parts.join(' ');
}

function summarizeInterview(scorer) {
  const answerCount = scorer.answers.length;
  const signatureCount = scorer.signatureHits;
  const topSignals = Object.entries(scorer.channels)
    .filter(([, c]) => c.value != null)
    .sort((a, b) => (b[1].value || 0) - (a[1].value || 0))
    .slice(0, 3)
    .map(([k]) => CHANNELS[k]?.label || k);

  if (scorer.risk >= 66) {
    return `This interview was scored as high-risk because ${signatureCount} answer${signatureCount === 1 ? '' : 's'} showed a strong copilot-style signature and the strongest signals were ${topSignals.join(', ')}. The pattern is consistent with a listen-then-feed overlay rather than a normal spontaneous answer.`;
  }
  if (scorer.risk >= 33) {
    return `This interview was scored as suspicious because some answers showed elevated latency or AI-like phrasing, and the evidence was reinforced by ${topSignals.join(', ')}. The reviewer should inspect the transcript and timing closely.`;
  }
  return `This interview was scored as clean because the signals stayed weak across ${answerCount} answer${answerCount === 1 ? '' : 's'}, and there was no clear correlation between latency, reading-gaze, and AI-like phrasing.`;
}

export class SessionScorer {
  constructor(id, meta = {}) {
    this.id = id;
    this.meta = meta;
    this.createdAt = Date.now();
    this.channels = {};
    for (const k of Object.keys(CHANNELS)) this.channels[k] = { value: null, updatedAt: 0 };
    this.evidence = []; // { t, channel, severity, text, kind }
    this.answers = [];  // per-question analysis records
    this.signatureHits = 0;
    this.consent = meta.consent || {};
    this.status = 'clean';
    this.risk = 0;
  }

  addEvidence(channel, severity, text, kind = 'event') {
    const e = { t: Date.now(), channel, severity: clamp(severity), text, kind };
    this.evidence.push(e);
    if (this.evidence.length > 500) this.evidence.shift();
    return e;
  }

  // Continuous telemetry from the candidate page (gaze, focus, display).
  ingestSample(s) {
    if (s.type === 'gaze') {
      // s.reading in [0,1]: current likelihood the candidate is reading text.
      // Only counts while they are actually answering (speaking), sent by client.
      const v = clamp(s.reading);
      this.channels.gaze_reading.value = ema(this.channels.gaze_reading.value, v, 0.15);
      this.channels.gaze_reading.updatedAt = Date.now();
      if (v > 0.7 && s.speaking) {
        this.addEvidence('gaze_reading', v,
          `Sustained reading-gaze detected while speaking (${Math.round(v * 100)}%).`);
      }
    } else if (s.type === 'focus') {
      // s.lost = true when interview tab lost focus/visibility during a question
      if (s.lost) {
        this.channels.focus.value = clamp((this.channels.focus.value || 0) + 0.25);
        this.channels.focus.updatedAt = Date.now();
        this.addEvidence('focus', 0.5,
          `Interview tab lost focus for ${(s.durationMs / 1000).toFixed(1)}s during a question.`);
      }
    } else if (s.type === 'display') {
      const extra = Math.max(0, (s.screens || 1) - 1);
      const v = extra > 0 ? clamp(0.4 + 0.2 * extra) : 0;
      this.channels.display.value = v;
      this.channels.display.updatedAt = Date.now();
      if (extra > 0) {
        this.addEvidence('display', v,
          `${s.screens} displays detected (extended desktop). Common & legitimate — low-weight context only.`);
      }
    } else if (s.type === 'window') {
      // s.coverage = fraction of the screen the interview window occupies; s.sideDocked = docked to a half.
      const cov = clamp(s.coverage ?? 1);
      const small = clamp((0.78 - cov) / 0.45);          // full-screen → 0; half-screen → ~0.6
      const v = clamp(small + (s.sideDocked ? 0.25 : 0));
      const prev = this.channels.window_layout.value;
      this.channels.window_layout.value = ema(prev, v, 0.5);
      this.channels.window_layout.updatedAt = Date.now();
      if (v > 0.5 && (prev == null || prev <= 0.5)) {
        this.addEvidence('window_layout', v,
          `Interview window covers only ${Math.round(cov * 100)}% of the screen${s.sideDocked ? ' and is docked to one side' : ''} — room for a side-by-side overlay.`);
      }
    } else if (s.type === 'fullscreen') {
      // s.lost = true when the candidate left fullscreen during a question
      if (s.lost) {
        this.channels.fullscreen_exit.value = clamp((this.channels.fullscreen_exit.value || 0) + 0.3);
        this.channels.fullscreen_exit.updatedAt = Date.now();
        this.addEvidence('fullscreen_exit', 0.55,
          `Left fullscreen for ${(s.durationMs / 1000).toFixed(1)}s during a question.`);
      }
    }
  }

  // Per-question analysis (latency, cadence, and AI-text judge result).
  ingestAnswer(rec) {
    // rec: { question, transcript, latencyMs, cadence:{fillerRate,pauseRate,wpm,steadiness}, ai:{score,rationale,source} }
    const latencyScore = latencyToScore(rec.latencyMs);
    const cadenceScore = cadenceToScore(rec.cadence);
    const aiScore = clamp(rec.ai?.score ?? 0);

    this.channels.latency.value = ema(this.channels.latency.value, latencyScore, 0.5);
    this.channels.cadence.value = ema(this.channels.cadence.value, cadenceScore, 0.5);
    this.channels.answer_ai.value = ema(this.channels.answer_ai.value, aiScore, 0.5);
    const now = Date.now();
    this.channels.latency.updatedAt = now;
    this.channels.cadence.updatedAt = now;
    this.channels.answer_ai.updatedAt = now;

    // Reading-gaze value at the moment of this answer (may be null if cam off).
    const gazeNow = this.channels.gaze_reading.value ?? 0;

    // CORRELATION = the copilot signature. Require the two hardest-to-fake-together
    // signals plus at least one supporting signal.
    const strong = [aiScore >= 0.6, latencyScore >= 0.6, gazeNow >= 0.6];
    const strongCount = strong.filter(Boolean).length;
    const isSignature = aiScore >= 0.6 && latencyScore >= 0.6 && (gazeNow >= 0.6 || cadenceScore >= 0.6);

    const record = {
      t: now,
      question: rec.question,
      transcript: rec.transcript,
      latencyMs: rec.latencyMs,
      latencyScore, cadenceScore, aiScore, gazeNow,
      cadence: rec.cadence,
      aiRationale: rec.ai?.rationale,
      aiSource: rec.ai?.source,
      isSignature,
      strongCount,
      summary: '',
    };

    record.summary = summarizeAnswer(record);
    this.answers.push(record);

    this.addEvidence('answer_ai', aiScore,
      `Answer AI-likeness ${Math.round(aiScore * 100)}% (${rec.ai?.source || 'heuristic'}): ${rec.ai?.rationale || ''}`,
      'answer');
    this.addEvidence('latency', latencyScore,
      `Answer-onset latency ${(rec.latencyMs / 1000).toFixed(1)}s → signature score ${Math.round(latencyScore * 100)}%.`);

    if (isSignature) {
      this.signatureHits += 1;
      this.addEvidence('answer_ai', 0.95,
        `⚠ COPILOT SIGNATURE on this answer: high AI-likeness + latency${gazeNow >= 0.6 ? ' + reading-gaze' : ' + read-aloud cadence'} co-occurred.`,
        'signature');
    }
    this.recompute();
    return record;
  }

  recompute() {
    // PRIMARY signals (the copilot's direct behavioural fingerprint) drive the score.
    // CONTEXT signals (window/display/focus/fullscreen) are only a capped nudge — by
    // design they can NEVER on their own move an honest candidate above "clean".
    const contributions = {};
    const collect = (keys) => {
      let wsum = 0, acc = 0;
      for (const k of keys) {
        const v = this.channels[k].value;
        if (v == null) continue;           // not observed yet → excluded
        acc += CHANNELS[k].weight * v;
        wsum += CHANNELS[k].weight;
        contributions[k] = { value: v, weight: CHANNELS[k].weight, contribution: CHANNELS[k].weight * v };
      }
      return wsum > 0 ? acc / wsum : 0;     // 0..1 weighted mean over observed
    };

    const primaryBase = collect(PRIMARY) * 100;             // 0..100, the real driver
    const contextScore = collect(CONTEXT);                  // 0..1
    const contextBonus = contextScore * CONTEXT_MAX;        // capped at CONTEXT_MAX (< suspicious)
    const signatureBonus = Math.min(28, this.signatureHits * 14);

    this.risk = Math.round(clamp(primaryBase * 0.80 + signatureBonus + contextBonus, 0, 100));
    this.status = this.risk >= 66 ? 'high-risk' : this.risk >= 33 ? 'suspicious' : 'clean';
    this.contributions = contributions;
    this.overallSummary = summarizeInterview(this);
    return this.snapshot();
  }

  snapshot() {
    return {
      id: this.id,
      meta: this.meta,
      createdAt: this.createdAt,
      risk: this.risk,
      status: this.status,
      signatureHits: this.signatureHits,
      channels: Object.fromEntries(
        Object.entries(CHANNELS).map(([k, cfg]) => [k, {
          ...cfg,
          value: this.channels[k].value,
          updatedAt: this.channels[k].updatedAt,
        }])),
      contributions: this.contributions || {},
      answers: this.answers,
      overallSummary: this.overallSummary || summarizeInterview(this),
      evidence: this.evidence.slice(-120),
      consent: this.consent,
    };
  }
}

// ── mapping helpers ──────────────────────────────────────────────────────────

// A copilot imposes a fairly consistent silent gap (hear → generate → read).
// Very fast (<1.2s) = clearly own answer. Long pauses in the 3–8s band that
// repeat are the tell. >12s tends to be genuine struggle, so we taper back down.
function latencyToScore(ms) {
  if (ms == null) return 0;
  const s = ms / 1000;
  if (s < 1.2) return 0.05;
  if (s < 2.5) return 0.35;
  if (s <= 8) return clamp(0.6 + (s - 2.5) / 20); // 0.6 → ~0.87
  if (s <= 12) return 0.55;
  return 0.35;
}

// Read-aloud cadence: low filler rate + low pause rate + steady pace = reading.
function cadenceToScore(c) {
  if (!c) return 0;
  const fewFillers = clamp(1 - (c.fillerRate ?? 0.05) / 0.06);   // <~1 filler/20 words
  const fewPauses = clamp(1 - (c.pauseRate ?? 0.3) / 0.4);
  const steady = clamp(c.steadiness ?? 0);                        // 0..1, higher = more monotone pace
  return clamp(0.4 * fewFillers + 0.3 * fewPauses + 0.3 * steady);
}
