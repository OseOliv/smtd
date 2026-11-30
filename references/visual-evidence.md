# Visual Evidence & Analysis-Only Workflow

Read this file when the user provides images/screenshots, references a live URL/brand/competitor, or requests an analysis-only deliverable without a preview server.

## Contents
- Images (pasted attachments, screenshots, local paths)
- Live site, brand, or design system
- Existing product or competitor
- Evidence records (`IMAGE-NOTES.md`)
- Analysis-only workflow (no preview server)

## Images

- **Inspect before asking.** View every image at full resolution first. If the active model lacks vision input, state that explicitly and ask for a description or vision-capable model — never guess.
- **Extract concrete evidence, not vibes:**
  - Layout grid, regions, alignment, spacing rhythm, and density
  - Visual hierarchy and reading order
  - Sampled hex palette (always marked approximate until verified in CSS)
  - Type roles, weights, sizes, casing, and line length
  - Components, variants, and visible states
  - Imagery, icon geometry, and implied motion cues
  - Accessibility red flags: contrast, target sizes, missing labels, focus, color-only signals
- **Classify intent** (ask only if unclear):
  - *Reproduce*: build a faithful version first; add alternatives only if asked.
  - *Reference*: treat as one input and still produce 2–3 distinct options.
  - *Critique*: name concrete defects and fix them in the options.
- **Multiple images:** label them A, B, C, compare explicitly, and note what each contributes.
- **Do not invent:** state limits whenever detail is cropped, blurred, or occluded. Never fabricate unseen states, text, or measurements.

## Live site, brand, or design system

- Capture desktop and mobile viewports when tooling allows; record viewport, date, and method (`css-extraction` vs `visual-inference`).
- Extract in order: surface ladder, color roles, type ramp, spacing scale, radius logic, elevation strategy, component states, responsive collapse, motion cues.
- Prefer computed CSS values over screenshot sampling; mark screenshot-only samples as approximate.
- Flag proprietary assets (fonts, trademarks, illustrations) and pair proprietary fonts with open-source substitutes + licenses.
- **Analysis is not authorship:** label every third-party analysis an **inspired interpretation**, never an official specification. Never ship a third party's logo, brand assets, or trademarks in code or token names.

## Existing product or competitor

- Separate domain convention from the product's visual signature.
- Name operational constraints (data density, task frequency, trust/compliance).
- List states not visible in the screenshot as unknowns in `Known Gaps`, not guesses.

## Evidence records (`IMAGE-NOTES.md`)

Write a concise `IMAGE-NOTES.md` at the workspace root listing observations, confidence (`high | medium | low`), limits, and which option each observation informed.

If the user asks **only** for image critique/notes, deliver `IMAGE-NOTES.md` (and your summary) and stop — do not build artifacts or start the preview server.

## Analysis-only workflow (no preview server)

Use when the user asks to analyze a site, brand, product, or screenshot into a design language without building a page mockup:

1. Confirm scope (reference, critique, rebuild, or documentation).
2. Gather evidence per above; record `IMAGE-NOTES.md` (and `REFERENCES.md` if external URLs were fetched).
3. Write a **full** `DESIGN.md` (see `references/design-contract.md` and `assets/DESIGN.full.md`):
   - `stage: full`
   - `artifact: analysis`
   - `provenance.method: css-extraction` or `visual-inference` (never `brief`)
   - `provenance.source_url`: required
   - Label the `## Overview` explicitly as an **inspired interpretation**.
   - Record what single pages/screenshots could not reveal in `## Known Gaps`.
4. Generate `tokens.css` and `system.html` deterministically:
   ```bash
   node "$SKILL_DIR/scripts/sync-design.mjs" --design-dir "$WORKSPACE"
   node "$SKILL_DIR/scripts/check-design.mjs" --design-dir "$WORKSPACE" --mode full
   ```
5. Deliver the files without starting the preview server (unless the user explicitly asks to view `system.html` in the browser).
6. If the user asks for a production clone of a third-party brand identity, flag the trademark risk and propose an original direction preserving the functional qualities.
