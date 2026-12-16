// Researcher dashboard (SPEC Section 12): visit list, visit detail, replay, summary.
import { useEffect, useMemo, useState, useRef } from "react";
import { STATES } from "../../core/config.js";
import { loadBundled, parseRealFile, analyze, HANDSET } from "./data.js";
import { VisitChart, StateLegend, AccuracyPanels, OPTION_LABELS, OPTION_COLORS, METHOD_COLORS } from "./charts.jsx";

const DATASET_LABELS = { type1: "Type 1 sim (HMM sampler)", type2: "Type 2 sim (mouse agent)", real: "Real (from file)" };
const TABS = [["visits", "Visits"], ["detail", "Visit detail"], ["replay", "Replay"], ["summary", "Summary"]];

export default function App() {
  const [bundle, setBundle] = useState(null);
  const [error, setError] = useState(null);
  const [realVisits, setRealVisits] = useState([]);
  const [tab, setTab] = useState("visits");
  const [selectedId, setSelectedId] = useState(null);
  const [modelKey, setModelKey] = useState("handset");
  const [cursorT, setCursorT] = useState(null);

  useEffect(() => { loadBundled().then(setBundle).catch((e) => setError(e.message)); }, []);

  const allVisits = useMemo(() => [...(bundle?.visits ?? []), ...realVisits], [bundle, realVisits]);
  const model = modelKey === "learned" && bundle ? bundle.learned : HANDSET;
  const selected = allVisits.find((v) => v.visit_id === selectedId) ?? null;

  function onFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      try {
        const vs = parseRealFile(txt);
        setRealVisits((old) => [...old.filter((o) => !vs.some((v) => v.visit_id === o.visit_id)), ...vs]);
        if (vs[0]) { setSelectedId(vs[0].visit_id); setTab("detail"); }
      } catch (err) { setError(`Could not read ${file.name}: ${err.message}`); }
    });
  }
  const open = (id) => { setSelectedId(id); setCursorT(null); setTab("detail"); };

  return (
    <>
      <header className="top">
        <h1>Survey-Mode Intent Predictor · Researcher dashboard</h1>
        <nav className="tabs" aria-label="Views">
          {TABS.map(([id, label]) => <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>{label}</button>)}
        </nav>
        <label className="ctl">Model
          <select value={modelKey} onChange={(e) => setModelKey(e.target.value)}>
            <option value="handset">HMM (hand-set)</option>
            <option value="learned">HMM (learned by EM)</option>
          </select>
        </label>
        <label className="ctl">Open real visits
          <input type="file" accept=".json,application/json" onChange={onFile} />
        </label>
      </header>
      <main>
        {error && <div className="card bad">{error}</div>}
        {!bundle && !error && <div className="card">Loading…</div>}
        {bundle && tab === "visits" && <VisitList visits={allVisits} model={model} selectedId={selectedId} onOpen={open} />}
        {bundle && tab === "detail" && <VisitDetail visit={selected} model={model} cursorT={cursorT} setCursorT={setCursorT} goReplay={() => setTab("replay")} />}
        {bundle && tab === "replay" && <Replay visit={selected} model={model} cursorT={cursorT} setCursorT={setCursorT} />}
        {bundle && tab === "summary" && <Summary summary={bundle.summary} recovery={bundle.recovery} />}
        <p className="muted">Real visits opened here stay in this browser tab only; nothing is uploaded. Simulated visits and results come from <code>sim/evaluate.mjs</code>.</p>
      </main>
    </>
  );
}

// ------------------------------------------------------------------ Visit list
export function VisitList({ visits, model, selectedId, onOpen }) {
  const [dataset, setDataset] = useState("all");
  const [mode, setMode] = useState("all");
  const modes = [...new Set(visits.map((v) => v.mode))];
  const rows = visits.filter((v) => (dataset === "all" || v.dataset === dataset) && (mode === "all" || v.mode === mode));
  return (
    <div className="card">
      <h2>Visits</h2>
      <div className="row filters">
        <label className="ctl">Dataset
          <select value={dataset} onChange={(e) => setDataset(e.target.value)}>
            <option value="all">All</option>
            {Object.entries(DATASET_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="ctl">Mode
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="all">All</option>
            {modes.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <span className="muted">{rows.length} visits · click a row to open it</span>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>ID</th><th>Dataset</th><th>pid</th><th>Persona</th><th className="num">Length</th><th className="num">Actions</th><th>Choice</th><th>HMM guess 3 s before click</th></tr></thead>
          <tbody>
            {rows.map((v) => {
              const a = analyze(v, model);
              return (
                <tr key={v.visit_id} className="click" aria-selected={v.visit_id === selectedId} onClick={() => onOpen(v.visit_id)}>
                  <td>{v.visit_id}</td>
                  <td>{v.dataset}{v.hesitation != null ? ` (h=${v.hesitation})` : ""}</td>
                  <td>{v.pid ?? "–"}</td>
                  <td>{v.persona_id ?? "–"}</td>
                  <td className="num">{(v.choice_t / 1000).toFixed(1)} s</td>
                  <td className="num">{v.actions.length}</td>
                  <td>{OPTION_LABELS[v.choice] ?? v.choice}</td>
                  <td>{a.guess3 == null ? <span className="muted">visit &lt; 3 s</span> : <span className={a.right3 ? "ok" : "bad"}>{a.right3 ? "✓" : "✗"} {OPTION_LABELS[["web", "ai", "person"][a.guess3.indexOf(Math.max(...a.guess3))]]} ({Math.round(100 * Math.max(...a.guess3))}%)</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Visit detail
export function VisitDetail({ visit, model, cursorT, setCursorT, goReplay }) {
  const [xMode, setXMode] = useState("time");
  if (!visit) return <div className="card">Pick a visit in the Visits list first.</div>;
  const a = analyze(visit, model);
  const k = cursorT == null ? a.filtered.length - 1 : a.times.filter((t, i) => i === 0 || t <= cursorT).length - 1;
  const g = a.guesses[k];
  return (
    <>
      <div className="card">
        <h2>{visit.visit_id}</h2>
        <div className="row muted">
          <span>{DATASET_LABELS[visit.dataset]}{visit.hesitation != null ? `, hesitation ${visit.hesitation}` : ""}</span>
          <span>{visit.actions.length} actions over {(visit.choice_t / 1000).toFixed(1)} s</span>
          <span>Chose <strong style={{ color: "var(--text-primary)" }}>{OPTION_LABELS[visit.choice]}</strong></span>
          {visit.card_order && <span>Card order: {visit.card_order.join(", ")}</span>}
          {visit.raw_log && <button className="btn" onClick={goReplay}>Replay this visit</button>}
        </div>
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2>Hidden state over the visit</h2>
          <div className="row">
            <span className="muted">x-axis:</span>
            <button className="btn" aria-pressed={xMode === "time"} onClick={() => setXMode("time")}>Time</button>
            <button className="btn" aria-pressed={xMode === "action"} onClick={() => setXMode("action")}>Action number</button>
          </div>
        </div>
        <StateLegend extra={visit.true_intent ? [<span key="i" className="muted">Agent strip: color = option it was heading to (gray = browsing)</span>] : []} />
        <VisitChart visit={visit} analysis={a} xMode={xMode} cursorT={cursorT} onCursor={setCursorT} />
        <p className="muted">Top: forward (live) probabilities of each hidden state, using only actions so far. Ticks: actions (hover for names). Strips: Viterbi's hindsight path{visit.true_states ? ", the true simulated states" : ""}{visit.true_intent ? ", and the agent's own intent" : ""}.</p>
        <div className="row">
          <strong>Choice guess {cursorT == null ? "just before the click" : `at ${(cursorT / 1000).toFixed(1)} s`}:</strong>
          {["web", "ai", "person"].map((o, i) => <span key={o}><span className="sw" style={{ display: "inline-block", width: 10, height: 10, background: OPTION_COLORS[o], marginRight: 5, borderRadius: 2 }} />{OPTION_LABELS[o]} {Math.round(100 * g[i])}%</span>)}
        </div>
      </div>
      <div className="card">
        <h2>Actions</h2>
        <div className="table-wrap" style={{ maxHeight: 260 }}>
          <table>
            <thead><tr><th className="num">#</th><th className="num">Time</th><th>Action</th>{STATES.map((s) => <th key={s} className="num">{s}</th>)}<th>Viterbi</th></tr></thead>
            <tbody>
              {visit.actions.map((act, i) => (
                <tr key={i}><td className="num">{i + 1}</td><td className="num">{(act.t / 1000).toFixed(1)} s</td><td>{act.symbol}{act.detail ? <span className="muted"> {act.detail}</span> : null}</td>
                  {a.filtered[i + 1].map((p, s) => <td key={s} className="num">{Math.round(100 * p)}%</td>)}<td>{STATES[a.path[i]]}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Replay
export function Replay({ visit, model, cursorT, setCursorT }) {
  const [playing, setPlaying] = useState(false);
  const raf = useRef(null);
  const t = cursorT ?? 0;
  useEffect(() => {
    if (!playing || !visit) return undefined;
    let last = performance.now();
    const tick = (now) => {
      const dt = now - last; last = now;
      setCursorT((old) => {
        const next = (old ?? 0) + dt * 2;               // 2x speed
        if (next >= visit.choice_t) { setPlaying(false); return visit.choice_t; }
        return next;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, visit, setCursorT]);

  if (!visit) return <div className="card">Pick a visit in the Visits list first.</div>;
  if (!visit.raw_log) return <div className="card">Replay needs a raw log; type 1 sims only have actions. Pick a type 2 or real visit.</div>;

  const log = visit.raw_log;
  const layout = [...log].filter((e) => e.type === "layout" && e.t <= t).at(-1) ?? log.find((e) => e.type === "layout");
  const scrollY = [...log].filter((e) => e.type === "scroll" && e.t <= t).at(-1)?.scrollY ?? 0;
  // Mouse trail in page coordinates (client y + scroll position at that moment).
  let sy = 0;
  const trail = [];
  for (const e of log) {
    if (e.t > t) break;
    if (e.type === "scroll") sy = e.scrollY;
    if (e.type === "mouse") trail.push([e.clientX, e.clientY + sy]);
  }
  const pageH = Math.max(...Object.values(layout.sections).map((r) => r.y + r.h)) + 80;
  const W = layout.w, S = 300 / W;                         // scale page to 300 px wide
  const zone = 150;
  const a = analyze(visit, model);
  const k = a.times.filter((tt, i) => i === 0 || tt <= t).length - 1;

  return (
    <div className="grid2">
      <div className="card">
        <h2>Replay: {visit.visit_id}</h2>
        <div className="row">
          <button className="btn" onClick={() => { if (t >= visit.choice_t) setCursorT(0); setPlaying(!playing); }}>{playing ? "Pause" : "Play"}</button>
          <input type="range" min="0" max={visit.choice_t} value={t} onChange={(e) => { setPlaying(false); setCursorT(Number(e.target.value)); }} style={{ flex: 1, minWidth: 160 }} aria-label="Time in visit" />
          <span className="muted">{(t / 1000).toFixed(1)} / {(visit.choice_t / 1000).toFixed(1)} s</span>
        </div>
        <svg className="chart" viewBox={`0 0 ${W * S} ${pageH * S}`} style={{ maxWidth: 320, margin: "8px auto" }} role="img" aria-label="Miniature page with sections, button zones, viewport and mouse trail">
          {Object.entries(layout.sections).map(([name, r]) => (
            <g key={name}><rect x={r.x * S} y={r.y * S} width={r.w * S} height={r.h * S} fill="var(--surface-0)" stroke="var(--line)" /><text x={(r.x + 8) * S} y={(r.y + 40) * S} style={{ fontSize: 9 }}>{name}</text></g>
          ))}
          {Object.entries(layout.buttons).map(([o, r]) => (
            <g key={o}>
              <rect x={(r.x - zone) * S} y={(r.y - zone) * S} width={(r.w + 2 * zone) * S} height={(r.h + 2 * zone) * S} rx={zone * S} fill="none" stroke={OPTION_COLORS[o]} strokeDasharray="2 2" opacity="0.7" />
              <rect x={r.x * S} y={r.y * S} width={r.w * S} height={r.h * S} fill={OPTION_COLORS[o]} rx="2"><title>{`${OPTION_LABELS[o]} button (dashed: 150 px zone)`}</title></rect>
            </g>
          ))}
          <rect x="0" y={scrollY * S} width={W * S} height={layout.h * S} fill="var(--accent)" opacity="0.08" stroke="var(--accent)" />
          <polyline points={trail.map(([x, y]) => `${x * S},${y * S}`).join(" ")} fill="none" stroke="var(--text-primary)" strokeWidth="1" opacity="0.7" />
          {trail.length > 0 && <circle cx={trail.at(-1)[0] * S} cy={trail.at(-1)[1] * S} r="3" fill="var(--text-primary)" />}
        </svg>
        <p className="muted">Shaded box: the visible screen. Dashed outlines: the 150 px zone around each button. Line: mouse trail so far.</p>
      </div>
      <div className="card">
        <h2>Model at {(t / 1000).toFixed(1)} s</h2>
        <StateLegend />
        {STATES.map((s, i) => (
          <div key={s} className="row" style={{ marginBottom: 4 }}>
            <span style={{ width: 120 }}>{["Undecided", "Leaning web", "Leaning AI", "Leaning person"][i]}</span>
            <span style={{ flex: 1, height: 10, background: "var(--grid)", borderRadius: 5, overflow: "hidden" }}>
              <span style={{ display: "block", height: "100%", width: `${100 * a.filtered[k][i]}%`, background: ["var(--undecided)", "var(--s1)", "var(--s2)", "var(--s3)"][i] }} />
            </span>
            <span className="num" style={{ width: 40, textAlign: "right" }}>{Math.round(100 * a.filtered[k][i])}%</span>
          </div>
        ))}
        <p>Last action: <strong>{k > 0 ? visit.actions[k - 1].symbol : "none yet"}</strong></p>
        <VisitChart visit={visit} analysis={a} xMode="time" cursorT={t} onCursor={(tt) => { setPlaying(false); setCursorT(tt); }} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Summary
export function Summary({ summary, recovery }) {
  const [shown, setShown] = useState(Object.fromEntries(summary.methods.map((m) => [m.id, true])));
  const [metric, setMetric] = useState("accuracy");
  const [level, setLevel] = useState("all");
  return (
    <>
      <div className="card">
        <h2>Method comparison on type 2 simulated visitors (test set, n = {summary.n_test})</h2>
        <p className="muted">Each method may use only what happened up to that moment. Closest-button τ = {summary.closest_tau} px and the learned model were fitted on a separate tuning set (n = {summary.n_tune}). Hover a point for its 95% bootstrap interval and n.</p>
        <div className="row filters">
          <button className="btn" aria-pressed={metric === "accuracy"} onClick={() => setMetric("accuracy")}>Accuracy</button>
          <button className="btn" aria-pressed={metric === "brier"} onClick={() => setMetric("brier")}>Brier score (lower is better)</button>
          {summary.methods.map((m, i) => (
            <label key={m.id} className="ctl"><input type="checkbox" checked={shown[m.id]} onChange={() => setShown({ ...shown, [m.id]: !shown[m.id] })} />
              <span className="ln" style={{ display: "inline-block", width: 16, height: 2, background: METHOD_COLORS[i] }} />{m.label}</label>
          ))}
        </div>
        <AccuracyPanels summary={summary} shown={shown} metric={metric} />
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2>Brier score and accuracy by seconds before the click</h2>
          <label className="ctl">Hesitation
            <select value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="all">All pooled</option>
              {summary.hesitation_levels.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
          </label>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Method</th>{summary.offsets_s.map((s) => <th key={s} className="num">{s} s</th>)}</tr></thead>
            <tbody>
              {summary.methods.map((m) => (
                <tr key={m.id}><td>{m.label}</td>{summary.results[level][m.id].map((r) => <td key={r.offset} className="num">{r.brier.toFixed(3)} <span className="muted">({Math.round(100 * r.accuracy)}%)</span></td>)}</tr>
              ))}
              <tr><td className="muted">n visits</td>{summary.results[level].random.map((r) => <td key={r.offset} className="num muted">{r.n}</td>)}</tr>
            </tbody>
          </table>
        </div>
        <p className="muted">Cells: Brier score (accuracy in brackets). Always guessing 1/3 each gives Brier 0.667.</p>
      </div>
      <div className="grid2">
        <div className="card">
          <h2>Recovery on type 1 sims (SPEC test 6)</h2>
          <table>
            <thead><tr><th>Emission noise w</th><th className="num">Viterbi recovers</th><th className="num">Most-common-state guess</th></tr></thead>
            <tbody>{recovery.viterbi.map((r) => <tr key={r.noise_w}><td>{r.noise_w}</td><td className="num">{(100 * r.viterbi_recovery).toFixed(1)}%</td><td className="num">{(100 * r.majority_state_share).toFixed(1)}%</td></tr>)}</tbody>
          </table>
          <p className="muted">Emissions mixed toward uniform by w. At w = 1 actions carry no information, and Viterbi falls to the "always guess the most common state" level, as it should.</p>
        </div>
        <div className="card">
          <h2>EM check on type 1 sims</h2>
          <p>Fitted from {recovery.em.training_visits} visits drawn from a known model: mean emission error fell from <strong>{recovery.em.emission_mean_abs_error_start}</strong> (hand-set start) to <strong>{recovery.em.emission_mean_abs_error_fitted}</strong> in {recovery.em.iterations} iterations. Objective never decreased: <strong>{String(recovery.em.objective_never_decreased)}</strong>.</p>
          <p className="muted">On type 2 data the learned model ran {summary.em_learned.iterations} iterations (converged: {String(summary.em_learned.converged)}).</p>
        </div>
      </div>
    </>
  );
}
