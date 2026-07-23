// vad.js — lightweight voice-activity detection via Web Audio (zero-install).
// Provides: answer-onset latency (silence gap after a question) and read-aloud
// cadence features (pause rate + loudness steadiness). Never uploads audio.

export class VAD {
  constructor() {
    this.frames = [];         // {t, rms, speaking}
    this.speaking = false;
    this.threshold = 0.018;   // RMS gate; recalibrated to ambient noise on start
    this.onChange = null;
  }

  async start(stream) {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);

    // ~200ms ambient calibration
    const cal = [];
    const t0 = performance.now();
    const calLoop = () => {
      this.analyser.getFloatTimeDomainData(this.buf);
      cal.push(rms(this.buf));
      if (performance.now() - t0 < 220) requestAnimationFrame(calLoop);
      else {
        const noise = cal.reduce((a, b) => a + b, 0) / cal.length;
        this.threshold = Math.max(0.012, noise * 3.0 + 0.006);
        this._loop();
      }
    };
    requestAnimationFrame(calLoop);
  }

  _loop() {
    this.analyser.getFloatTimeDomainData(this.buf);
    const r = rms(this.buf);
    const now = performance.now();
    // hysteresis
    const on = r > this.threshold;
    if (on && !this.speaking && r > this.threshold * 1.15) this.speaking = true;
    else if (!on && this.speaking && r < this.threshold * 0.9) this.speaking = false;
    this.frames.push({ t: now, rms: r, speaking: this.speaking });
    if (this.frames.length > 6000) this.frames.shift();
    this.onChange?.(this.speaking, r);
    requestAnimationFrame(() => this._loop());
  }

  currentlySpeaking() { return this.speaking; }

  // First sustained speech after questionEndT → latency.
  onsetAfter(questionEndT) {
    const fs = this.frames.filter(f => f.t >= questionEndT);
    for (let i = 0; i < fs.length; i++) {
      if (fs[i].speaking) {
        // require ~150ms sustained to avoid coughs
        const until = fs[i].t + 150;
        if (fs.slice(i).filter(f => f.t <= until && f.speaking).length >= 2) return fs[i].t;
      }
    }
    return null;
  }

  // Cadence features across [onsetT, endT].
  cadence(onsetT, endT) {
    const fs = this.frames.filter(f => f.t >= onsetT && f.t <= endT);
    if (fs.length < 4) return { pauseRate: 0.5, steadiness: 0 };
    const pauseRate = fs.filter(f => !f.speaking).length / fs.length;
    const loud = fs.filter(f => f.speaking).map(f => f.rms);
    const m = loud.reduce((a, b) => a + b, 0) / (loud.length || 1);
    const sd = Math.sqrt(loud.reduce((a, b) => a + (b - m) ** 2, 0) / (loud.length || 1));
    const cv = m > 0 ? sd / m : 1;                     // coefficient of variation
    const steadiness = clamp(1 - cv / 0.6);            // reading = steady loudness → low CV
    return { pauseRate, steadiness };
  }
}

function rms(buf) { let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return Math.sqrt(s / buf.length); }
function clamp(v, lo = 0, hi = 1) { return Math.max(lo, Math.min(hi, v)); }
