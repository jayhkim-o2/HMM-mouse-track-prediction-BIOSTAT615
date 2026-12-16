// Lightweight SVG charts (no chart library).
import { useState, useRef } from "react";
import { STATES, OPTIONS } from "../../core/config.js";
import { stepAt } from "./data.js";

export const STATE_COLORS = ["var(--undecided)", "var(--s1)", "var(--s2)", "var(--s3)"];
export const STATE_LABELS = ["Undecided", "Leaning web", "Leaning AI", "Leaning person"];
export const OPTION_COLORS = { web: "var(--s1)", ai: "var(--s2)", person: "var(--s3)" };
export const OPTION_LABELS = { web: "Web survey", ai: "AI phone", person: "Person phone" };
export const METHOD_COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];

const pct = (p) => `${Math.round(p * 100)}%`;

export function StateLegend({ extra = [] }) {
  return (
    <div className="legend">
      {STATE_LABELS.map((l, s) => <span key={l}><span className="sw" style={{ background: STATE_COLORS[s] }} />{l}</span>)}
      {extra}
    </div>
  );
}

// The three-part visit chart on one shared axis:
//   1. stacked state probabilities (forward), 2. action ticks, 3. strips (Viterbi + truth).
export function VisitChart({ visit, analysis, xMode, cursorT, onCursor }) {
  const { filtered, times, path, guesses } = analysis;
  const n = visit.actions.length;
  const W = 900, L = 36, R = 12, TOP = 8, BAND = 170, TICK_Y = TOP + BAND + 10, TICK_H = 14;
  const strips = [{ label: "Viterbi", cells: path.map((s, i) => ({ i, color: STATE_COLORS[s], text: STATE_LABELS[s] })) }];
  if (visit.true_states) strips.push({ label: "True state", cells: visit.true_states.map((s, i) => ({ i, color: STATE_COLORS[s], text: STATE_LABELS[s] })) });
  const STRIP_Y0 = TICK_Y + TICK_H + 16, STRIP_H = 14, STRIP_GAP = 22;
  const intentY = STRIP_Y0 + strips.length * STRIP_GAP;
  const H = intentY + (visit.true_intent ? STRIP_GAP : 0) + 22;

  // x scale: by time (0 .. click) or by action number (step k spans [k, k+1], click at n+1).
  const tEnd = Math.max(visit.choice_t, 1);
  const xOfStep = (k) => (xMode === "time" ? L + ((k === 0 ? 0 : times[k]) / tEnd) * (W - L - R) : L + (k / (n + 1)) * (W - L - R));
  const xEndOfStep = (k) => (k + 1 < times.length ? xOfStep(k + 1) : (xMode === "time" ? W - R : L + ((n + 1) / (n + 1)) * (W - L - R)));
  const xOfT = (t) => (xMode === "time" ? L + (t / tEnd) * (W - L - R) : xOfStep(stepAt(times, t)) + 0.5 * (xEndOfStep(stepAt(times, t)) - xOfStep(stepAt(times, t))));
  const xOfClick = W - R;
  const y = (p) => TOP + BAND * (1 - p);

  const svgRef = useRef(null);
  const [hover, setHover] = useState(null);
  function onMove(e) {
    const r = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    if (x < L || x > W - R) { setHover(null); return; }
    let t;
    if (xMode === "time") t = ((x - L) / (W - L - R)) * tEnd;
    else {
      const k = Math.min(n, Math.max(0, Math.floor(((x - L) / (W - L - R)) * (n + 1))));
      t = k === 0 ? 0 : times[k];
    }
    const k = stepAt(times, t);
    setHover({ x, px: e.clientX - r.left, py: e.clientY - r.top, t, k });
    onCursor?.(t);
  }

  // Stacked bands as rectangles per step (probabilities are flat between actions).
  const rects = [];
  for (let k = 0; k < filtered.length; k++) {
    const x0 = xOfStep(k), x1 = xEndOfStep(k);
    let acc = 0;
    // Order bottom -> top: person, AI, web, undecided (undecided on top reads as "not yet").
    for (const s of [3, 2, 1, 0]) {
      const p = filtered[k][s];
      if (p > 0.002) rects.push(<rect key={`${k}-${s}`} x={x0} y={y(acc + p)} width={Math.max(0.5, x1 - x0)} height={BAND * p} fill={STATE_COLORS[s]} stroke="var(--surface-1)" strokeWidth="0.75" />);
      acc += p;
    }
  }
  const cursorX = hover ? hover.x : (cursorT != null ? xOfT(cursorT) : null);
  const hk = hover?.k ?? null;

  return (
    <div className="relative">
      <svg ref={svgRef} className="chart" viewBox={`0 0 ${W} ${H}`} onMouseMove={onMove} onMouseLeave={() => setHover(null)}
        role="img" aria-label="Hidden-state probabilities over the visit, action ticks, and Viterbi path">
        {[0, 0.5, 1].map((p) => (
          <g key={p}><line x1={L} x2={W - R} y1={y(p)} y2={y(p)} stroke="var(--grid)" /><text x={L - 6} y={y(p) + 4} textAnchor="end">{pct(p)}</text></g>
        ))}
        {rects}
        {/* action ticks */}
        {visit.actions.map((a, i) => {
          const x = xMode === "time" ? xOfT(a.t) : xOfStep(i + 1);
          return <line key={i} x1={x} x2={x} y1={TICK_Y} y2={TICK_Y + TICK_H} stroke="var(--text-secondary)" strokeWidth="1.5"><title>{`${a.symbol} at ${(a.t / 1000).toFixed(1)} s`}</title></line>;
        })}
        <text x={L - 6} y={TICK_Y + 11} textAnchor="end">acts</text>
        {/* strips */}
        {strips.map((st, j) => (
          <g key={st.label}>
            <text x={L - 6} y={STRIP_Y0 + j * STRIP_GAP + 11} textAnchor="end">{st.label === "Viterbi" ? "Vit." : "True"}</text>
            {st.cells.map((c) => <rect key={c.i} x={xOfStep(c.i + 1)} y={STRIP_Y0 + j * STRIP_GAP} width={Math.max(0.5, xEndOfStep(c.i + 1) - xOfStep(c.i + 1))} height={STRIP_H} fill={c.color}><title>{`${st.label}: ${c.text}`}</title></rect>)}
          </g>
        ))}
        {visit.true_intent && (
          <g>
            <text x={L - 6} y={intentY + 11} textAnchor="end">Agent</text>
            {visit.true_intent.map((seg, i) => {
              const next = visit.true_intent[i + 1]?.t ?? visit.choice_t;
              const x0 = xOfT(seg.t), x1 = i + 1 < visit.true_intent.length ? xOfT(next) : xOfClick;
              return <rect key={i} x={x0} y={intentY} width={Math.max(0.5, x1 - x0)} height={STRIP_H} fill={seg.target ? OPTION_COLORS[seg.target] : "var(--undecided)"}><title>{`Agent heading to: ${seg.target ?? "nothing yet (browsing)"}`}</title></rect>;
            })}
          </g>
        )}
        {/* final choice marker */}
        <line x1={xOfClick} x2={xOfClick} y1={TOP} y2={H - 18} stroke="var(--text-primary)" strokeDasharray="3 3" />
        <text x={xOfClick} y={H - 4} textAnchor="end" style={{ fill: "var(--text-primary)" }}>click: {OPTION_LABELS[visit.choice]}</text>
        <text x={L} y={H - 4}>{xMode === "time" ? "0 s" : "start"}</text>
        {cursorX != null && <line x1={cursorX} x2={cursorX} y1={TOP} y2={H - 18} stroke="var(--text-primary)" strokeWidth="1" opacity="0.6" />}
      </svg>
      {hover && hk != null && (
        <div className="tooltip" style={{ left: Math.min(hover.px + 12, 560), top: 8 }}>
          <div><strong>{(hover.t / 1000).toFixed(1)} s</strong> · after {hk} action{hk === 1 ? "" : "s"}{hk > 0 ? ` (last: ${visit.actions[hk - 1].symbol})` : ""}</div>
          {STATES.map((_, s) => <div key={s}><span className="sw" style={{ display: "inline-block", width: 8, height: 8, background: STATE_COLORS[s], marginRight: 6 }} />{STATE_LABELS[s]}: {pct(filtered[hk][s])}</div>)}
          <div style={{ marginTop: 4 }}>Guess: {OPTIONS.map((o, i) => `${pct(guesses[hk][i])} ${o}`).join(" / ")}</div>
        </div>
      )}
    </div>
  );
}

// Accuracy vs seconds before the click: one small panel per hesitation level, one line per
// method, shared y-axis range (0-100%).
export function AccuracyPanels({ summary, shown, metric }) {
  const levels = [...summary.hesitation_levels, "all"];
  return (
    <div className="panels">
      {levels.map((h) => <AccuracyPanel key={h} title={h === "all" ? "All levels pooled" : `Hesitation ${h}`} rowsByMethod={summary.results[h]} methods={summary.methods} shown={shown} offsets={summary.offsets_s} metric={metric} />)}
    </div>
  );
}

function AccuracyPanel({ title, rowsByMethod, methods, shown, offsets, metric }) {
  const W = 300, H = 190, L = 38, R = 10, T = 22, B = 26;
  const xs = [...offsets].sort((a, b) => b - a);                    // 10 s on the left, 1 s on the right
  const x = (s) => L + (xs.indexOf(s) / (xs.length - 1)) * (W - L - R);
  const yMax = metric === "accuracy" ? 1 : 1.2;
  const y = (v) => T + (H - T - B) * (1 - v / yMax);
  const [hover, setHover] = useState(null);
  const ticks = metric === "accuracy" ? [0, 0.5, 1] : [0, 0.4, 0.8, 1.2];
  return (
    <div className="relative">
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${metric} by seconds before the click`}>
        <text x={L} y={13} style={{ fill: "var(--text-primary)", fontWeight: 600 }}>{title}</text>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text x={L - 5} y={y(v) + 4} textAnchor="end">{metric === "accuracy" ? pct(v) : v.toFixed(1)}</text></g>)}
        {xs.map((s) => <text key={s} x={x(s)} y={H - 8} textAnchor="middle">{s}s</text>)}
        {methods.map((m, mi) => {
          if (!shown[m.id]) return null;
          const rows = rowsByMethod[m.id].filter((r) => r.n > 0);
          const pts = rows.map((r) => [x(r.offset), y(r[metric])]);
          return (
            <g key={m.id}>
              <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={METHOD_COLORS[mi]} strokeWidth="2" />
              {rows.map((r, i) => (
                <g key={r.offset} onMouseEnter={() => setHover({ m, r, px: pts[i][0], py: pts[i][1] })} onMouseLeave={() => setHover(null)}>
                  <circle cx={pts[i][0]} cy={pts[i][1]} r="10" fill="transparent" />
                  <circle cx={pts[i][0]} cy={pts[i][1]} r="4" fill={METHOD_COLORS[mi]} stroke="var(--surface-1)" strokeWidth="2" />
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="tooltip" style={{ left: `${(hover.px / W) * 100}%`, top: `${(hover.py / H) * 100}%`, transform: "translate(-50%, -115%)" }}>
          <strong>{hover.m.label}</strong>, {hover.r.offset} s before click<br />
          Accuracy {pct(hover.r.accuracy)} [{pct(hover.r.accuracy_ci[0])}, {pct(hover.r.accuracy_ci[1])}]<br />
          Brier {hover.r.brier.toFixed(3)} · n = {hover.r.n}
        </div>
      )}
    </div>
  );
}
