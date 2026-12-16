# Video outline (about 8 minutes)

A plan for the 5–10 minute final video. Times are targets. Record the screen; keep a browser
window at a normal desktop size, with the live site open.

## 1. The problem (about 1 min)
- Surveys often let people choose *how* to answer: web, an AI phone interview, or a person.
- Question: can the way someone browses the study's page predict their choice before they click?
- Show the live site's home page and point out the banner: it's a fake study, for a class project.

## 2. Live demo (about 3 min)
1. Open `…/?demo=1`, click **I agree, start**.
2. Read About for a few seconds: the panel shows `VIEW_ABOUT`, still all gray (undecided).
3. Open an FAQ question (`OPEN_FAQ`), then sit still for 3 s (`PAUSE`).
4. Scroll to Participate and move slowly toward one button. Narrate the actions appearing:
   `HEAD_…` (heading for), `ZONE_…` (near), `REST_…` (resting on), and the bands and guess
   shifting toward that option.
5. Click. Show the Viterbi strip and the right/wrong note.
6. One sentence on the method: four hidden states, the forward algorithm updates after every
   action, Viterbi gives the best path in hindsight.
7. Open `/dashboard/`:
   - **Visits:** filter to type 2; point out the ✓/✗ column.
   - **Visit detail:** one hesitant visit (h = 1): hover across the chart; compare the forward
     bands with the agent's own intent strip.
   - **Replay:** press Play; the mouse trail moves through the button zones in sync with the chart.
   - **Summary:** the accuracy panels. Say the honest result: nothing predicts 5–10 s ahead;
     close to the click, "nearest button" does as well as or better than the HMM; the learned
     model is worse than the hand-set one.

## 3. How it was built with a coding agent (about 2–3 min)
- Show `SPEC.md` and the project skill briefly: the agent worked from a written spec, one step
  at a time, with tests and documentation required for every step.
- Short clip of a Claude Code session (e.g. a step being implemented and the tests running).
- **One success:** planting bugs in the tests (swapped transition matrix; wrong step in the
  backward pass) and watching the tests fail. Show `tests.html` all green on the live site.
- **One caught failure** (pick one):
  - the agent reported documentation edits that had silently not happened (`python` was a
    Windows Store stub), caught by me seeing "Not started" still in the table; or
  - the simulated agent's first version hid its choice until the last second, so every method
    looked useless; caught because the result looked wrong, and fixed in the open.
- What only I could do: design decisions, setting up Pages and the Google Sheet, testing on my
  own machine (my real visit exposed the scroll-position bug).

## 4. Limitations and lessons (about 1 min)
- Results come from a scripted agent, not real people; only a few real test visits exist.
- The learned model needs more constraints (its hidden states drift away from their meaning).
- Lesson: correctness came from checks that could fail, real data, and pushing back on the agent.

## Before uploading
- Host: YouTube (unlisted) or an MP4 on Google Drive viewable by anyone at U-M with the link.
- Check the link works in a private window.
