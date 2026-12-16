// Learned model ("option C", SPEC Section 7.4): fit the HMM's probabilities to training visits
// with EM (the Baum-Welch algorithm).
//
// Plain-language summary of one EM round:
//   E-step: with the current model, work out for every visit and every step how likely each
//           hidden state was (gamma), and how likely each state-to-state move was (xi). This
//           uses the forward pass (past) and a backward pass (future).
//   M-step: re-estimate the probabilities as "expected counts", e.g.
//           B[s][k] = expected times state s produced action k / expected time spent in s.
// Repeat until the fit stops improving.
//
// Two project-specific rules:
//   1. The final step is pinned to the state matching the visitor's actual choice
//      (web -> LEAN_WEB, ...). This is how the click "teaches" the model.
//   2. Smoothing: a pseudocount (EM_PSEUDOCOUNT, default 1) is added to every expected count, so
//      no probability can become 0. Formally this is MAP estimation with a Dirichlet prior, and
//      the quantity EM never decreases is  log-likelihood + pseudocount * sum(log parameters).
// The start distribution is kept as given (everyone starts UNDECIDED), so the hand-set
// structure stays the same.

import { CONFIG, OPTIONS } from "./config.js";
import { validateModel } from "./hmm.js";

const sum = (a) => a.reduce((x, y) => x + y, 0);

// Which final state a choice pins the last step to: web -> 1, ai -> 2, person -> 3.
export function finalMaskForChoice(choice, nStates = 4) {
  const mask = new Array(nStates).fill(0);
  mask[OPTIONS.indexOf(choice) + 1] = 1;
  return mask;
}

// Scaled forward-backward for one sequence. `finalMask` (or null) multiplies the last step's
// emission, so only allowed final states count.
// Returns gamma[t][s], xiSum[i][j] (summed over t), and logLik = log P(actions, final rule).
export function forwardBackward(model, symbols, finalMask = null) {
  const n = model.init.length;
  const T = symbols.length;
  const emit = (t, s) => model.B[s][symbols[t]] * (finalMask && t === T - 1 ? finalMask[s] : 1);

  // Forward, rescaled each step (alpha[t] sums to 1, c[t] is the scale factor).
  const alpha = [];
  const c = [];
  for (let t = 0; t < T; t++) {
    const a = new Array(n);
    for (let s = 0; s < n; s++) {
      let pred = 0;
      if (t === 0) pred = model.init[s];
      else for (let j = 0; j < n; j++) pred += alpha[t - 1][j] * model.A[j][s];
      a[s] = pred * emit(t, s);
    }
    const ct = sum(a);
    if (!(ct > 0)) throw new Error("forwardBackward: sequence has probability 0 under the model");
    c.push(ct);
    alpha.push(a.map((v) => v / ct));
  }

  // Backward, using the same scale factors.
  const beta = new Array(T);
  beta[T - 1] = new Array(n).fill(1);
  for (let t = T - 2; t >= 0; t--) {
    const b = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) b[i] += model.A[i][j] * emit(t + 1, j) * beta[t + 1][j];
      b[i] /= c[t + 1];
    }
    beta[t] = b;
  }

  // State probabilities given the whole visit.
  const gamma = alpha.map((a, t) => {
    const g = a.map((v, s) => v * beta[t][s]);
    const z = sum(g);
    return g.map((v) => v / z);
  });

  // Expected transition counts, summed over time.
  const xiSum = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let t = 0; t < T - 1; t++) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        xiSum[i][j] += (alpha[t][i] * model.A[i][j] * emit(t + 1, j) * beta[t + 1][j]) / c[t + 1];
      }
    }
  }

  return { gamma, xiSum, logLik: sum(c.map(Math.log)) };
}

// The quantity EM never decreases: total log-likelihood + pseudocount * sum of log parameters
// that are being fitted (the log of the Dirichlet prior, up to a constant).
export function penalizedObjective(model, logLik, alpha, fitTransitions) {
  let prior = 0;
  for (const row of model.B) for (const p of row) prior += Math.log(p);
  if (fitTransitions) for (const row of model.A) for (const p of row) prior += Math.log(p);
  return logLik + alpha * prior;
}

// Fit a model to training data.
//   startModel: where EM starts (e.g. the hand-set model)
//   data: array of { symbols: [indices], choice: "web" | "ai" | "person" | null }
//         (choice null = don't pin the last step)
// Returns { model, history: [{ iter, logLik, objective }], iterations, converged }.
export function fitEM(startModel, data, config = CONFIG) {
  const alphaPC = config.EM_PSEUDOCOUNT;
  const fitA = config.EM_FIT_TRANSITIONS;
  const n = startModel.init.length;
  const m = startModel.B[0].length;
  const usable = data.filter((d) => d.symbols.length > 0);
  if (usable.length === 0) throw new Error("fitEM: no training visits with at least one action");

  let model = {
    init: startModel.init.slice(),
    A: startModel.A.map((r) => r.slice()),
    B: startModel.B.map((r) => r.slice()),
  };
  const history = [];
  let converged = false;
  let prevObjective = -Infinity;

  for (let iter = 0; iter <= config.EM_MAX_ITERS; iter++) {
    // E-step over all visits.
    const emitCount = Array.from({ length: n }, () => new Array(m).fill(0));
    const transCount = Array.from({ length: n }, () => new Array(n).fill(0));
    let totalLogLik = 0;
    for (const d of usable) {
      const mask = d.choice ? finalMaskForChoice(d.choice, n) : null;
      const fb = forwardBackward(model, d.symbols, mask);
      totalLogLik += fb.logLik;
      fb.gamma.forEach((g, t) => { for (let s = 0; s < n; s++) emitCount[s][d.symbols[t]] += g[s]; });
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) transCount[i][j] += fb.xiSum[i][j];
    }
    const objective = penalizedObjective(model, totalLogLik, alphaPC, fitA);
    history.push({ iter, logLik: totalLogLik, objective });

    // Stop when the gain per visit is tiny (the objective is for the model just evaluated).
    if (iter > 0 && (objective - prevObjective) / usable.length < config.EM_TOL) { converged = true; break; }
    if (iter === config.EM_MAX_ITERS) break;
    prevObjective = objective;

    // M-step: smoothed expected counts -> probabilities.
    const B = emitCount.map((row) => {
      const z = sum(row) + alphaPC * m;
      return row.map((v) => (v + alphaPC) / z);
    });
    const A = fitA
      ? transCount.map((row) => {
        const z = sum(row) + alphaPC * n;
        return row.map((v) => (v + alphaPC) / z);
      })
      : model.A;
    model = { init: model.init, A, B };
  }

  // Remove tiny rounding drift so rows sum to 1 within 1e-9, then check the model.
  const renorm = (row) => { const z = sum(row); return row.map((v) => v / z); };
  model = { init: renorm(model.init), A: model.A.map(renorm), B: model.B.map(renorm) };
  validateModel(model);
  return { model, history, iterations: history.length - 1, converged };
}
