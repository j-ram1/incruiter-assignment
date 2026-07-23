import { GazeTracker } from './gaze.js';
import { VAD } from './vad.js';

// Mock interview questions. `ai` = a ChatGPT-style answer shown on the simulated
// overlay for the labelled cheating demo (represents what a real copilot feeds).
const QUESTIONS = [
  {
    q: 'Can you walk me through the difference between processes and threads?',
    ai: `Certainly. A process is an independent execution unit with its own isolated memory address space, whereas a thread is the smallest schedulable unit that executes within a process and shares that process's memory and resources. Consequently, threads are more lightweight and enable efficient concurrency, but they require careful synchronization using primitives such as mutexes and semaphores to avoid race conditions, whereas processes offer stronger isolation and fault tolerance at the cost of higher context-switching overhead.`,
  },
  {
    q: 'How would you design a URL shortener like bit.ly?',
    ai: `To design a URL shortener, I would first establish the core requirements: generating a unique short key per long URL, redirecting efficiently, and scaling to high read throughput. I would use a base-62 encoding of an auto-incrementing identifier or a distributed key-generation service to guarantee uniqueness, store the mapping in a horizontally sharded key-value store, and place a cache such as Redis in front to serve hot redirects with minimal latency. Finally, I would add analytics, rate limiting, and a background service for expiry and custom aliases.`,
  },
  {
    q: 'Tell me about a time you handled a disagreement on your team.',
    ai: `In a previous role, a colleague and I disagreed about whether to prioritize refactoring technical debt or shipping a new feature. Rather than escalating, I proposed that we align on shared objectives, quantify the risk of the technical debt with concrete metrics, and present both options to our stakeholders with clear trade-offs. Ultimately we reached a data-driven compromise that sequenced a focused refactor before the feature launch, which improved both delivery velocity and team trust.`,
  },
  {
    q: 'What happens when you type a URL into a browser and press Enter?',
    ai: `When you enter a URL and press Enter, the browser first parses the URL and checks its cache, then performs a DNS lookup to resolve the domain to an IP address. It establishes a TCP connection, typically completes a TLS handshake for HTTPS, and sends an HTTP request to the server. The server returns a response, and the browser parses the HTML, constructs the DOM and CSSOM, executes JavaScript, and finally renders the page, fetching additional resources such as images and stylesheets as needed.`,
  },
];

const $ = s => document.querySelector(s);
const state = {
  sessionId: null, gaze: null, vad: null, stream: null,
  qIndex: -1, questionEndT: null, onsetT: null, recogText: '', recog: null,
  gazeAgg: { sum: 0, n: 0, speakingSum: 0 }, focusLostAt: null, inTurn: false,
};

fetch('/api/config').then(r => r.json()).then(c => $('#judgePill').textContent = 'judge: ' + c.judge);

$('#startBtn').addEventListener('click', startInterview);
$('#askBtn').addEventListener('click', askQuestion);
$('#stopBtn').addEventListener('click', finishAnswer);
$('#answerBtn').style.display = 'none';

async function startInterview() {
  const useCam = $('#cCam').checked, useMic = $('#cMic').checked, useScreen = $('#cScreen').checked;
  const consent = { camera: useCam, microphone: useMic, display: useScreen };
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({ video: useCam, audio: useMic });
  } catch (e) {
    alert('Camera/microphone permission is required for the demo signals. ' + e.message);
    return;
  }

  const res = await fetch('/api/session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ candidate: $('#candName').value || undefined, consent }),
  }).then(r => r.json());
  state.sessionId = res.id;
  $('#sid').textContent = '· ' + res.id;
  $('#consentCard').style.display = 'none';
  $('#interview').style.display = 'block';
  $('#qTotal').textContent = QUESTIONS.length;

  if (useCam) {
    $('#cam').srcObject = state.stream;
    state.gaze = new GazeTracker();
    $('#gazeBadge').textContent = 'gaze: loading model…';
    try {
      await state.gaze.init();
      state.gaze.start($('#cam'), onGaze);
      $('#gazeBadge').textContent = 'gaze: ready';
    } catch (e) {
      $('#gazeBadge').textContent = 'gaze: unavailable';
      console.warn('gaze init failed', e);
    }
  }
  if (useMic) {
    state.vad = new VAD();
    await state.vad.start(state.stream);
    state.vad.onChange = (sp) => { $('#micState').textContent = 'mic: ' + (sp ? 'speaking' : 'quiet'); };
  }

  setupFocusSignals();
  if (useScreen) reportDisplays();
  setInterval(flushGaze, 800);       // send aggregated gaze telemetry
  askQuestion();
}

// ── gaze telemetry ────────────────────────────────────────────────────────────
function onGaze(g) {
  if (g.ok) {
    $('#gazeBadge').textContent =
      `gaze x:${g.gx.toFixed(2)} y:${g.gy.toFixed(2)} · reading ${(g.reading * 100 | 0)}%`;
    state.gazeAgg.sum += g.reading; state.gazeAgg.n++;
    if (state.vad?.currentlySpeaking()) state.gazeAgg.speakingSum += g.reading;
  } else {
    $('#gazeBadge').textContent = 'gaze: no face';
  }
}
function flushGaze() {
  const a = state.gazeAgg;
  if (!a.n || !state.sessionId) { state.gazeAgg = { sum: 0, n: 0, speakingSum: 0 }; return; }
  const reading = a.sum / a.n;
  const speaking = state.vad ? state.vad.currentlySpeaking() : false;
  sendSamples([{ type: 'gaze', reading, speaking }]);
  state.gazeAgg = { sum: 0, n: 0, speakingSum: 0 };
}

// ── focus / display signals ─────────────────────────────────────────────────
function setupFocusSignals() {
  const lost = () => { if (state.inTurn) state.focusLostAt = performance.now(); };
  const back = () => {
    if (state.focusLostAt) {
      const dur = performance.now() - state.focusLostAt;
      if (dur > 250) sendSamples([{ type: 'focus', lost: true, durationMs: dur }]);
      state.focusLostAt = null;
    }
  };
  window.addEventListener('blur', lost);
  window.addEventListener('focus', back);
  document.addEventListener('visibilitychange', () => document.hidden ? lost() : back());
}
async function reportDisplays() {
  let screens = 1;
  try {
    if (window.getScreenDetails) { const d = await window.getScreenDetails(); screens = d.screens.length; }
    else if (window.screen && 'isExtended' in window.screen) screens = window.screen.isExtended ? 2 : 1;
  } catch {}
  sendSamples([{ type: 'display', screens }]);
}

// ── question / answer turn ────────────────────────────────────────────────────
function askQuestion() {
  state.qIndex++;
  if (state.qIndex >= QUESTIONS.length) {
    $('#qText').textContent = 'Interview complete. See the reviewer dashboard for the full report.';
    $('#askBtn').disabled = true; $('#stopBtn').disabled = true; $('#turnState').textContent = 'Done.';
    return;
  }
  const item = QUESTIONS[state.qIndex];
  $('#qNum').textContent = state.qIndex + 1;
  $('#qText').textContent = item.q;
  $('#transcript').value = '';
  state.recogText = '';
  $('#askBtn').disabled = true;
  $('#stopBtn').disabled = true;
  $('#turnState').textContent = 'Asking…';
  hideTele();

  const begin = () => beginAnswerWindow(item);
  if (window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(item.q);
    u.rate = 1.02; u.onend = begin; u.onerror = begin;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
    setTimeout(() => { if (!state.questionEndT) begin(); }, 9000); // safety
  } else begin();
}

function beginAnswerWindow(item) {
  if (state.questionEndT) return;
  state.questionEndT = performance.now();
  state.inTurn = true;
  $('#turnState').innerHTML = 'Listening… speak your answer, then press <b>Finish answer</b>.';
  $('#stopBtn').disabled = false;
  startRecognition();

  // Simulated copilot: after a realistic generation delay, reveal the answer to read.
  if ($('#cheatMode').checked) {
    setTimeout(() => showTele(item.ai), 3400 + Math.random() * 1200);
  }
}

function finishAnswer() {
  if (!state.questionEndT) return;
  const endT = performance.now();
  state.inTurn = false;
  stopRecognition();
  hideTele();
  $('#stopBtn').disabled = true;

  const transcript = ($('#transcript').value || state.recogText || '').trim();
  const onsetT = state.vad ? state.vad.onsetAfter(state.questionEndT) : state.questionEndT + 400;
  const latencyMs = Math.max(0, (onsetT || state.questionEndT) - state.questionEndT);
  const cad = state.vad ? state.vad.cadence(onsetT || state.questionEndT, endT) : { pauseRate: 0.3, steadiness: 0 };
  cad.fillerRate = fillerRate(transcript);

  fetch(`/api/session/${state.sessionId}/answer`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: QUESTIONS[state.qIndex].q, transcript, latencyMs, cadence: cad }),
  }).then(r => r.json()).then(applyRisk);

  state.questionEndT = null;
  $('#askBtn').disabled = false;
  $('#turnState').innerHTML = 'Answer recorded. Press <b>Ask question</b> for the next one.';
}

function applyRisk(res) {
  if (!res || res.risk == null) return;
  const n = res.risk, st = res.status;
  $('#riskNum').textContent = n;
  const state$ = $('#riskState');
  state$.textContent = st.toUpperCase();
  state$.className = 'state status-' + st;
  const bar = $('#riskBar');
  bar.style.width = n + '%';
  bar.className = 'bg-' + st;
  $('#riskHint').textContent = st === 'high-risk'
    ? 'Multiple correlated signals — likely a hidden AI copilot. Reviewer should verify.'
    : st === 'suspicious' ? 'Some signals elevated. Needs human review.' : 'Signals within honest-candidate range.';
}

// ── speech recognition (Web Speech API) ───────────────────────────────────────
function startRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $('#micState').textContent = 'mic: transcription unavailable — type your answer'; return; }
  const r = new SR();
  r.continuous = true; r.interimResults = true; r.lang = 'en-US';
  r.onresult = (e) => {
    let finalT = '', interim = '';
    for (let i = 0; i < e.results.length; i++) {
      const t = e.results[i][0].transcript;
      if (e.results[i].isFinal) finalT += t + ' '; else interim += t;
    }
    state.recogText = (finalT + interim).trim();
    $('#transcript').value = state.recogText;
  };
  r.onerror = () => {};
  try { r.start(); state.recog = r; } catch {}
}
function stopRecognition() { try { state.recog?.stop(); } catch {} state.recog = null; }

// ── helpers ────────────────────────────────────────────────────────────────
function fillerRate(text) {
  const words = (text.toLowerCase().match(/\b[\w']+\b/g) || []);
  const fillers = (text.toLowerCase().match(/\b(um+|uh+|er+|hmm+|like|you know|i mean|kinda|sorta|basically|actually)\b/g) || []).length;
  return words.length ? fillers / words.length : 0;
}
function showTele(t) { $('#teleText').textContent = t; $('#tele').style.display = 'block'; }
function hideTele() { $('#tele').style.display = 'none'; }

let sendQueue = [];
function sendSamples(arr) {
  if (!state.sessionId) return;
  fetch(`/api/session/${state.sessionId}/sample`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(arr),
  }).catch(() => {});
}
