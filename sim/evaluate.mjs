// Evaluation harness (SPEC Sections 8 and 14 test 6). Run from the repo root:
//     node sim/evaluate.mjs
// Everything is rebuilt from the seeds in core/config.js, so the results are reproducible.
//
// Writes:
//   results/summary.json        method comparison on type 2 sims (read by the dashboard)
//   results/recovery.json       Viterbi recovery on type 1 sims, and EM parameter recovery
//   results/model_learned.json  the learned HMM (EM on the type 2 tuning set)
//   results/accuracy.csv, results/brier.csv   tables for the report
//   dashboard/public/data/sims.json           sample visits bundled with the dashboard
// If data/real/visits.json exists (made by python/export_visits.py), it also writes
//   data/real/results_real.json (gitignored: real data never leaves data/real/).

import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CONFIG, OPTIONS, SYM, STATES } from "../core/config.js";
import { makeRng } from "../core/rng.js";
import { handsetModel } from "../core/model_handset.js";
import { viterbi } from "../core/hmm.js";
import { sampleType1, noisierEmissions } from "../core/sampler.js";
import { fitEM } from "../core/em.js";
import {
  prepareRecordedVisit, randomMethod, majorityMethod, choiceFrequencies,
  closestMethod, intentMethod, hmmMethod,
} from "../core/baselines.js";
import { scoreRows, summarize } from "../core/metrics.js";
import { simulateAgentVisit } from "./agent.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = (p) => join(ROOT, p);
const round = (x, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);
const log = (...a) => console.log(...a);
const symbolsOf = (v) => v.actions.map((a) => SYM[a.symbol]);
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

const handset = handsetModel();

// ---------------------------------------------------------------- Type 1: recovery (test 6)
log("Type 1 recovery ...");
const NOISE_LEVELS = [0, 0.25, 0.5, 0.75, 1];
const recovery = NOISE_LEVELS.map((w) => {
  const model = noisierEmissions(handset, w);
  const rng = makeRng(CONFIG.SIM_SEEDS.recovery);
  const visits = sampleType1(model, rng, CONFIG.SIM_N.type1);
  let right = 0, total = 0;
  const perState = STATES.map(() => ({ right: 0, total: 0 }));
  for (const v of visits) {
    const path = viterbi(model, symbolsOf(v)).path;
    path.forEach((s, t) => {
      const truth = v.true_states[t];
      total++; perState[truth].total++;
      if (s === truth) { right++; perState[truth].right++; }
    });
  }
  // Baseline for comparison: always guessing the most common true state.
  const counts = STATES.map((_, s) => perState[s].total);
  const majorityShare = Math.max(...counts) / total;
  return {
    noise_w: w,
    steps: total,
    viterbi_recovery: round(right / total),
    majority_state_share: round(majorityShare),
    per_state: STATES.map((name, s) => ({ state: name, steps: perState[s].total, recovery: round(perState[s].right / Math.max(1, perState[s].total)) })),
  };
});
for (const r of recovery) log(`  noise w=${r.noise_w}: Viterbi recovers ${(100 * r.viterbi_recovery).toFixed(1)}% of steps (always-most-common-state: ${(100 * r.majority_state_share).toFixed(1)}%)`);

// EM check on type 1: generate from a known "true" model that differs from the hand-set one,
// start EM at the hand-set model, and see whether it moves toward the truth.
log("EM parameter recovery on type 1 ...");
const trueModel = (() => {
  const rng = makeRng(CONFIG.SIM_SEEDS.recovery + 1);
  // Perturb the hand-set emissions randomly (each entry x e^N(0, 0.4)), then renormalize.
  const B = handset.B.map((row) => {
    const r = row.map((p) => p * Math.exp(rng.normal(0, 0.4)));
    const z = r.reduce((a, b) => a + b, 0);
    return r.map((p) => p / z);
  });
  return { init: handset.init.slice(), A: handset.A.map((r) => r.slice()), B };
})();
const emTrain = sampleType1(trueModel, makeRng(CONFIG.SIM_SEEDS.type1), 1000, { prefix: "em" });
const emFit = fitEM(handset, emTrain.map((v) => ({ symbols: symbolsOf(v), choice: null })));
const meanAbs = (m1, m2) => mean(m1.B.flatMap((row, s) => row.map((p, k) => Math.abs(p - m2.B[s][k]))));
const emRecovery = {
  training_visits: emTrain.length,
  iterations: emFit.iterations,
  converged: emFit.converged,
  objective_never_decreased: emFit.history.every((h, i) => i === 0 || h.objective >= emFit.history[i - 1].objective - 1e-9),
  emission_mean_abs_error_start: round(meanAbs(handset, trueModel), 5),
  emission_mean_abs_error_fitted: round(meanAbs(emFit.model, trueModel), 5),
};
log(`  EM: ${emRecovery.iterations} iterations; emission error ${emRecovery.emission_mean_abs_error_start} -> ${emRecovery.emission_mean_abs_error_fitted}; objective never decreased: ${emRecovery.objective_never_decreased}`);

// ---------------------------------------------------------------- Type 2: method comparison
function makeType2(seed, nPerLevel, prefix) {
  const rng = makeRng(seed);
  const visits = [];
  for (const h of CONFIG.SIM_HESITATION_LEVELS) {
    for (let i = 0; i < nPerLevel; i++) {
      const id = `${prefix}-h${h}-${String(i + 1).padStart(3, "0")}`;
      visits.push(prepareRecordedVisit(simulateAgentVisit(rng, { h, id }), "type2"));
    }
  }
  return visits;
}
log("Type 2 tuning and test sets ...");
const tune = makeType2(CONFIG.SIM_SEEDS.tune, CONFIG.SIM_N.tune, "tune");
const test = makeType2(CONFIG.SIM_SEEDS.test, CONFIG.SIM_N.test, "test");
log(`  ${tune.length} tuning visits, ${test.length} test visits`);

// Tune the closest-button tau on the tuning set only (lowest mean Brier over all offsets).
const tauScores = CONFIG.CLOSEST_TAU_GRID.map((tau) => ({
  tau, brier: mean(scoreRows(tune, closestMethod(tau)).map((r) => r.brier)),
}));
const bestTau = tauScores.reduce((a, b) => (b.brier < a.brier ? b : a)).tau;
log(`  closest-button tau chosen on tuning set: ${bestTau}`);

// Learned model: EM on the tuning set, last step pinned to the actual choice.
const learnedFit = fitEM(handset, tune.map((v) => ({ symbols: symbolsOf(v), choice: v.choice })));
log(`  learned model: ${learnedFit.iterations} EM iterations, converged=${learnedFit.converged}`);
const freqs = choiceFrequencies(tune);

const METHODS = [
  { id: "random", label: "Random", make: () => randomMethod() },
  { id: "majority", label: "Majority", make: () => majorityMethod(freqs) },
  { id: "closest", label: "Closest button", make: () => closestMethod(bestTau) },
  { id: "intent", label: "Intent-only", make: () => intentMethod() },
  { id: "hmm_handset", label: "HMM (hand-set)", make: () => hmmMethod(handset) },
  { id: "hmm_learned", label: "HMM (learned)", make: () => hmmMethod(learnedFit.model) },
];

const results = {};
const bootRng = makeRng(CONFIG.SIM_SEEDS.test + 7);
for (const h of CONFIG.SIM_HESITATION_LEVELS) {
  const vs = test.filter((v) => v.hesitation === h);
  results[h] = {};
  for (const m of METHODS) {
    results[h][m.id] = summarize(scoreRows(vs, m.make()), bootRng).map((r) => ({
      ...r, accuracy: round(r.accuracy), brier: round(r.brier),
      accuracy_ci: r.accuracy_ci.map((x) => round(x)), brier_ci: r.brier_ci.map((x) => round(x)),
    }));
  }
}
// All hesitation levels pooled.
results.all = {};
for (const m of METHODS) {
  results.all[m.id] = summarize(scoreRows(test, m.make()), bootRng).map((r) => ({
    ...r, accuracy: round(r.accuracy), brier: round(r.brier),
    accuracy_ci: r.accuracy_ci.map((x) => round(x)), brier_ci: r.brier_ci.map((x) => round(x)),
  }));
}

log("\nAccuracy at 3 s before the click (all hesitation levels):");
for (const m of METHODS) {
  const r = results.all[m.id].find((x) => x.offset === 3);
  log(`  ${m.label.padEnd(16)} ${(100 * r.accuracy).toFixed(1)}%  [${(100 * r.accuracy_ci[0]).toFixed(1)}, ${(100 * r.accuracy_ci[1]).toFixed(1)}]  Brier ${r.brier.toFixed(3)}  (n=${r.n})`);
}

// ---------------------------------------------------------------- Write outputs
mkdirSync(out("results"), { recursive: true });
const modelJson = (m) => ({ init: m.init.map((x) => round(x, 8)), A: m.A.map((r) => r.map((x) => round(x, 8))), B: m.B.map((r) => r.map((x) => round(x, 8))) });
const summary = {
  generated_by: "sim/evaluate.mjs",
  config_version: CONFIG.CONFIG_VERSION,
  seeds: CONFIG.SIM_SEEDS,
  offsets_s: CONFIG.SCORE_OFFSETS_S,
  hesitation_levels: CONFIG.SIM_HESITATION_LEVELS,
  n_tune: tune.length,
  n_test: test.length,
  methods: METHODS.map(({ id, label }) => ({ id, label })),
  closest_tau: bestTau,
  closest_tau_grid: tauScores.map((x) => ({ tau: x.tau, brier: round(x.brier) })),
  majority_freqs: freqs.map((x) => round(x)),
  em_learned: { iterations: learnedFit.iterations, converged: learnedFit.converged, history: learnedFit.history.map((h) => ({ iter: h.iter, logLik: round(h.logLik, 3), objective: round(h.objective, 3) })) },
  results,
};
writeFileSync(out("results/summary.json"), JSON.stringify(summary, null, 1));
writeFileSync(out("results/recovery.json"), JSON.stringify({ generated_by: "sim/evaluate.mjs", n_visits: CONFIG.SIM_N.type1, viterbi: recovery, em: emRecovery }, null, 1));
writeFileSync(out("results/model_learned.json"), JSON.stringify({ trained_on: "type 2 tuning set", n_visits: tune.length, ...modelJson(learnedFit.model) }, null, 1));

// CSV tables: one row per hesitation level x method, one column per offset.
const csv = (key) => {
  const head = ["hesitation", "method", ...CONFIG.SCORE_OFFSETS_S.map((s) => `${s}s`), ...CONFIG.SCORE_OFFSETS_S.map((s) => `n_${s}s`)];
  const lines = [head.join(",")];
  for (const h of [...CONFIG.SIM_HESITATION_LEVELS, "all"]) {
    for (const m of METHODS) {
      const rows = results[h][m.id];
      lines.push([h, m.id, ...rows.map((r) => r[key]), ...rows.map((r) => r.n)].join(","));
    }
  }
  return lines.join("\n") + "\n";
};
writeFileSync(out("results/accuracy.csv"), csv("accuracy"));
writeFileSync(out("results/brier.csv"), csv("brier"));

// Sample visits bundled with the dashboard: 30 type 1, and 8 per hesitation level of type 2.
mkdirSync(out("dashboard/public/data"), { recursive: true });
const t1Sample = sampleType1(handset, makeRng(CONFIG.SIM_SEEDS.type1), 30, { prefix: "type1" });
const t2Sample = CONFIG.SIM_HESITATION_LEVELS.flatMap((h) => test.filter((v) => v.hesitation === h).slice(0, 8))
  .map(({ trace, ...v }) => v);   // the dashboard recomputes actions/trace from raw_log
writeFileSync(out("dashboard/public/data/sims.json"), JSON.stringify({
  generated_by: "sim/evaluate.mjs",
  learned_model: modelJson(learnedFit.model),
  closest_tau: bestTau,
  visits: [...t1Sample, ...t2Sample],
}));
writeFileSync(out("dashboard/public/data/summary.json"), JSON.stringify(summary));
writeFileSync(out("dashboard/public/data/recovery.json"), JSON.stringify({ viterbi: recovery, em: emRecovery }));

// ---------------------------------------------------------------- Real visits (if present)
const realPath = out("data/real/visits.json");
if (existsSync(realPath)) {
  log("\nReal visits found: evaluating (results stay in data/real/) ...");
  const raw = JSON.parse(readFileSync(realPath, "utf8"));
  const real = raw.filter((r) => r.mode !== "demo" && r.choice).map((r) => prepareRecordedVisit(r, "real"));
  const pids = [...new Set(real.map((v) => v.pid ?? "none"))];
  // Leave-one-person-out for the learned model: train on everyone else, score the held-out person.
  const loppRows = [];
  for (const pid of pids) {
    const train = real.filter((v) => (v.pid ?? "none") !== pid);
    const held = real.filter((v) => (v.pid ?? "none") === pid);
    if (train.length === 0) continue;
    const fit = fitEM(handset, train.map((v) => ({ symbols: symbolsOf(v), choice: v.choice })));
    loppRows.push(...scoreRows(held, hmmMethod(fit.model), undefined, (v) => v.pid ?? "none"));
  }
  const byPid = (v) => v.pid ?? "none";
  const rr = {
    n_visits: real.length,
    participants: pids.length,
    note: "Tiny sample; bootstrap resamples participants. Learned model scored leave-one-person-out.",
    methods: {
      random: summarize(scoreRows(real, randomMethod(), undefined, byPid), bootRng),
      majority_from_sims: summarize(scoreRows(real, majorityMethod(freqs), undefined, byPid), bootRng),
      closest: summarize(scoreRows(real, closestMethod(bestTau), undefined, byPid), bootRng),
      intent: summarize(scoreRows(real, intentMethod(), undefined, byPid), bootRng),
      hmm_handset: summarize(scoreRows(real, hmmMethod(handset), undefined, byPid), bootRng),
      hmm_learned_lopo: summarize(loppRows, bootRng),
    },
  };
  writeFileSync(join(ROOT, "data/real/results_real.json"), JSON.stringify(rr, null, 1));
  log(`  ${real.length} real visits from ${pids.length} participants -> data/real/results_real.json`);
}
log("\nDone. Wrote results/ and dashboard/public/data/.");
