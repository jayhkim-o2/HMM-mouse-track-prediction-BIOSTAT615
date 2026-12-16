// Type 1 simulated visitors (SPEC Section 9.1): sampled from an HMM itself.
// Each visit is a true hidden-state path, an action per step, made-up time gaps between
// actions, and a final choice. Used for checking correctness and recovery, never for claims
// that one method beats another (the data come from the model being tested).

import { CONFIG, OPTIONS, SYMBOLS } from "./config.js";

// Sample one visit with `nSteps` actions from `model`, using the seeded `rng` (core/rng.js).
// Choice = the final state's lean; if the final state is UNDECIDED, drawn from BASE_CHOICE.
export function sampleType1Visit(model, rng, nSteps, id, config = CONFIG) {
  const states = [];
  const actions = [];
  let t = 0;
  let s = rng.categorical(model.init);
  for (let step = 0; step < nSteps; step++) {
    if (step > 0) s = rng.categorical(model.A[s]);
    t += Math.max(1, Math.round(rng.exponential(config.SIM_GAP_MEAN_MS)));
    states.push(s);
    actions.push({ t, symbol: SYMBOLS[rng.categorical(model.B[s])], detail: null });
  }
  const last = states[states.length - 1];
  const choiceIndex = last === 0 ? rng.categorical(config.BASE_CHOICE) : last - 1;
  // The click happens one more gap after the last action.
  const choiceT = t + Math.max(1, Math.round(rng.exponential(config.SIM_GAP_MEAN_MS)));
  return {
    visit_id: id,
    dataset: "type1",
    mode: "sim",
    pid: null,
    persona_id: null,
    choice: OPTIONS[choiceIndex],
    choice_t: choiceT,
    actions,
    true_states: states,
  };
}

// Sample `n` visits. Lengths are drawn uniformly between minSteps and maxSteps.
export function sampleType1(model, rng, n, { minSteps = 8, maxSteps = 30, prefix = "t1" } = {}) {
  const visits = [];
  for (let i = 0; i < n; i++) {
    const len = rng.int(minSteps, maxSteps);
    visits.push(sampleType1Visit(model, rng, len, `${prefix}-${String(i + 1).padStart(4, "0")}`));
  }
  return visits;
}

// Make the emissions noisier by mixing each emission row toward uniform:
//   B' = (1 - w) * B + w * uniform.   w = 0 keeps the model; w = 1 makes actions uninformative.
export function noisierEmissions(model, w) {
  const m = model.B[0].length;
  return {
    init: model.init.slice(),
    A: model.A.map((r) => r.slice()),
    B: model.B.map((row) => row.map((p) => (1 - w) * p + w / m)),
  };
}
