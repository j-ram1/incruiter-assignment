import 'dotenv/config';
import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SessionScorer } from './risk.js';
import { judgeAnswer, judgeMode } from './judge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
// Serve the pitch deck from the project root at /presentation.html
app.get('/presentation.html', (_req, res) => res.sendFile(path.join(__dirname, '..', 'presentation.html')));

// ── in-memory session store ──────────────────────────────────────────────────
const sessions = new Map(); // id -> SessionScorer
let seq = 1;
const reviewerSockets = new Set();

function broadcast(snapshot) {
  const msg = JSON.stringify({ type: 'session', snapshot });
  for (const ws of reviewerSockets) {
    if (ws.readyState === ws.OPEN) ws.send(msg);
  }
}
function broadcastList() {
  const list = [...sessions.values()].map(s => s.snapshot());
  const msg = JSON.stringify({ type: 'list', sessions: list });
  for (const ws of reviewerSockets) if (ws.readyState === ws.OPEN) ws.send(msg);
}

// ── API ──────────────────────────────────────────────────────────────────────
app.get('/api/config', (_req, res) => res.json({ judge: judgeMode() }));

app.post('/api/session', (req, res) => {
  const id = 'S' + String(seq++).padStart(3, '0');
  const meta = {
    candidate: req.body?.candidate || 'Candidate ' + id,
    consent: req.body?.consent || {},
    startedAt: new Date().toISOString(),
  };
  const s = new SessionScorer(id, meta);
  s.consent = meta.consent;
  sessions.set(id, s);
  broadcastList();
  res.json({ id, judge: judgeMode() });
});

app.post('/api/session/:id/sample', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'no session' });
  const samples = Array.isArray(req.body) ? req.body : [req.body];
  for (const sample of samples) s.ingestSample(sample);
  s.recompute();
  broadcast(s.snapshot());
  res.json({ risk: s.risk, status: s.status });
});

app.post('/api/session/:id/answer', async (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'no session' });
  const { question, transcript, latencyMs, cadence } = req.body || {};
  const ai = await judgeAnswer(question, transcript);
  const record = s.ingestAnswer({ question, transcript, latencyMs, cadence, ai });
  broadcast(s.snapshot());
  res.json({ record, risk: s.risk, status: s.status });
});

app.get('/api/session/:id', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'no session' });
  res.json(s.snapshot());
});

app.get('/api/sessions', (_req, res) => {
  res.json([...sessions.values()].map(s => s.snapshot()));
});

// ── HTTP + WS ────────────────────────────────────────────────────────────────
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  if (url.searchParams.get('role') === 'reviewer') {
    reviewerSockets.add(ws);
    ws.send(JSON.stringify({ type: 'list', sessions: [...sessions.values()].map(s => s.snapshot()) }));
    ws.on('close', () => reviewerSockets.delete(ws));
  }
});

server.listen(PORT, () => {
  console.log(`\n  Invisible-AI-Cheater Detector running`);
  console.log(`  ─────────────────────────────────────`);
  console.log(`  Candidate (mock interview):  http://localhost:${PORT}/candidate.html`);
  console.log(`  Reviewer dashboard:          http://localhost:${PORT}/reviewer.html`);
  console.log(`  Answer judge:                ${judgeMode()}`);
  console.log('');
});
