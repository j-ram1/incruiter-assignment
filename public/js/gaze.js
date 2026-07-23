// gaze.js — in-browser gaze + "reading" detection using MediaPipe FaceLandmarker.
// Zero-install: the model is fetched from a CDN and runs client-side (WASM/GPU).
// We never upload video — only a derived 0..1 "reading" likelihood.
//
// Reading a teleprompter of text produces a distinctive HORIZONTAL SCANNING
// pattern (eyes sweep left→right, snap back) plus a held off-camera gaze.
// Talking to a person = mostly centred fixation. Thinking = drift-and-hold.
// We separate these using horizontal scan energy + gaze offset.

// NOTE: MediaPipe is imported lazily inside init() (dynamic import) so that a
// blocked/offline CDN degrades gracefully — the rest of the app (mic latency,
// cadence, transcript, judge) keeps working even if gaze is unavailable.

const L = { irisIn: 469, irisOut: 471, cornerOut: 33, cornerIn: 133, lidTop: 159, lidBot: 145 };
const R = { irisIn: 474, irisOut: 476, cornerOut: 263, cornerIn: 362, lidTop: 386, lidBot: 374 };

export class GazeTracker {
  constructor() {
    this.landmarker = null;
    this.running = false;
    this.buf = [];              // recent {t, gx, gy}
    this.windowMs = 2500;
    this.lastReading = 0;
    this.lastBlink = 0;
  }

  async init() {
    const { FaceLandmarker, FilesetResolver } =
      await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
    this.landmarker = await FaceLandmarker.createFromOptions(files, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'GPU',
      },
      outputFaceBlendshapes: true,
      numFaces: 1,
      runningMode: 'VIDEO',
    });
  }

  start(video, onUpdate) {
    this.running = true;
    let lastTs = -1;
    const loop = () => {
      if (!this.running) return;
      const now = performance.now();
      if (video.readyState >= 2 && now !== lastTs) {
        lastTs = now;
        let res;
        try { res = this.landmarker.detectForVideo(video, now); } catch { res = null; }
        this._process(res, now, onUpdate);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }

  _process(res, now, onUpdate) {
    const lm = res?.faceLandmarks?.[0];
    if (!lm) { onUpdate?.({ ok: false, reading: this.lastReading, gx: 0, gy: 0, faces: 0 }); return; }

    const gxL = this._axis(lm, L, 'x'), gyL = this._axis(lm, L, 'y');
    const gxR = this._axis(lm, R, 'x'), gyR = this._axis(lm, R, 'y');
    const gx = (gxL + gxR) / 2;   // -1 (left) .. +1 (right), 0 ≈ centre/camera
    const gy = (gyL + gyR) / 2;   // -1 (up) .. +1 (down)

    this.buf.push({ t: now, gx, gy });
    while (this.buf.length && now - this.buf[0].t > this.windowMs) this.buf.shift();

    // blink from blendshapes (reading lowers blink rate — supporting signal only)
    const bs = res.faceBlendshapes?.[0]?.categories || [];
    const blink = Math.max(
      bs.find(c => c.categoryName === 'eyeBlinkLeft')?.score || 0,
      bs.find(c => c.categoryName === 'eyeBlinkRight')?.score || 0);
    this.lastBlink = blink;

    const reading = this._reading();
    this.lastReading = reading;
    onUpdate?.({ ok: true, reading, gx, gy, faces: 1 });
  }

  // Horizontal eye position within the eye box, centred at 0.
  _axis(lm, E, axis) {
    const inner = lm[E.cornerIn], outer = lm[E.cornerOut];
    const iris = { x: (lm[E.irisIn].x + lm[E.irisOut].x) / 2, y: (lm[E.irisIn].y + lm[E.irisOut].y) / 2 };
    if (axis === 'x') {
      const span = (outer.x - inner.x) || 1e-4;
      return ((iris.x - inner.x) / span - 0.5) * 2;   // ~[-1,1]
    } else {
      const top = lm[E.lidTop], bot = lm[E.lidBot];
      const span = (bot.y - top.y) || 1e-4;
      return ((iris.y - top.y) / span - 0.5) * 2;
    }
  }

  _reading() {
    if (this.buf.length < 8) return 0;
    const b = this.buf;
    const dtSec = (b[b.length - 1].t - b[0].t) / 1000 || 1;

    // 1) horizontal scan energy: travel + direction reversals per second
    let travel = 0, reversals = 0, prevDir = 0;
    for (let i = 1; i < b.length; i++) {
      const d = b[i].gx - b[i - 1].gx;
      travel += Math.abs(d);
      const dir = Math.sign(d);
      if (dir && prevDir && dir !== prevDir && Math.abs(d) > 0.03) reversals++;
      if (dir) prevDir = dir;
    }
    const revRate = reversals / dtSec;                 // reading ≈ 1.5–3.5 /s
    const scanComp = clamp(revRate / 2.6) * clamp(travel / 3.0);

    // 2) held off-camera gaze (reading a fixed panel, esp. slightly below camera)
    const meanGx = mean(b.map(p => Math.abs(p.gx)));
    const meanGy = mean(b.map(p => p.gy));
    const offsetComp = clamp(Math.max(meanGx - 0.12, (meanGy - 0.10)) / 0.5);

    // vertical scan (drift up to recall) should NOT count as reading → not added.
    const reading = clamp(0.72 * scanComp + 0.28 * offsetComp);
    return smooth(this._sm, reading, 0.35, v => this._sm = v);
  }
}

function clamp(v, lo = 0, hi = 1) { return Math.max(lo, Math.min(hi, v)); }
function mean(a) { return a.reduce((s, x) => s + x, 0) / (a.length || 1); }
function smooth(prev, next, alpha, set) { const v = prev == null ? next : prev * (1 - alpha) + next * alpha; set(v); return v; }
