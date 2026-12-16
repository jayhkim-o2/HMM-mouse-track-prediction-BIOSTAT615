// Exports HMM test cases with the JS answers, for the independent Python check (SPEC test 3).
//     node sim/export_cases.mjs          -> results/hmm_cases.json
// Then:  python python/compare.py
// Cases: random models of several sizes with short and long sequences, plus the hand-set model.

import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { makeRng } from "../core/rng.js";
import { forwardScaled, viterbi } from "../core/hmm.js";
import { handsetModel } from "../core/model_handset.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const rng = makeRng(31415);

const randomRow = (n) => {
  const v = Array.from({ length: n }, () => 0.05 + rng.random());
  const z = v.reduce((a, b) => a + b, 0);
  return v.map((x) => x / z);
};
const randomModel = (n, m) => ({
  init: randomRow(n),
  A: Array.from({ length: n }, () => randomRow(n)),
  B: Array.from({ length: n }, () => randomRow(m)),
});

const cases = [];
const add = (model, symbols, label) => {
  const f = forwardScaled(model, symbols);
  const v = viterbi(model, symbols);
  cases.push({ label, model, symbols, filtered: f.filtered, logLik: f.logLik, viterbi_path: v.path, viterbi_logProb: v.logProb });
};

for (let i = 0; i < 200; i++) {
  const n = rng.int(2, 6), m = rng.int(2, 16);
  const T = i < 150 ? rng.int(1, 30) : rng.int(200, 1000);
  add(randomModel(n, m), Array.from({ length: T }, () => rng.int(0, m - 1)), `random-${i}`);
}
const hs = handsetModel();
for (let i = 0; i < 20; i++) add(hs, Array.from({ length: rng.int(5, 2000) }, () => rng.int(0, 15)), `handset-${i}`);

mkdirSync(join(ROOT, "results"), { recursive: true });
writeFileSync(join(ROOT, "results/hmm_cases.json"), JSON.stringify({ generated_by: "sim/export_cases.mjs", cases }));
console.log(`Wrote ${cases.length} cases to results/hmm_cases.json`);
