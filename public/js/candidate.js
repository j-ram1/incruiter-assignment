import { GazeTracker } from './gaze.js';
import { VAD } from './vad.js';

// Mock interview questions. `ai` = a ChatGPT-style answer the simulated copilot
// feeds during the labelled cheating demo (represents what a real overlay shows).
const QUESTIONS = [
  {
    q: 'Can you walk me through the difference between processes and threads?',
    ai: `A process is an independent execution unit with its own isolated memory address space, whereas a thread is the smallest schedulable unit that executes within a process and shares that process's memory and resources. Consequently, threads are more lightweight and enable efficient concurrency, but they require careful synchronization using primitives such as mutexes and semaphores to avoid race conditions, whereas processes offer stronger isolation and fault tolerance at the cost of higher context-switching overhead.`,
  },
  {
    q: 'How would you design a URL shortener like bit.ly?',
    ai: `I would first establish the core requirements: generating a unique short key per long URL, redirecting efficiently, and scaling to high read throughput. I would use a base-62 encoding of an auto-incrementing identifier or a distributed key-generation service to guarantee uniqueness, store the mapping in a horizontally sharded key-value store, and place a cache such as Redis in front to serve hot redirects with minimal latency. Finally, I would add analytics, rate limiting, and a background service for expiry and custom aliases.`,
  },
  {
    q: 'Tell me about a time you handled a disagreement on your team.',
    ai: `In a previous role, a colleague and I disagreed about whether to prioritize refactoring technical debt or shipping a new feature. Rather than escalating, I proposed that we align on shared objectives, quantify the risk of the technical debt with concrete metrics, and present both options to our stakeholders with clear trade-offs. Ultimately we reached a data-driven compromise that sequenced a focused refactor before the feature launch, which improved both delivery velocity and team trust.`,
  },
  {
    q: 'What happens when you type a URL into a browser and press Enter?',
    ai: `The browser first parses the URL and checks its cache, then performs a DNS lookup to resolve the domain to an IP address. It establishes a TCP connection, typically completes a TLS handshake for HTTPS, and sends an HTTP request to the server. The server returns a response, and the browser parses the HTML, constructs the DOM and CSSOM, executes JavaScript, and finally renders the page, fetching additional resources such as images and stylesheets as needed.`,
  },
];

const $ = s => document.querySelector(s);
const state = {
  sessionId: null, gaze: null, vad: null, stream: null, previewStream: null,
  qIndex: -1, questionEndT: null, recogText: '', recog: null,
  gazeAgg: { sum: 0, n: 0 }, focusLostAt: null, inTurn: false, turn: 'idle',
  startClock: 0, camOn: true, micOn: true,
};

// ── green-room camera preview ────────────────────────────────────────────────
$('#cCam').addEventListener('change', e => e.target.checked ? startPreview() : stopPreview());
if ($('#cCam').checked) startPreview();

async function startPreview() {
  try {
    state.previewStream = await navigator.mediaDevices.getUserMedia({ video: true });
    $('#previewCam').srcObject = state.previewStream;
    $('#previewPh').style.display = 'none';
    $('#previewChip').textContent = '● camera on';
  } catch { $('#previewChip').textContent = '● camera unavailable'; }
}
function stopPreview() {
  state.previewStream?.getTracks().forEach(t => t.stop());
  $('#previewCam').srcObject = null;
  $('#previewPh').style.display = 'grid';
  $('#previewChip').textContent = '● camera off';
}

// ── join ─────────────────────────────────────────────────────────────────────
$('#startBtn').addEventListener('click', join);
$('#turnBtn').addEventListener('click', () => { if (state.turn === 'answering') finishAnswer(); });
$('#micBtn').addEventListener('click', toggleMic);
$('#camBtn').addEventListener('click', toggleCam);
$('#endBtn').addEventListener('click', endInterview);

async function join() {
  const useCam = $('#cCam').checked, useMic = $('#cMic').checked, useScreen = $('#cScreen').checked;
  // Request fullscreen inside the click gesture (best-effort). Enables the
  // "left fullscreen during a question" signal on laptops.
  try { await document.documentElement.requestFullscreen?.(); state.everFullscreen = true; } catch {}
  stopPreview();
  try {
    state.stream = await navigator.mediaDevices.getUserMedia({ video: useCam, audio: useMic });
  } catch (e) {
    alert('Camera/microphone access is required to join. ' + e.message);
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch {}
    if (useCam) startPreview();
    return;
  }

  const consent = { camera: useCam, microphone: useMic, display: useScreen };
  const res = await fetch('/api/session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ candidate: $('#candName').value || undefined, consent }),
  }).then(r => r.json());
  state.sessionId = res.id;

  $('#greenroom').style.display = 'none';
  $('#call').classList.add('on');
  $('#sid').textContent = '· ' + res.id + ' · Round 2 Interview';
  $('#qTotal').textContent = QUESTIONS.length;
  $('#youName').textContent = ($('#candName').value || 'You');
  $('#camBtn').style.display = useCam ? '' : 'none';
  $('#micBtn').style.display = useMic ? '' : 'none';
  if (!useCam) { $('#camOff').style.display = 'grid'; $('#cam').style.display = 'none'; }

  startTimer();

  if (useCam) {
    $('#cam').srcObject = state.stream;
    state.gaze = new GazeTracker();
    try { await state.gaze.init(); state.gaze.start($('#cam'), onGaze); }
    catch (e) { console.warn('gaze unavailable', e); $('#proctorText').textContent = 'Proctoring active (audio)'; }
  }
  if (useMic) {
    state.vad = new VAD();
    await state.vad.start(state.stream);
  }

  setupFocusSignals();
  setupFullscreenSignal();
  setupWindowLayoutSignal();
  if (useScreen) reportDisplays();
  setInterval(flushGaze, 800);
  setTimeout(() => askQuestion(), 1200);
}

function startTimer() {
  state.startClock = Date.now();
  setInterval(() => {
    const s = Math.floor((Date.now() - state.startClock) / 1000);
    $('#timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }, 1000);
}

// ── device toggles ────────────────────────────────────────────────────────────
function toggleMic() {
  state.micOn = !state.micOn;
  state.stream?.getAudioTracks().forEach(t => t.enabled = state.micOn);
  $('#micBtn').classList.toggle('off', !state.micOn);
  $('#micBtn').textContent = state.micOn ? '🎙️' : '🔇';
}
function toggleCam() {
  state.camOn = !state.camOn;
  state.stream?.getVideoTracks().forEach(t => t.enabled = state.camOn);
  $('#camBtn').classList.toggle('off', !state.camOn);
  $('#camBtn').textContent = state.camOn ? '📷' : '🚫';
  $('#camOff').style.display = state.camOn ? 'none' : 'grid';
}

// ── gaze telemetry (silent — candidate never sees a score) ────────────────────
function onGaze(g) {
  if (g.ok) { state.gazeAgg.sum += g.reading; state.gazeAgg.n++; }
}
function flushGaze() {
  const a = state.gazeAgg;
  if (!a.n || !state.sessionId) { state.gazeAgg = { sum: 0, n: 0 }; return; }
  const reading = a.sum / a.n;
  const speaking = state.vad ? state.vad.currentlySpeaking() : false;
  sendSamples([{ type: 'gaze', reading, speaking }]);
  state.gazeAgg = { sum: 0, n: 0 };
}

// ── focus / display ────────────────────────────────────────────────────────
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

// Laptop signal: leaving fullscreen during a question (switching to an overlay/window).
function setupFullscreenSignal() {
  document.addEventListener('fullscreenchange', () => {
    const active = !!document.fullscreenElement;
    if (!active && state.everFullscreen && state.inTurn) {
      state.fsLostAt = performance.now();
    } else if (active && state.fsLostAt) {
      const dur = performance.now() - state.fsLostAt;
      if (dur > 250) sendSamples([{ type: 'fullscreen', lost: true, durationMs: dur }]);
      state.fsLostAt = null;
    }
  });
}

// Laptop signal: interview window shrunk / side-docked to make room for a copilot.
function setupWindowLayoutSignal() {
  const report = () => {
    const availW = screen.availWidth || screen.width, availH = screen.availHeight || screen.height;
    const w = window.outerWidth || window.innerWidth, h = window.outerHeight || window.innerHeight;
    const coverage = Math.min(1, (w * h) / (availW * availH || 1));
    const x = (window.screenX ?? window.screenLeft ?? 0);
    const halfish = w < availW * 0.62;
    const leftDock = x < 40 && halfish;
    const rightDock = (x + w) > availW - 40 && x > availW * 0.3 && halfish;
    sendSamples([{ type: 'window', coverage, sideDocked: halfish && (leftDock || rightDock) }]);
  };
  report();
  window.addEventListener('resize', () => { clearTimeout(state.winTimer); state.winTimer = setTimeout(report, 400); });
  setInterval(report, 3000); // catch window MOVES (no move event) and monitor changes
}

// ── question / answer turn ────────────────────────────────────────────────────
function askQuestion() {
  state.qIndex++;
  if (state.qIndex >= QUESTIONS.length) return endInterview(true);
  const item = QUESTIONS[state.qIndex];
  $('#qNum').textContent = state.qIndex + 1;
  $('#qText').textContent = item.q;
  $('#captions').textContent = '';
  state.recogText = '';
  $('#turnBtn').disabled = true;
  $('#turnBtn').classList.remove('recording');
  $('#turnLabel').textContent = 'Answer';
  $('#turnState').textContent = 'asking…';
  $('#hint').textContent = 'Priya is asking the question…';
  $('#intTile').classList.add('speaking');
  hideCopilot();

  const begin = () => { $('#intTile').classList.remove('speaking'); beginAnswerWindow(item); };
  if (window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(item.q);
    u.rate = 1.02; u.pitch = 1.05; u.onend = begin; u.onerror = begin;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
    setTimeout(() => { if (!state.questionEndT) begin(); }, 10000);
  } else setTimeout(begin, 900);
}

function beginAnswerWindow(item) {
  if (state.questionEndT) return;
  state.questionEndT = performance.now();
  state.inTurn = true;
  state.turn = 'answering';
  $('#turnBtn').disabled = false;
  $('#turnBtn').classList.add('recording');
  $('#turnLabel').textContent = 'Done answering';
  $('#turnState').textContent = 'listening';
  $('#hint').textContent = 'Speak your answer, then click “Done answering”.';
  startRecognition();

  if ($('#cheatMode').checked) {
    showCopilotThinking();
    setTimeout(() => fillCopilot(item.ai), 3200 + Math.random() * 1400);
  }
}

function finishAnswer() {
  if (!state.questionEndT) return;
  const endT = performance.now();
  state.inTurn = false;
  state.turn = 'idle';
  stopRecognition();
  hideCopilot();

  // Flush any focus/fullscreen loss still open at the end of the turn.
  if (state.focusLostAt) { sendSamples([{ type: 'focus', lost: true, durationMs: performance.now() - state.focusLostAt }]); state.focusLostAt = null; }
  if (state.fsLostAt) { sendSamples([{ type: 'fullscreen', lost: true, durationMs: performance.now() - state.fsLostAt }]); state.fsLostAt = null; }
  $('#turnBtn').disabled = true;
  $('#turnBtn').classList.remove('recording');
  $('#turnState').textContent = 'analysing…';
  $('#hint').textContent = 'Thanks — Priya is noting your answer…';

  const transcript = ($('#transcript').value || state.recogText || '').trim();
  const onsetT = state.vad ? state.vad.onsetAfter(state.questionEndT) : state.questionEndT + 400;
  const latencyMs = Math.max(0, (onsetT || state.questionEndT) - state.questionEndT);
  const cad = state.vad ? state.vad.cadence(onsetT || state.questionEndT, endT) : { pauseRate: 0.3, steadiness: 0 };
  cad.fillerRate = fillerRate(transcript);

  fetch(`/api/session/${state.sessionId}/answer`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: QUESTIONS[state.qIndex].q, transcript, latencyMs, cadence: cad }),
  }).catch(() => {});

  state.questionEndT = null;
  setTimeout(askQuestion, 1600); // interviewer moves to the next question
}

// ── speech recognition (Web Speech API) → live captions ───────────────────────
function startRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    $('#captions').innerHTML = '<i>captions unavailable in this browser — your speech timing & cadence are still analysed.</i>';
    return;
  }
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
    $('#captions').innerHTML = '<b>' + escapeHtml(finalT) + '</b>' + escapeHtml(interim);
  };
  r.onerror = () => {};
  try { r.start(); state.recog = r; } catch {}
}
function stopRecognition() { try { state.recog?.stop(); } catch {} state.recog = null; }

// ── simulated copilot overlay ─────────────────────────────────────────────────
function showCopilotThinking() {
  $('#teleSt').textContent = 'generating…';
  $('#teleBody').innerHTML = '<div class="thinking"><i></i><i></i><i></i></div>';
  $('#tele').style.display = 'block';
}
function fillCopilot(text) {
  $('#teleSt').textContent = 'answer ready';
  $('#teleBody').textContent = text;
}
function hideCopilot() { $('#tele').style.display = 'none'; }

// ── end ───────────────────────────────────────────────────────────────────────
function endInterview(complete = false) {
  try { state.recog?.stop(); } catch {}
  state.gaze?.stop?.();
  state.stream?.getTracks().forEach(t => t.stop());
  speechSynthesis?.cancel?.();
  try { if (document.fullscreenElement) document.exitFullscreen(); } catch {}
  $('#call').classList.remove('on');
  $('#ended').classList.add('on');
}

// ── helpers ────────────────────────────────────────────────────────────────
function fillerRate(text) {
  const words = (text.toLowerCase().match(/\b[\w']+\b/g) || []);
  const fillers = (text.toLowerCase().match(/\b(um+|uh+|er+|hmm+|like|you know|i mean|kinda|sorta|basically|actually)\b/g) || []).length;
  return words.length ? fillers / words.length : 0;
}
function escapeHtml(s) { return String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }
function sendSamples(arr) {
  if (!state.sessionId) return;
  fetch(`/api/session/${state.sessionId}/sample`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(arr),
  }).catch(() => {});
}
