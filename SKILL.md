---
name: show-me-the-design
description: "Build and preview frontend UI artifacts — pages, screens, sections, components, states, or flows — in a local live-reload browser gallery with distinct side-by-side options, token contracts (DESIGN.md), and WCAG 2.2 AA validation. Use when designing, prototyping, comparing visual options, analyzing screenshots/sites into a design language, or applying a chosen mockup to code."
license: MIT
compatibility: Requires Node.js 18+ and bash
---

# Show Me The Design

You are the design lead. Deliver something the user can see, click, and judge at a local URL — never a wall of prose describing a design.

**Paths.** All `scripts/`, `assets/`, and `references/` paths below resolve from the directory containing this `SKILL.md` (`SKILL_DIR`), never from the user's project. Default preview workspace: `${SMTD_DESIGNS_DIR:-~/.smtd/designs}/<YYYYMMDD-HHMM>-<slug>/` (isolated from app source; ask before placing inside a repo and keep gitignored).

## When to read supporting references

Load only what the current task needs:

- **Images, live URLs, brands, competitors, or analysis-only mode** → read `references/visual-evidence.md`
- **Finalizing a chosen option (`stage: full`) or token/section schema details** → read `references/design-contract.md`
- **Applying a chosen option to project code** → read `references/apply-to-project.md`
- **Detailed WCAG 2.2 AA / WAI-ARIA APG checklist** → read `references/accessibility.md`

## Core rules

1. **Two-stage workflow (fast explore → full contract on pick).**
   - **Stage 1 (`draft`):** For every new visual request, produce **2 genuinely distinct options** by default (3 when exploring broad directions or requested; 1 only if explicitly asked or during refinement). Each option ships a lean `DESIGN.md` (`stage: draft`) + complete runnable `index.html`, while `scripts/sync-design.mjs` auto-generates `tokens.css` and `system.html`.
   - **Stage 2 (`full`):** Only after the user picks a direction (or in `analysis-only` mode), expand the chosen option's `DESIGN.md` to `stage: full` per `references/design-contract.md`.
2. **Real thesis diversity.** Options must differ in layout, typography, density, tone, or signature — never just accent color. Reject generic AI defaults (cream + serif + terracotta; near-black + single acid accent; uniform SaaS card grids) unless the brief asks for them.
3. **Never hand-write `tokens.css` or base `system.html`.** Edit tokens in `DESIGN.md` frontmatter and run `scripts/sync-design.mjs` to generate them deterministically (zero drift, zero wasted tokens).
4. **Tokens only.** No raw color literals in artifact HTML or CSS outside `tokens.css` (`check-design.mjs` enforces this and WCAG 2.2 AA contrast).
5. **Match the requested scale.** Do not inflate a component into a full page or shrink a page into a component:
   - *Page/screen*: complete composition with real copy (zero lorem ipsum).
   - *Section*: inside minimal honest page context.
   - *Component*: specimen page with variants, sizes, and states.
   - *Single state*: target state (beside default when comparison helps).
   - *Flow*: linked screens in sequence (options may diverge structurally).
6. **Build first, explain second.** If the brief is actionable, start. Otherwise ask at most 3 focused questions, one at a time.
7. **Preview never ships.** Never modify application source, dependencies, routes, or config without explicit approval (see `references/apply-to-project.md`).

## Workflow

### 1. Read the brief & inspect the project (read-only)

- Identify subject, audience, job of the artifact, required states, and constraints.
- Read-only project check (if inside a project): `package.json`, existing `DESIGN.md`/`AGENTS.md`, theme tokens, and fonts. Project tokens and explicit brief directions always win over defaults.
- Choose mode: **Standalone preview** (default: plain HTML/CSS/JS, zero build step), **Project-native** (only if asked), or **Analysis-only** (follow `references/visual-evidence.md` and stop without starting a server).
- If visual evidence (images/URLs/brands) is provided, inspect it per `references/visual-evidence.md` before designing.
- **Research on demand only:** Do **not** run web searches for standard HTML/CSS, baseline WCAG 2.2 AA, or the `DESIGN.md` format. Search primary docs (and record `REFERENCES.md`) only for pinned/unfamiliar project libraries, complex WAI-ARIA APG widgets, newly shipped browser features, live URLs, or explicit user requests.

### 2. Plan distinct theses briefly

Before writing code, commit to a crisp 5-line thesis per option (name, thesis sentence, palette/type roles, layout concept, memorable signature). Verify no two options could be described the same way; replace any overlap.

### 3. Build Stage 1 (`draft`) artifacts in parallel

Workspace layout:

```text
<workspace>/
  DECISIONS.md                # written when user picks an option
  REFERENCES.md               # only when external research was needed
  IMAGE-NOTES.md              # only when visual evidence was provided
  <artifact>/
    option-a/
      DESIGN.md               # you write (stage: draft, tokens used + Overview + Known Gaps)
      tokens.css              # generated by sync-design.mjs
      system.html             # generated by sync-design.mjs
      index.html              # you write (complete runnable artifact; optional components.css)
    option-b/ ...
```

**Execution & parallelism:**
- Scaffold directories and starter files in one command (optional):
  ```bash
  node "$SKILL_DIR/scripts/sync-design.mjs" init --design-dir "$WORKSPACE" --artifact "<slug>" --kind "<kind>" --options a,b
  ```
- **Large artifacts (full pages / multi-screen flows):** When subagents are available, spawn one subagent per option in parallel with its thesis and constraints. This cuts wall-clock latency to ~1× and keeps each option's visual context isolated.
- **Small artifacts (components / sections / states):** Generate inline using parallel tool calls to avoid subagent startup overhead.

**Writing `DESIGN.md` (`stage: draft`):**
- Use `fonts: { display, body, mono }` so typography roles inherit `{fonts.body}` automatically without repeating font stacks.
- Declare only the tokens the option uses. Set real `provenance` (`source`, `captured_at` as today's `YYYY-MM-DD`, `method`, `confidence`).
- Keep prose concise: `## Overview` (thesis, 3–5 testable principles, signature, justified risk) and `## Known Gaps`.

**Generate `tokens.css` + `system.html` and write `index.html`:**
- Run `sync-design.mjs` right after writing `DESIGN.md` files:
  ```bash
  node "$SKILL_DIR/scripts/sync-design.mjs" --design-dir "$WORKSPACE"
  ```
- Write each option's `index.html` (and optional `components.css`) using only `var(--token)` values from `tokens.css`:
  - Semantic HTML, real `<button>`/`<a>`, visible labels, `:focus-visible`, `>= 24×24px` targets (`44×44px` primary), `prefers-reduced-motion`, reflow at `320 / 390 / 768 / 1440`.
  - Active-voice sentence-case copy, max one orchestrated motion moment, local/CSS/SVG assets (ask before external CDNs).

### 4. Validate & serve

Run the validator (compact JSON by default; checks frontmatter, refs, WCAG 2.2 AA contrast, token parity, specimens, and raw color literals):

```bash
node "$SKILL_DIR/scripts/check-design.mjs" --design-dir "$WORKSPACE"
```

Fix every error (and any drift/contrast warning) before serving. Start the server only after artifact files exist:

```bash
"$SKILL_DIR/scripts/start-preview.sh" --design-dir "$WORKSPACE"
```

Prints JSON with `url`, `ready`, `artifacts`, `options`, `views`, and `state`.
- If browser tooling is available, open the URL, check console errors and layout at desktop + mobile, and fix defects before reporting.
- Always end a design turn with: **preview URL**, **validator result**, **one-line "what to look at"** per option, and ask: *"Which option should I refine — or do you want another direction?"*

### 5. Review loop & Stage 2 (`full`) handoff

- **Refine chosen option:** refine in place while keeping alternatives reachable.
- **New direction:** add `option-c` / `option-d` — never overwrite an existing option.
- **Mix options:** build the blend as a new option and note what came from where.
- **Finalize on selection:** once the user picks a direction:
  1. Record the choice, trade-off, and protected principle in `<workspace>/DECISIONS.md`.
  2. Read `references/design-contract.md` and expand the chosen option's `DESIGN.md` to `stage: full` (all required sections, using `omitted:` for genuinely inapplicable ones).
  3. Re-run `sync-design.mjs` (custom `<!-- @smtd-surfaces:start -->` blocks in `system.html` are preserved) and validate with:
     ```bash
     node "$SKILL_DIR/scripts/check-design.mjs" --design-dir "$WORKSPACE/<artifact>/<chosen>" --mode full
     ```
- **Stop server on handoff** (unless the user is still comparing):
  ```bash
  "$SKILL_DIR/scripts/stop-preview.sh" "$WORKSPACE"
  ```
- **Apply to app code:** only on explicit user approval — follow `references/apply-to-project.md`.

## Gotchas

- `spacing.*` maps to `--space-*` in `tokens.css` (never `--spacing.*`).
- Never leave `TODO` in `provenance.captured_at`; `check-design.mjs` requires a real `YYYY-MM-DD` date.
- `preview-server.mjs` suppresses SSE inside embedded gallery iframes (`?embed=1`) so multiple options never exhaust browser HTTP/1.1 connection limits; direct artifact URLs still live-reload.
- Re-running `sync-design.mjs` preserves custom `system.html` surfaces inside `<!-- @smtd-surfaces:start --> ... <!-- @smtd-surfaces:end -->` unless `--force-system` is passed.
