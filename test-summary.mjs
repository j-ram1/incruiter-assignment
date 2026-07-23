import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionScorer } from './server/risk.js';

test('session summaries are generated for answers and the overall interview', () => {
  const scorer = new SessionScorer('S1', { candidate: 'Test Candidate' });

  scorer.ingestAnswer({
    question: 'Explain recursion',
    transcript: 'Recursion is when a function calls itself to solve a smaller version of the same problem.',
    latencyMs: 4200,
    cadence: { pauseRate: 0.08, steadiness: 0.85, fillerRate: 0.0 },
    ai: { score: 0.85, rationale: 'Very polished and structured.', source: 'azure-openai' },
  });

  const snapshot = scorer.snapshot();
  assert.ok(snapshot.answers[0].summary, 'answer summary should be present');
  assert.match(snapshot.answers[0].summary, /performance|risk|signal/i);
  assert.ok(snapshot.overallSummary, 'overall summary should be present');
  assert.match(snapshot.overallSummary, /risk|interview|signals/i);
});
