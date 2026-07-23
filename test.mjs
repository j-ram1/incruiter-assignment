const B = 'http://localhost:3100';
const j = (r) => r.json();

async function run(name, { honest }) {
  const { id } = await fetch(B + '/api/session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ candidate: name, consent: { camera: true, microphone: true, display: false } }),
  }).then(j);

  // gaze samples while "answering"
  for (let i = 0; i < 6; i++) {
    await fetch(`${B}/api/session/${id}/sample`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ type: 'gaze', reading: honest ? 0.15 + Math.random() * 0.15 : 0.75 + Math.random() * 0.15, speaking: true }]),
    });
  }

  const answers = honest ? [
    { q: 'Processes vs threads?', t: "Um, so a process is like, its own program with its own memory, and threads uh they run inside a process and share memory. You gotta be careful with, you know, locking so they don't step on each other.", lat: 900, cad: { pauseRate: 0.35, steadiness: 0.2, fillerRate: 0.09 } },
    { q: 'Design a URL shortener?', t: "Right so I'd hash the URL or use an ID, store it in a database, and when someone hits the short link I redirect them. I'd probably cache the popular ones. That's the gist I think.", lat: 1500, cad: { pauseRate: 0.4, steadiness: 0.25, fillerRate: 0.05 } },
  ] : [
    { q: 'Processes vs threads?', t: "Certainly. A process is an independent execution unit with its own isolated memory address space, whereas a thread is the smallest schedulable unit that executes within a process and shares that process's memory and resources. Consequently, threads are more lightweight and enable efficient concurrency, but they require careful synchronization using primitives such as mutexes and semaphores to avoid race conditions.", lat: 4200, cad: { pauseRate: 0.08, steadiness: 0.85, fillerRate: 0.0 } },
    { q: 'Design a URL shortener?', t: "To design a URL shortener, I would first establish the core requirements: generating a unique short key, redirecting efficiently, and scaling to high read throughput. I would use a base-62 encoding of an auto-incrementing identifier, store the mapping in a horizontally sharded key-value store, and place a cache such as Redis in front to serve hot redirects with minimal latency.", lat: 3900, cad: { pauseRate: 0.06, steadiness: 0.9, fillerRate: 0.0 } },
  ];

  let last;
  for (const a of answers) {
    last = await fetch(`${B}/api/session/${id}/answer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: a.q, transcript: a.t, latencyMs: a.lat, cadence: a.cad }),
    }).then(j);
  }
  console.log(`\n${name}: risk=${last.risk} status=${last.status}`);
  const snap = await fetch(`${B}/api/session/${id}`).then(j);
  console.log('  signatureHits:', snap.signatureHits);
  for (const [k, c] of Object.entries(snap.channels)) if (c.value != null) console.log(`  ${k}: ${(c.value*100|0)}%`);
  for (const ans of snap.answers) console.log(`  · Q ai=${(ans.aiScore*100|0)}% lat=${(ans.latencyScore*100|0)}% cad=${(ans.cadenceScore*100|0)}% sig=${ans.isSignature} (${ans.aiSource})`);
}

await run('HONEST Alice', { honest: true });
await run('CHEATER Bob', { honest: false });
