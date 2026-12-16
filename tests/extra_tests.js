// Tests for the modules added after the checkpoint: seeded sampler, EM, baselines, metrics.
// Kept small so they run in a second in the browser.

import { OPTIONS, SYM } from "../core/config.js";
import { makeRng } from "../core/rng.js";
import { handsetModel } from "../core/model_handset.js";
import { sampleType1 } from "../core/sampler.js";
import { fitEM, forwardBackward, finalMaskForChoice } from "../core/em.js";
import { forwardScaled, bruteForce } from "../core/hmm.js";
import { brier, isCorrect, scoreRows } from "../core/metrics.js";
import { closestMethod, intentMethod, hmmMethod, randomMethod } from "../core/baselines.js";

const close = (a, b, tol) => Math.abs(a - b) <= tol;

// Same seed -> same simulated visits; type 1 choices match the final lean.
function testSampler() {
  const m = handsetModel();
  const a = sampleType1(m, makeRng(42), 50);
  const b = sampleType1(m, makeRng(42), 50);
  const same = JSON.stringify(a) === JSON.stringify(b);
  const consistent = a.every((v) => {
    const last = v.true_states.at(-1);
    return last === 0 || v.choice === OPTIONS[last - 1];
  });
  return { name: "Simulators: same seed gives the same visits; choice matches the final lean", pass: same && consistent, detail: `50 visits, reproducible=${same}, consistent=${consistent}` };
}

// Forward-backward: with no final rule its log-likelihood equals the forward pass; with the
// final rule it equals brute force restricted to paths ending in the pinned state.
function testForwardBackward() {
  const m = handsetModel();
  const rng = makeRng(9);
  let ok = true, worst = 0;
  for (let i = 0; i < 100; i++) {
    const T = rng.int(1, 5);
    const obs = Array.from({ length: T }, () => rng.int(0, 15));
    const fb = forwardBackward(m, obs, null);
    const fw = forwardScaled(m, obs);
    worst = Math.max(worst, Math.abs(fb.logLik - fw.logLik));
    // Pinned: brute force over paths, keeping only those that end in LEAN_AI.
    const mask = finalMaskForChoice("ai");
    const pinned = forwardBackward(m, obs, mask);
    const all = bruteForce(m, obs);
    // P(obs, last = LEAN_AI) = P(obs) * P(last = LEAN_AI | obs)
    const target = all.total * all.lastFiltered[2];
    worst = Math.max(worst, Math.abs(Math.exp(pinned.logLik) - target) / target);
    if (!pinned.gamma.every((g) => close(g.reduce((x, y) => x + y, 0), 1, 1e-9))) ok = false;
    if (Math.abs(pinned.gamma.at(-1)[2] - 1) > 1e-9) ok = false;
  }
  return { name: "EM forward-backward matches forward pass and brute force (with final state pinned)", pass: ok && worst < 1e-9, detail: `100 random sequences, worst difference ${worst.toExponential(1)}` };
}

// EM: the penalized objective never decreases, and fitting moves emissions toward the truth.
function testEM() {
  const start = handsetModel();
  const rng = makeRng(77);
  const B = start.B.map((row) => {
    const r = row.map((p) => p * Math.exp(rng.normal(0, 0.5)));
    const z = r.reduce((a, b) => a + b, 0);
    return r.map((p) => p / z);
  });
  const truth = { init: start.init, A: start.A, B };
  const data = sampleType1(truth, makeRng(78), 300).map((v) => ({ symbols: v.actions.map((a) => SYM[a.symbol]), choice: null }));
  const fit = fitEM(start, data, { EM_PSEUDOCOUNT: 1, EM_MAX_ITERS: 60, EM_TOL: 1e-7, EM_FIT_TRANSITIONS: true });
  const monotone = fit.history.every((h, i) => i === 0 || h.objective >= fit.history[i - 1].objective - 1e-9);
  const err = (mm) => mm.B.flat().reduce((acc, p, i) => acc + Math.abs(p - truth.B.flat()[i]), 0) / truth.B.flat().length;
  const before = err(start), after = err(fit.model);
  return { name: "EM: objective never decreases and emissions move toward the truth", pass: monotone && after < before, detail: `${fit.iterations} iterations; mean emission error ${before.toFixed(4)} -> ${after.toFixed(4)}` };
}

// Metrics and baselines on hand-made inputs.
function testMetrics() {
  const checks = [
    close(brier([1 / 3, 1 / 3, 1 / 3], "web"), 2 / 3, 1e-12),
    brier([1, 0, 0], "web") === 0,
    brier([0, 1, 0], "web") === 2,
    isCorrect([0.2, 0.5, 0.3], "ai") && !isCorrect([0.2, 0.5, 0.3], "web"),
  ];
  const visit = {
    visit_id: "v", choice: "ai", choice_t: 4000,
    actions: [{ t: 1000, symbol: "ZONE_AI" }, { t: 2500, symbol: "REST_AI" }],
    trace: [{ t: 500, dist: { web: 300, ai: 10, person: 200 }, probs: { web: 0.1, ai: 0.8, person: 0.1 } }],
  };
  const rows = scoreRows([visit], randomMethod(), [10, 3, 1]);
  checks.push(rows.length === 2 && rows.every((r) => r.offset !== 10));          // 10 s skipped: visit too short
  checks.push(closestMethod(100)(visit, 3000)[1] > 0.8);                           // nearest is AI
  checks.push(intentMethod()(visit, 3000)[1] === 0.8);
  checks.push(intentMethod()(visit, 100)[1] === 1 / 3);                            // before any trace: uniform
  const h = hmmMethod(handsetModel())(visit, 3000);
  checks.push(close(h.reduce((a, b) => a + b, 0), 1, 1e-9) && h[1] === Math.max(...h));
  const passed = checks.filter(Boolean).length;
  return { name: "Metrics and baselines on hand-made inputs", pass: passed === checks.length, detail: `${passed} of ${checks.length} checks` };
}

export function runExtraTests() {
  return [testSampler(), testForwardBackward(), testEM(), testMetrics()];
}
