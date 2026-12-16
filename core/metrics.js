// Scoring (SPEC Section 8.2): accuracy and Brier score at fixed times before the click,
// with 95% bootstrap intervals.

import { CONFIG, OPTIONS } from "./config.js";

// Brier score for one prediction: squared distance to the one-hot truth. 0 is perfect,
// 2 is the worst possible, and always guessing 1/3 each gives 2/3.
export function brier(probs, choice) {
  const truth = OPTIONS.indexOf(choice);
  return probs.reduce((acc, p, k) => acc + (p - (k === truth ? 1 : 0)) ** 2, 0);
}

// Is the top guess right? Ties go to the earlier option (web, ai, person).
export function isCorrect(probs, choice) {
  let top = 0;
  for (let k = 1; k < probs.length; k++) if (probs[k] > probs[top]) top = k;
  return OPTIONS[top] === choice;
}

// Score one method on every visit at each offset (seconds before the click).
// A visit shorter than an offset is skipped at that offset.
// Returns rows: [{ offset, visit_id, cluster, correct, brier }].
export function scoreRows(visits, estimate, offsets = CONFIG.SCORE_OFFSETS_S, clusterOf = (v) => v.visit_id) {
  const rows = [];
  for (const v of visits) {
    for (const s of offsets) {
      const t = v.choice_t - s * 1000;
      if (t < 0) continue;
      const p = estimate(v, t);
      rows.push({ offset: s, visit_id: v.visit_id, cluster: clusterOf(v), correct: isCorrect(p, v.choice) ? 1 : 0, brier: brier(p, v.choice) });
    }
  }
  return rows;
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const quantile = (sorted, q) => {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

// Summarize score rows per offset: n, accuracy, Brier, and 95% bootstrap intervals.
// The bootstrap resamples clusters (visits for simulated data, participants for real data).
export function summarize(rows, rng, offsets = CONFIG.SCORE_OFFSETS_S, nBoot = CONFIG.BOOTSTRAP_N) {
  return offsets.map((s) => {
    const r = rows.filter((x) => x.offset === s);
    const byCluster = new Map();
    for (const x of r) {
      if (!byCluster.has(x.cluster)) byCluster.set(x.cluster, []);
      byCluster.get(x.cluster).push(x);
    }
    const clusters = [...byCluster.values()];
    const acc = mean(r.map((x) => x.correct));
    const bri = mean(r.map((x) => x.brier));
    const bootAcc = [], bootBri = [];
    if (clusters.length > 1) {
      for (let b = 0; b < nBoot; b++) {
        const sample = [];
        for (let i = 0; i < clusters.length; i++) sample.push(...clusters[Math.floor(rng.random() * clusters.length)]);
        bootAcc.push(mean(sample.map((x) => x.correct)));
        bootBri.push(mean(sample.map((x) => x.brier)));
      }
    }
    bootAcc.sort((a, b) => a - b);
    bootBri.sort((a, b) => a - b);
    return {
      offset: s,
      n: r.length,
      clusters: clusters.length,
      accuracy: acc,
      accuracy_ci: [quantile(bootAcc, 0.025), quantile(bootAcc, 0.975)],
      brier: bri,
      brier_ci: [quantile(bootBri, 0.025), quantile(bootBri, 0.975)],
    };
  });
}
