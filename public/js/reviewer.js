// reviewer.js — live dashboard. Subscribes to the server over WebSocket and
// renders risk, per-signal contributions, per-answer analysis, and an evidence log.

const $ = s => document.querySelector(s);
let sessions = new Map();
let selected = null;

connect();
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?role=reviewer`);
  ws.onopen = () => { $('#wsPill').textContent = 'live ●'; $('#wsPill').style.color = 'var(--clean)'; };
  ws.onclose = () => { $('#wsPill').textContent = 'reconnecting…'; $('#wsPill').style.color = 'var(--susp)'; setTimeout(connect, 1500); };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'list') { sessions = new Map(msg.sessions.map(s => [s.id, s])); renderList(); autoSelect(); }
    else if (msg.type === 'session') {
      sessions.set(msg.snapshot.id, msg.snapshot);
      renderList();
      if (!selected) autoSelect();
      if (selected === msg.snapshot.id) renderDetail(msg.snapshot);
    }
  };
}

function autoSelect() {
  if (selected || sessions.size === 0) return;
  // pick the most recently active
  const arr = [...sessions.values()].sort((a, b) => b.createdAt - a.createdAt);
  select(arr[0].id);
}

function renderList() {
  const el = $('#sessions');
  if (sessions.size === 0) { el.innerHTML = '<p class="muted small">Waiting for an interview to start…</p>'; return; }
  const arr = [...sessions.values()].sort((a, b) => b.createdAt - a.createdAt);
  el.innerHTML = arr.map(s => `
    <a href="#" data-id="${s.id}" class="${s.id === selected ? 'active' : ''}">
      <span class="dots bg-${s.status}"></span>
      <b>${escape(s.meta?.candidate || s.id)}</b>
      <span class="muted small"> · ${s.id} · risk ${s.risk} · ${s.status}</span>
    </a>`).join('');
  el.querySelectorAll('a').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); select(a.dataset.id); }));
}

function select(id) { selected = id; renderList(); const s = sessions.get(id); if (s) renderDetail(s); }

function renderDetail(s) {
  $('#detail').style.display = 'block';
  $('#risk').textContent = s.risk;
  const st = $('#state'); st.textContent = s.status.toUpperCase(); st.className = 'state status-' + s.status;
  const bar = $('#bar'); bar.style.width = s.risk + '%'; bar.className = 'bg-' + s.status;
  $('#sigLine').textContent = s.signatureHits > 0
    ? `⚠ ${s.signatureHits} answer(s) showed the copilot signature (AI-text + latency + reading correlated).`
    : 'No correlated copilot signature yet.';

  // channels
  $('#channels').innerHTML = Object.entries(s.channels).map(([k, c]) => {
    const v = c.value == null ? null : c.value;
    const pct = v == null ? 0 : Math.round(v * 100);
    const contrib = s.contributions?.[k];
    return `<div class="chan">
      <div class="row">
        <span class="name">${c.label} <span class="muted tiny">· w=${c.weight}</span></span>
        <span class="val">${v == null ? '<span class="muted">not observed</span>' : pct + '%'}</span>
      </div>
      <div class="track"><span style="width:${pct}%;background:${barColor(v)}"></span></div>
      <div class="why">${c.why}</div>
      <div class="limit">↳ limit: ${c.honestLimit}</div>
    </div>`;
  }).join('');

  // answers
  const A = s.answers || [];
  $('#answers').innerHTML = A.length ? A.map((a, i) => `
    <div class="qa">
      <div class="q">Q${i + 1}. ${escape(a.question)} ${a.isSignature ? '<span class="tag sig">COPILOT SIGNATURE</span>' : ''}</div>
      <div class="small muted">“${escape((a.transcript || '').slice(0, 240))}${(a.transcript || '').length > 240 ? '…' : ''}”</div>
      <div class="scores">
        <span>AI-likeness <b>${pc(a.aiScore)}</b> <span class="tiny">(${a.aiSource || '—'})</span></span>
        <span>latency <b>${(a.latencyMs / 1000).toFixed(1)}s</b> → <b>${pc(a.latencyScore)}</b></span>
        <span>cadence <b>${pc(a.cadenceScore)}</b></span>
        <span>reading-gaze <b>${pc(a.gazeNow)}</b></span>
      </div>
      ${a.summary ? `<div class="small" style="margin-top:8px">${escape(a.summary)}</div>` : ''}
      ${a.aiRationale ? `<div class="tiny muted" style="margin-top:6px">judge: ${escape(a.aiRationale)}</div>` : ''}
    </div>`).join('') : '<p class="muted small">No answers yet.</p>';

  $('#overallSummary').textContent = s.overallSummary || 'No summary yet.';

  // evidence log
  const ev = (s.evidence || []).slice().reverse();
  $('#log').innerHTML = ev.map(e => `
    <div class="ev ${e.kind === 'signature' ? 'signature' : ''}">
      <span class="sev" style="background:${sevColor(e.severity)}"></span>
      <span class="t">${clock(e.t)}</span>
      <span>${escape(e.text)}</span>
    </div>`).join('') || '<p class="muted small">No events yet.</p>';

  // consent
  const c = s.consent || {};
  $('#consent').textContent = `camera: ${!!c.camera} · microphone: ${!!c.microphone} · display: ${!!c.display} · started ${s.meta?.startedAt || '—'}`;
}

function barColor(v) { if (v == null) return 'var(--muted)'; return v >= .66 ? 'var(--high)' : v >= .33 ? 'var(--susp)' : 'var(--clean)'; }
function sevColor(v) { return v >= .66 ? 'var(--high)' : v >= .33 ? 'var(--susp)' : 'var(--clean)'; }
function pc(v) { return v == null ? '—' : Math.round(v * 100) + '%'; }
function clock(t) { const d = new Date(t); return d.toLocaleTimeString(); }
function escape(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
