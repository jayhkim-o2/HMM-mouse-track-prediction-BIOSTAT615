// Prediction methods compared in the evaluation (SPEC Section 8.1).
// Every method is a function  estimate(visit, t) -> [P(web), P(ai), P(person)]
// that may only use what had happened by time t (ms since "I agree").
//
// A "visit" here is the common format used by the simulators, the evaluation and the dashboard:
//   { visit_id, dataset, choice, choice_t, actions: [{t, symbol, detail}],
//     trace?: [{t, dist: {web, ai, person}, probs: {web, ai, person}}],   (raw-log visits only)
//     raw_log?, true_states?, true_intent?, ... }

import { CONFIG, OPTIONS, SYM } from "./config.js";
import { convertWithTrace } from "./converter.js";
import { forwardScaled, choiceGuess } from "./hmm.js";

const UNIFORM = OPTIONS.map(() => 1 / OPTIONS.length);

// Turn a recorded visit (metadata + raw_log, as the site saves it) into the common format.
export function prepareRecordedVisit(rec, dataset = "real") {
  const { actions, trace } = convertWithTrace(rec.raw_log);
  const choiceEv = rec.raw_log.find((e) => e.type === "choice");
  return {
    ...rec,
    dataset,
    choice: rec.choice ?? choiceEv?.option ?? null,
    choice_t: choiceEv ? choiceEv.t : (rec.raw_log.at(-1)?.t ?? 0),
    actions,
    trace,
  };
}

// The last trace entry at or before time t (binary search; trace is in time order).
function traceAt(trace, t) {
  if (!trace || trace.length === 0 || trace[0].t > t) return null;
  let lo = 0, hi = trace.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (trace[mid].t <= t) lo = mid; else hi = mid - 1;
  }
  return trace[lo];
}

// 1. Random: always 1/3 each.
export const randomMethod = () => () => UNIFORM.slice();

// 2. Majority: the training choice frequencies, always.
export function choiceFrequencies(visits) {
  const counts = OPTIONS.map((o) => visits.filter((v) => v.choice === o).length);
  const total = counts.reduce((a, b) => a + b, 0);
  return total === 0 ? UNIFORM.slice() : counts.map((c) => c / total);
}
export const majorityMethod = (freqs) => () => freqs.slice();

// 3. Closest button: softmax(-distance / tau) over the pointer's distance to each button.
// Needs a pointer trace (raw-log visits); without one it falls back to 1/3 each.
export const closestMethod = (tau) => (visit, t) => {
  const e = traceAt(visit.trace, t);
  if (!e) return UNIFORM.slice();
  const scores = OPTIONS.map((o) => -e.dist[o] / tau);
  const mx = Math.max(...scores);
  const w = scores.map((s) => Math.exp(s - mx));
  const z = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / z);
};

// 4. Intent-only: the intent module's probabilities on their own.
export const intentMethod = () => (visit, t) => {
  const e = traceAt(visit.trace, t);
  return e ? OPTIONS.map((o) => e.probs[o]) : UNIFORM.slice();
};

// 5. HMM: the choice guess (SPEC 7.2) after the last action at or before t.
// Filtered probabilities are computed once per visit and cached.
export const hmmMethod = (model, base = CONFIG.BASE_CHOICE) => {
  const cache = new WeakMap();
  return (visit, t) => {
    let f = cache.get(visit);
    if (!f) {
      f = forwardScaled(model, visit.actions.map((a) => SYM[a.symbol])).filtered;
      cache.set(visit, f);
    }
    let k = -1;
    while (k + 1 < visit.actions.length && visit.actions[k + 1].t <= t) k++;
    const filtered = k < 0 ? model.init : f[k];
    return choiceGuess(filtered, base);
  };
};
