# Survey-Mode Intent Predictor

A BIOSTAT 615 final project. It's a **mock study website** that watches how a visitor browses,
then uses a **hidden Markov model (HMM)** to guess, live, which of three survey modes they will
pick: **Web survey**, **AI phone interview**, or **Phone interview with a person**.

> This is a fake study made for a class project. No real survey is conducted.

- **Live site:** https://jayhkim-o2.github.io/HMM-mouse-track-prediction-BIOSTAT615/
- **Live demo with the model panel:** https://jayhkim-o2.github.io/HMM-mouse-track-prediction-BIOSTAT615/?demo=1
- **Researcher dashboard:** https://jayhkim-o2.github.io/HMM-mouse-track-prediction-BIOSTAT615/dashboard/
- **Correctness tests (run in your browser):** https://jayhkim-o2.github.io/HMM-mouse-track-prediction-BIOSTAT615/tests.html

The design is in [SPEC.md](SPEC.md); choices the spec didn't cover are in
[DECISIONS.md](DECISIONS.md); progress is in [PROGRESS.md](PROGRESS.md); how it was built with a
coding agent is in [AI_USAGE.md](AI_USAGE.md).

## What it is and who it's for

Survey researchers often let people choose how to answer a survey. This tool explores whether a
visitor's browsing behavior (scrolling, mouse movement, hovering, pausing) on the study's
landing page can predict that choice before the click. It's meant for survey researchers
curious about mode choice, and for students learning HMMs on a concrete problem: the live
panel shows the forward algorithm updating after every action, and the dashboard shows
Viterbi's hindsight path next to it.

## Statistical method

1. **Actions.** The site records raw events (mouse at 10 Hz, scroll, page layout, FAQ toggles,
   the click). A converter (`core/converter.js`) turns them into a short sequence of 16
   action types, e.g. "viewed the FAQ for 2 s", "paused 3 s", "pointer entered the 150 px zone
   around the Web button", "rested on the AI button for 0.5 s", "switched between options".
   It has a streaming form (used live) and a batch form (used offline); they give identical
   results by design.
2. **Mouse intent.** `core/intent.js` is a small HMM of its own over "which button is the
   pointer aimed at", scoring each movement by how directly it points at any part of a
   button's box and how close the pointer is. It drives the `HEAD_*` ("heading for") actions.
3. **The HMM.** Four hidden states (`UNDECIDED`, `LEAN_WEB`, `LEAN_AI`, `LEAN_PERSON`), one time
   step per action. Starting probabilities are hand-set (`core/model_handset.js`).
   - The **forward algorithm** gives the live estimate after every action. It rescales at
     every step; a log-space (log-sum-exp) version cross-checks it, so long visits don't
     underflow.
   - **Viterbi** (log space) gives the single most likely path in hindsight.
   - The displayed guess is P(choice = k) = P(LEAN_k) + P(UNDECIDED) / 3.
4. **Learned model.** `core/em.js` fits the probabilities to training visits with EM
   (Baum-Welch), pinning each visit's last step to the state matching the actual choice and
   adding a pseudocount of 1 so no probability becomes 0.
5. **Evaluation.** Every method is scored at 10, 5, 3, 2 and 1 s before the click, using only
   what had happened by then, with accuracy and Brier score and 95% bootstrap intervals.
   Compared methods: random (1/3 each), majority (training frequencies), closest button
   (softmax of −distance/τ, τ tuned on a separate tuning set), intent-only, HMM (hand-set) and
   HMM (learned).

References:
- Rabiner, L. R. (1989). A tutorial on hidden Markov models and selected applications in speech
  recognition. *Proceedings of the IEEE*, 77(2), 257–286.
- Kieslich, P. J., & Henninger, F. (2017). Mousetrap: An integrated, open-source mouse-tracking
  package. *Behavior Research Methods*, 49(5), 1652–1667.
- Freeman, J. B., & Ambady, N. (2010). MouseTracker: Software for studying real-time mental
  processing using a computer mouse-tracking method. *Behavior Research Methods*, 42(1), 226–241.
- Flash, T., & Hogan, N. (1985). The coordination of arm movements: an experimentally confirmed
  mathematical model. *Journal of Neuroscience*, 5(7), 1688–1703. (Minimum-jerk paths used by
  the simulated mouse agent.)

## How to use it

### A visit

1. Open the live site on a laptop or desktop (it needs a mouse or trackpad and a window of
   at least 1024 × 650; otherwise it shows a message and records nothing).
2. Read the notice and click **"I agree, start"**. Recording starts at that moment.
3. Browse the About, FAQ and Participate sections, then click one of the three mode
   buttons. The card order is shuffled on every visit.
4. The thank-you box says "Your recording was saved" once the visit reaches the Google
   Sheet. If saving fails, a **Download my recording** button appears instead, and the
   visit is retried automatically the next time the site is opened in that browser.

Closing the tab before choosing throws the visit away; nothing is sent.

### URL options

Add these to the end of the site address (combine them with `&`):

| Option | What it does |
|---|---|
| `?pid=P2` | Tags the visit with a participant code (`P1`–`P9`; anything else is ignored). |
| `?rp=1` | Role-play mode: after "I agree", the visitor is shown a persona and asked to choose as that person would. |
| `?demo=1` | Shows the live model panel. Demo visits are marked `mode: "demo"` and left out of all analysis. |

### Role-play visits with volunteers

Give each volunteer one link with their code, and have them use it for every visit:

```
https://jayhkim-o2.github.io/HMM-mouse-track-prediction-BIOSTAT615/?rp=1&pid=P2
```

You don't assign personas yourself. On each visit the site picks one at random from the list
in `core/config.js` (`PERSONAS`), skipping ones that browser has already shown to that `pid`.
The visit records `pid` and `persona_id` (e.g. `"retiree"`). The "already shown" list lives in
the volunteer's browser, so a second device or a private window can repeat a persona.

### Live demo (`?demo=1`)

A panel in the bottom-right corner shows, after every action: the four hidden-state
probabilities as colored bands over time, a tick for each action (hover for its name), and the
current guess (e.g. "60% Web / 30% AI / 10% Person"). After the click it adds the Viterbi path
and says whether the last guess was right.

### Researcher dashboard (`/dashboard/`)

- **Visits:** a list of simulated visits (and any real ones you open), filterable by dataset and
  mode, with the HMM's guess 3 s before the click marked ✓/✗.
- **Visit detail:** the three-part chart on one time axis: forward state probabilities (stacked),
  action ticks, and strips for the Viterbi path, the true state (type 1 sims) and the agent's own
  intent (type 2 sims). Toggle the x-axis between time and action number; hover for the
  probabilities and guess at any moment. Switch between the hand-set and learned model at the top.
- **Replay:** a miniature page with sections, button zones, the visible screen and the mouse
  trail, with play/pause and a slider synced to the chart.
- **Summary:** accuracy (or Brier) vs. seconds before the click, one panel per hesitation level,
  with method toggles; tables; recovery and EM checks.
- **Real visits:** use **Open real visits** to load a downloaded recording or the
  `visits.json` made by `python/export_visits.py`. It stays in browser memory; nothing is uploaded.

## Results (simulated visitors)

From `node sim/evaluate.mjs` (all numbers reproducible from the seeds in `core/config.js`;
full tables in [`results/`](results/)).

**Recovery (SPEC test 6), type 1 visitors sampled from the hand-set HMM** (300 visits): Viterbi
recovers 80.2% of hidden states. As the emissions are mixed toward uniform by w = 0.25, 0.5, 0.75,
1, recovery falls to 70.7%, 58.1%, 45.7% and 41.3%. That last figure is exactly the share of the
most common state, which is what a model with uninformative actions should reach.

**EM check:** fitting 1,000 visits sampled from a known model, starting at the hand-set model,
cut the mean emission error from 0.0205 to 0.0033 in 24 iterations, and the EM objective never
decreased.

**Method comparison, type 2 visitors** (a scripted mouse agent at five hesitation levels;
1,000 test visits, separate 500-visit tuning set). Accuracy (Brier score), all levels pooled:

| Method | 10 s | 5 s | 3 s | 2 s | 1 s before the click |
|---|---|---|---|---|---|
| Random | 41% (0.67) | 41% (0.67) | 41% (0.67) | 41% (0.67) | 41% (0.67) |
| Majority | 41% (0.66) | 41% (0.66) | 41% (0.66) | 41% (0.66) | 41% (0.66) |
| Closest button (τ = 50 px) | 38% (0.86) | 42% (0.91) | 87% (0.24) | 99% (0.08) | 100% (0.03) |
| Intent-only | 42% (0.92) | 44% (1.00) | 85% (0.26) | 96% (0.07) | 98% (0.02) |
| HMM (hand-set) | 40% (0.74) | 43% (0.71) | 79% (0.35) | 95% (0.15) | 98% (0.11) |
| HMM (learned) | 38% (0.94) | 36% (1.07) | 62% (0.63) | 80% (0.40) | 85% (0.30) |

(Random's accuracy is 41%, not 33%, because ties go to "web" and web is the most common choice
at 40%.)

What this says, honestly:
- **Nothing predicts the choice 5–10 s ahead** in these simulations, because the agent doesn't
  reveal its choice until it reads the chosen card in the last few seconds.
- **Close to the click, simple pointer methods are as good as or better than the HMM.** The
  hand-set HMM is close behind (95% at 2 s) and is better calibrated than intent-only at 5–10 s
  (Brier 0.71 vs 1.00), because it stays near "undecided" instead of being confidently wrong.
  More hesitation lowers every method's accuracy (at 3 s: hand-set HMM 89% at h = 0, 63% at h = 1).
- **The learned model is worse than the hand-set one.** The hidden states are only pinned at the
  last step, so EM is free to relabel them during the visit, and it learned a cyclic pattern
  that doesn't match "leaning X". It also didn't converge in 100 iterations. More constraints
  (e.g. fitting emissions only, or tying the three lean states together) are the obvious next step.
- **Type 1 sims are only used for correctness and recovery**, never for claims that one method
  beats another, because they come from the model being tested.
- **Real visits:** only a handful of the owner's own test visits exist, so there is no real-data
  comparison. `sim/evaluate.mjs` scores real visits (with the learned model fitted
  leave-one-person-out) if `data/real/visits.json` exists, and keeps those results in `data/real/`.

## How correctness was verified

The same tests run in the browser at
[`tests.html`](https://jayhkim-o2.github.io/HMM-mouse-track-prediction-BIOSTAT615/tests.html) and
in the terminal with `node tests/run_node.mjs`. The deploy workflow runs them, plus the Python
cross-check, on every push, and stops the deploy if any fail. All pass:

| Test | What it checks | Result |
|---|---|---|
| 1. Hand-worked example | 2-state model, observations x, y, x: forward values α, P(obs) = 0.10893, filtered P(A) = 0.87097, 0.19617, 0.79234, Viterbi path A, B, A with probability 0.046656 | Pass |
| 2. Brute force | 500 random 4-state, 16-symbol models, lengths 1–5: forward and Viterbi match listing every path | Pass (worst relative error 5 × 10⁻¹⁵) |
| 3. Python cross-check | `python/hmm_check.py`, written independently in NumPy (log space throughout), vs. `core/hmm.js` on 220 cases (random models with 2–6 states, sequences up to 2,000 steps) | Pass (worst difference 1.3 × 10⁻¹²) |
| 4. Sanity | Every filtered vector sums to 1 with no negatives or NaN; broken models are rejected | Pass |
| 5. Long sequences | 2,000 steps: rescaled and log-space forward agree; an unscaled forward underflows to 0 | Pass (max difference 5 × 10⁻¹¹) |
| 6. Recovery | See Results: Viterbi recovers 80% of states, falling to the uninformative baseline as emissions get noisier | Analysis |
| 7. Converter | Hand-made raw logs with exact expected actions (straight onto a button, zig-zag with SWITCH, staying still, fast scroll past About, the click is never an action, no HEAD while buttons are off screen); streaming = batch | Pass |
| Live forward | The one-action-at-a-time forward matches the batch version exactly | Pass |
| EM | Forward-backward matches brute force with the last state pinned; the EM objective never decreases; emissions move toward the truth | Pass |
| Simulators, metrics | Same seed gives the same visits; Brier and accuracy on hand-made cases; baselines on hand-made traces | Pass |

The tests were themselves tested by planting bugs on purpose (e.g. swapping the transition
matrix's rows and columns, or using the wrong step in the backward pass) and confirming the
tests fail; see [AI_USAGE.md](AI_USAGE.md).

## Run it locally from a fresh clone

You need Git, Node 20+, and (for the Python check) Python 3 with NumPy.

```bash
git clone https://github.com/jayhkim-o2/HMM-mouse-track-prediction-BIOSTAT615.git
cd HMM-mouse-track-prediction-BIOSTAT615

node tests/run_node.mjs                # all JavaScript tests
node sim/evaluate.mjs                  # rebuilds results/ and the dashboard's data (seconds)
node sim/export_cases.mjs && python python/compare.py   # Python cross-check (Windows: py)

bash scripts/build-pages.sh            # assembles _site/ exactly as deployed (builds the dashboard)
npx serve _site                        # study site at the printed address; tests at /tests.html

cd dashboard && npm install && npm run dev   # dashboard: open the address Vite prints
```

The study site and `tests.html` need a local server (not `file://`) because they use ES
modules. The built dashboard in `_site/` expects the GitHub Pages path, so use `npm run dev`
to run it locally.

### Repository layout

```
site/          the study site (plain HTML/CSS/JS): index.html, site.js, recorder.js, demo-panel.js
core/          all the math, shared by everything: hmm.js, converter.js, intent.js, em.js,
               baselines.js, metrics.js, sampler.js, rng.js, model_handset.js, config.js
sim/           Node scripts: agent.mjs (type 2 agent), evaluate.mjs, export_cases.mjs
python/        hmm_check.py + compare.py (test 3), export_visits.py (Sheet CSV -> JSON)
dashboard/     React + Vite researcher dashboard (imports ../core directly)
tests/, tests.html   the test suite (browser and Node)
apps-script/   Code.gs, the Google Sheet receiver
results/       evaluation outputs (JSON, CSV)
data/real/     real visits (gitignored; never committed)
```

## Deployment

`.github/workflows/deploy.yml` runs on each push to `main`: JavaScript tests, the Python
cross-check, then `scripts/build-pages.sh` (which builds the dashboard with Vite, base
`/HMM-mouse-track-prediction-BIOSTAT615/dashboard/`), and publishes `_site/` with the official
GitHub Pages actions. One-time setup: **Settings → Pages → Source: GitHub Actions**.

## Google Sheet setup (Apps Script)

1. Create a Google Sheet. Use an account that can publish public web apps; some university
   Google accounts only allow "Anyone within [university]", which blocks visitors.
2. Open **Extensions → Apps Script**, replace the editor contents with `apps-script/Code.gs`,
   and save. (Remove any libraries listed under *Libraries*; the script uses none.)
3. Run `doGet` once from the editor to authorize it (on the "Google hasn't verified this app"
   screen: Advanced → Go to the project → Allow).
4. **Deploy → New deployment**, click the gear next to "Select type" → **Web app**.
   Set "Execute as: Me" and "Who has access: Anyone", then **Deploy**.
5. Check it: open the web app URL (ends in `/exec`) in a private window. You should see
   `{"ok":true,...}`, not a login page.
6. Copy the URL into `APPS_SCRIPT_URL` in `core/config.js`.
7. After changing the script later: **Deploy → Manage deployments → edit → Version: New
   version → Deploy**. The URL stays the same; an un-redeployed edit is not live.

"Who has access: Anyone" only lets people *send* a visit; the script runs as the owner, so
nobody can read the Sheet through it. To analyze real data, download the Sheet as CSV and run
`python python/export_visits.py sheet.csv` (writes `data/real/visits.json`, dropping demo and
invalid visits).

## Notice placeholders

The visitor notice (SPEC Section 5.1) has three placeholders, set in `core/config.js`:

| Placeholder | Current value |
|---|---|
| `[COURSE]` | BIOSTAT 615 |
| `[OWNER]` | Jay Kim |
| `[DELETION DATE]` | December 17, 2027 (one year after the final submission) |

## Limitations

- Desktop only; no touch support.
- The type 2 agent is a hand-written model of browsing, so the method comparison says how the
  methods behave on *this* agent, not on people. Its card-reading step before the click was
  added after a first version made the choice invisible until the last second (see DECISIONS.md).
- The learned model is unconstrained between the first and last step and underperforms the
  hand-set one (see Results).
- The receiver accepts any well-formed post; fake visits can only be filtered at export time.

## Credits and license

The code is © 2026 Jay Kim, released under the [MIT License](LICENSE). Built with help from
Claude Code; see [AI_USAGE.md](AI_USAGE.md).

Third-party software (none of its code is copied into this repo; it is installed by npm/pip):
- [React](https://react.dev/) 18.3.1 and React DOM, MIT License.
- [Vite](https://vitejs.dev/) 5.4.11 and @vitejs/plugin-react 4.3.4, MIT License.
- [NumPy](https://numpy.org/), BSD 3-Clause License (Python cross-check only).

The study site's structure was inspired by a real survey-study site, but no text, images,
logos, phone numbers or code were copied from it. All data in `results/` and the dashboard is
simulated.
