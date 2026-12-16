// Type 2 simulated visitors (SPEC Section 9.2): a scripted mouse agent.
// It produces a RAW LOG (layout, scroll, mouse, faq, choice events) in exactly the format the
// site records, which then goes through the same converter as real visits.
//
// What one agent visit does:
//   1. reads About, maybe the FAQ (opening some questions), maybe Contact;
//   2. scrolls to Participate and looks across the cards;
//   3. hesitates, controlled by h in [0, 1]:
//        - pauses (sits still for 3.5-7 s): about 2h of them
//        - drifts part of the way toward an option it won't choose: with probability h
//        - moves back and forth between two options: up to 3h times
//   4. reads its chosen card (1-3 s, shorter when hesitant), moves to its button, rests on it,
//      and clicks.
// Movement is a minimum-jerk path (smooth start and stop) with a sideways bend and
// positional noise, sampled at 10 Hz like the recorder.
// The agent also records its own "true intent timeline" (which option it is heading to);
// that is for display only, never for scoring.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OPTIONS, CONFIG } from "../core/config.js";

const LAYOUT = JSON.parse(readFileSync(fileURLToPath(new URL("./layout_1440x900.json", import.meta.url)), "utf8"));
export { LAYOUT };

const SAMPLE_MS = 100;

export function simulateAgentVisit(rng, { h, id, layout = LAYOUT, baseRates = CONFIG.SIM_BASE_RATES }) {
  const log = [];
  const intentTimeline = [];   // [{ t, target }]  target: null (browsing) or an option
  const choice = OPTIONS[rng.categorical(baseRates)];
  const cardOrder = rng.shuffle(OPTIONS);
  const maxScroll = layout.doc_h - layout.h;
  const openFaqs = new Set();

  let t = 0;
  let scrollY = 0;
  let pointer = { x: rng.uniform(500, 900), y: rng.uniform(300, 600) };

  // ----- Page geometry (changes when FAQ questions open) -----
  const faqExtra = () => [...openFaqs].reduce((a, id) => a + layout.faq_open_px[id], 0);
  function currentLayout() {
    const extra = faqExtra();
    const shift = (r) => ({ ...r, y: r.y + extra });
    const s = layout.sections;
    const buttons = {}, cards = {};
    cardOrder.forEach((o, slot) => {
      buttons[o] = shift(layout.button_slots[slot]);
      cards[o] = shift(layout.card_slots[slot]);
    });
    return {
      type: "layout", t: Math.round(t), w: layout.w, h: layout.h, scrollY: Math.round(scrollY),
      sections: {
        about: s.about, faq: { ...s.faq, h: s.faq.h + extra },
        participate: shift(s.participate), contact: shift(s.contact),
      },
      buttons, cards, card_order: cardOrder.slice(),
    };
  }
  const logLayout = () => log.push(currentLayout());
  // Client-coordinate center of an option's button (with a random offset inside it).
  function buttonPoint(o, inside = 0.35) {
    const b = currentLayout().buttons[o];
    return {
      x: b.x + b.w / 2 + rng.uniform(-inside, inside) * b.w,
      y: b.y - scrollY + b.h / 2 + rng.uniform(-inside, inside) * b.h,
    };
  }
  const clamp = (p) => ({ x: Math.min(Math.max(p.x, 1), layout.client_w - 1), y: Math.min(Math.max(p.y, 1), layout.h - 1) });
  const mouse = (p) => log.push({ type: "mouse", t: Math.round(t), clientX: Math.round(p.x), clientY: Math.round(p.y) });
  const setIntent = (target) => {
    if (intentTimeline.length === 0 || intentTimeline.at(-1).target !== target) intentTimeline.push({ t: Math.round(t), target });
  };

  // ----- Basic behaviors -----
  // Smooth movement to `target` (client coords). Speed varies per move.
  function moveTo(target, { noise = 2.5 } = {}) {
    const from = pointer;
    const to = clamp(target);
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    if (dist < 1) return;
    const duration = 250 + dist / rng.uniform(0.8, 1.8);
    const bend = rng.normal(0, 0.12) * dist;                 // sideways bow of the path
    const nx = -(to.y - from.y) / dist, ny = (to.x - from.x) / dist;
    const steps = Math.max(1, Math.round(duration / SAMPLE_MS));
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const s = 10 * u ** 3 - 15 * u ** 4 + 6 * u ** 5;      // minimum-jerk profile
      const bow = bend * Math.sin(Math.PI * u);
      t += SAMPLE_MS;
      const last = i === steps;
      pointer = clamp({
        x: from.x + (to.x - from.x) * s + nx * bow + (last ? 0 : rng.normal(0, noise)),
        y: from.y + (to.y - from.y) * s + ny * bow + (last ? 0 : rng.normal(0, noise)),
      });
      mouse(pointer);
    }
  }
  // Stay still (no events at all) for `ms`.
  const wait = (ms) => { t += ms; };
  // Read for `ms`: small wandering movements now and then.
  function read(ms) {
    const end = t + ms;
    while (t < end) {
      wait(rng.uniform(300, 1200));
      if (t >= end) break;
      if (rng.random() < 0.6) moveTo({ x: pointer.x + rng.normal(0, 40), y: pointer.y + rng.normal(0, 25) }, { noise: 1.5 });
    }
  }
  // Smooth scroll to `target` scrollY, logging at 10 Hz plus the final position.
  function scrollTo(target) {
    const to = Math.min(Math.max(0, target), maxScroll);
    const from = scrollY;
    const steps = Math.max(1, Math.round(rng.uniform(400, 1000) / SAMPLE_MS));
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      scrollY = from + (to - from) * (1 - (1 - u) ** 3);     // ease-out
      t += SAMPLE_MS;
      log.push({ type: "scroll", t: Math.round(t), scrollY: Math.round(scrollY) });
    }
  }
  function toggleFaq(id, open) {
    const idx = Number(id.slice(4)) - 1;
    const rowY = layout.faq_first_y + idx * layout.faq_row_h
      + [...openFaqs].filter((f) => Number(f.slice(4)) - 1 < idx).reduce((a, f) => a + layout.faq_open_px[f], 0);
    moveTo({ x: rng.uniform(420, 800), y: rowY - scrollY });
    t += rng.uniform(80, 250);
    mouse(pointer);                                           // the click sample
    if (open) openFaqs.add(id); else openFaqs.delete(id);
    log.push({ type: "faq", t: Math.round(t), faq_id: id, open });
    logLayout();
  }

  // ----- The visit -----
  logLayout();
  log.push({ type: "scroll", t: 0, scrollY: 0 });
  setIntent(null);
  t += rng.uniform(150, 400);
  mouse(pointer);

  // 1. Browse.
  read(rng.uniform(2500, 6000));                              // About
  if (rng.random() < 0.8) {                                   // FAQ
    scrollTo(layout.sections.faq.y - rng.uniform(40, 120));
    read(rng.uniform(1500, 4000));
    const nOpen = rng.int(0, 4);
    const ids = rng.shuffle(Object.keys(layout.faq_open_px)).slice(0, nOpen);
    for (const id of ids) {
      const rowClientY = layout.faq_first_y + (Number(id.slice(4)) - 1) * layout.faq_row_h + faqExtra() - scrollY;
      if (rowClientY < 120 || rowClientY > layout.h - 80) scrollTo(scrollY + rowClientY - 400);
      toggleFaq(id, true);
      read(rng.uniform(1200, 4000));
      if (rng.random() < 0.5) toggleFaq(id, false);
    }
  }
  if (rng.random() < 0.2) {                                   // a look at Contact first
    scrollTo(maxScroll);
    read(rng.uniform(1500, 3000));
  }

  // 2. Participate: buttons end up around 60-75% down the screen.
  const btnY = currentLayout().buttons.web.y;
  scrollTo(btnY - layout.h * rng.uniform(0.6, 0.75));
  read(rng.uniform(800, 2000));
  // Look across the cards (above the buttons, not aimed at any one).
  for (const o of rng.shuffle(OPTIONS).slice(0, rng.int(1, 3))) {
    const c = currentLayout().cards[o];
    moveTo({ x: c.x + rng.uniform(0.2, 0.8) * c.w, y: c.y - scrollY + rng.uniform(0.15, 0.5) * c.h });
    wait(rng.uniform(300, 1200));
  }

  // 3. Hesitation.
  const others = OPTIONS.filter((o) => o !== choice);
  const nPauses = Math.floor(2 * h + rng.random());
  const drift = rng.random() < h;
  const nBackForth = Math.floor(3 * h * rng.random() + (h > 0 ? rng.random() * h : 0));
  const events = rng.shuffle([
    ...Array(nPauses).fill("pause"), ...(drift ? ["drift"] : []), ...Array(nBackForth).fill("backforth"),
  ]);
  for (const ev of events) {
    if (ev === "pause") {
      wait(rng.uniform(3500, 7000));
    } else if (ev === "drift") {
      const o = others[rng.int(0, 1)];
      setIntent(o);
      const target = buttonPoint(o, 0.2);
      const f = 0.4 + 0.5 * h * rng.random();               // how far toward it
      moveTo({ x: pointer.x + (target.x - pointer.x) * f, y: pointer.y + (target.y - pointer.y) * f });
      wait(rng.uniform(300, 1500));
    } else {
      const o = others[rng.int(0, 1)];
      setIntent(o);
      moveTo(buttonPoint(o, 0.3));
      wait(rng.uniform(200, 900));
      setIntent(choice);
      moveTo(buttonPoint(choice, 0.3));
      wait(rng.uniform(200, 700));
    }
  }

  // 4. Commit: read the chosen card's description, then go to its button, rest on it, click.
  // (People usually read the option they are about to pick; more hesitant visitors read it
  // for less time before clicking.)
  setIntent(choice);
  const cc = currentLayout().cards[choice];
  moveTo({ x: cc.x + rng.uniform(0.2, 0.8) * cc.w, y: cc.y - scrollY + rng.uniform(0.3, 0.6) * cc.h });
  read(rng.uniform(1000, 3000) * (1 - 0.5 * h));
  moveTo(buttonPoint(choice, 0.3));
  const restEnd = t + rng.uniform(500, 1600);
  while (t < restEnd - 150) {                                 // tiny tremor while resting
    t += rng.uniform(150, 400);
    if (rng.random() < 0.4) { pointer = { x: pointer.x + rng.normal(0, 1), y: pointer.y + rng.normal(0, 1) }; mouse(pointer); }
  }
  t = Math.max(t, restEnd);
  mouse(pointer);                                             // sample at the click
  log.push({ type: "choice", t: Math.round(t), option: choice });

  return {
    visit_id: id,
    dataset: "type2",
    mode: "sim",
    pid: null,
    persona_id: null,
    hesitation: h,
    card_order: cardOrder,
    choice,
    raw_log: log,
    true_intent: intentTimeline,
  };
}
