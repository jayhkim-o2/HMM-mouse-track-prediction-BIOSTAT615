// Loading and preparing visits for the dashboard. All math comes from ../../core (shared with
// the site, the simulators and the tests).

import { SYM, CONFIG } from "../../core/config.js";
import { forwardScaled, viterbi, choiceGuess } from "../../core/hmm.js";
import { handsetModel } from "../../core/model_handset.js";
import { prepareRecordedVisit, hmmMethod } from "../../core/baselines.js";
import { isCorrect } from "../../core/metrics.js";

export const HANDSET = handsetModel();

const url = (name) => `${import.meta.env.BASE_URL}data/${name}`;
async function getJson(name) {
  const res = await fetch(url(name));
  if (!res.ok) throw new Error(`Could not load ${name} (${res.status})`);
  return res.json();
}

// Bundled simulated data + evaluation results.
export async function loadBundled() {
  const [sims, summary, recovery] = await Promise.all([getJson("sims.json"), getJson("summary.json"), getJson("recovery.json")]);
  const visits = sims.visits.map((v) => (v.raw_log ? prepareRecordedVisit(v, v.dataset) : v));
  return { visits, learned: sims.learned_model, summary, recovery };
}

// Real data from a file the researcher picks: either one downloaded recording (an object) or
// the list written by python/export_visits.py. Kept in browser memory only.
export function parseRealFile(text) {
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list
    .filter((r) => Array.isArray(r.raw_log))
    .map((r) => prepareRecordedVisit({ ...r, visit_id: r.visit_id ?? `file-${Math.random().toString(36).slice(2, 8)}` }, "real"));
}

// Everything the visit views need for one visit and one model (cached per model).
const analysisCache = new WeakMap();
export function analyze(visit, model) {
  let byModel = analysisCache.get(visit);
  if (!byModel) { byModel = new Map(); analysisCache.set(visit, byModel); }
  if (byModel.has(model)) return byModel.get(model);
  const symbols = visit.actions.map((a) => SYM[a.symbol]);
  const f = forwardScaled(model, symbols);
  const filtered = [model.init.slice(), ...f.filtered];               // index 0 = before any action
  const times = [0, ...visit.actions.map((a) => a.t)];
  const path = symbols.length ? viterbi(model, symbols).path : [];
  const guess3 = visit.choice_t >= 3000 ? hmmMethod(model)(visit, visit.choice_t - 3000) : null;
  const result = {
    filtered, times, path,
    guesses: filtered.map((p) => choiceGuess(p, CONFIG.BASE_CHOICE)),
    guess3,
    right3: guess3 ? isCorrect(guess3, visit.choice) : null,
  };
  byModel.set(model, result);
  return result;
}

// Index of the last action at or before time t (0 = none yet; matches `filtered`).
export function stepAt(times, t) {
  let k = 0;
  while (k + 1 < times.length && times[k + 1] <= t) k++;
  return k;
}
