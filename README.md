# Show Me The Design

A token-efficient, progressive-disclosure design skill for building, validating, and
reviewing frontend visual artifacts in a local browser gallery.

## What it does

Show Me The Design turns a design request into runnable HTML/CSS/JS you can inspect
and compare side by side at a local URL. It covers any artifact scale — a full page,
section, component, single state, or screen flow — plus an analysis-only mode for
screenshots, live URLs, and brands.

To keep token usage and turnaround time low without sacrificing design-system rigor,
the skill uses a **two-stage workflow** and **deterministic code generation**:

1. **Stage 1 — Fast exploration (`draft`):** Produces 2 distinct directions by default
   (3 when requested), each with a compact `DESIGN.md` (`stage: draft`) and a complete
   runnable `index.html`. `scripts/sync-design.mjs` deterministically generates
   `tokens.css` (1:1 parity) and `system.html` (live catalog) in milliseconds — zero
   manual boilerplate and zero token drift.
2. **Stage 2 — Full contract (`full`):** Only after you pick a direction (or in
   analysis-only mode), the chosen option's `DESIGN.md` expands to the full design
   language contract with all required sections (supporting Google Stitch's `omitted`
   list and section aliases) and custom product surface specimens.

## Core principles

- **Real alternatives, not cosmetic variants.** Options differ in layout, typography,
  density, tone, or signature — not only accent color.
- **Deterministic generation over LLM boilerplate.** `tokens.css` and base `system.html`
  are compiled directly from `DESIGN.md` frontmatter via `scripts/sync-design.mjs`.
- **Tokens only + automated WCAG 2.2 AA checks.** No raw color literals outside
  `tokens.css`; `scripts/check-design.mjs` validates token parity, references, and
  WCAG contrast ratios automatically.
- **Progressive disclosure.** `SKILL.md` stays lean (~150 lines); specialized workflows
  (`visual-evidence.md`, `design-contract.md`, `apply-to-project.md`,
  `accessibility.md`) load on demand from `references/`.
- **Preview never ships.** Preview workspaces live isolated under
  `${SMTD_DESIGNS_DIR:-~/.smtd/designs}/`; application source is never modified without
  explicit approval.

## Workspace layout

```text
<workspace>/
  DECISIONS.md           # chosen option and the trade-off / principle it protects
  REFERENCES.md          # created only when external research was needed
  IMAGE-NOTES.md         # created only when visual evidence was provided
  <artifact>/
    option-a/
      DESIGN.md          # stage: draft during exploration, stage: full after selection
      tokens.css         # generated 1:1 from DESIGN.md by scripts/sync-design.mjs
      system.html        # generated live catalog by scripts/sync-design.mjs
      components.css     # optional component CSS, token-only
      index.html         # the runnable artifact
    option-b/ ...
```

## DESIGN.md & Token Mapping

`DESIGN.md` follows the open-source [Google Stitch `DESIGN.md` format](https://github.com/google-labs-code/design.md)
with extended product-readiness sections in `stage: full`.

`fonts:` lets typography roles inherit `{fonts.body}` automatically without repeating
font stacks across every role:

```yaml
---
version: alpha
stage: draft
name: option-a
artifact: page
provenance:
  source: brief
  source_url: ""
  captured_at: 2026-11-30
  method: brief
  confidence: high
fonts:
  display: '"Fraunces", Georgia, serif'
  body: system-ui, -apple-system, "Segoe UI", sans-serif
  mono: ui-monospace, SFMono-Regular, Menlo, monospace
colors:
  canvas: "#ffffff"
  ink: "#161616"
  body: "#3f3f3f"
  primary: "#161616"
  on-primary: "#ffffff"
typography:
  display-lg:
    fontFamily: "{fonts.display}"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 42px
  body-md:
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
rounded:
  md: 8px
spacing:
  lg: 24px
---
```

| `DESIGN.md` path | `tokens.css` variable |
|---|---|
| `fonts.body` | `--font-body` |
| `colors.ink` | `--color-ink` |
| `rounded.md` | `--radius-md` |
| `spacing.lg` | `--space-lg` |
| `shadows.sm` | `--shadow-sm` |
| `motion.fast.duration` | `--motion-fast-duration` |
| `typography.body-md.fontFamily` | `--type-body-md-family` |
| `typography.body-md.fontSize` | `--type-body-md-size` |
| `typography.body-md.fontWeight` | `--type-body-md-weight` |
| `typography.body-md.lineHeight` | `--type-body-md-leading` |
| `typography.body-md.letterSpacing` | `--type-body-md-tracking` |

## Scripts

Zero runtime dependencies (Node.js 18+ and bash):

### 1. Scaffold & Sync (`scripts/sync-design.mjs`)

Scaffold option folders with starter `DESIGN.md` files (real date pre-filled):

```bash
node scripts/sync-design.mjs init \
  --design-dir /abs/path \
  --artifact login \
  --kind page \
  --options a,b
```

Compile `tokens.css` and `system.html` from every `DESIGN.md` in a workspace
(preserves custom surface blocks wrapped in `<!-- @smtd-surfaces:start --> ... <!-- @smtd-surfaces:end -->`):

```bash
node scripts/sync-design.mjs --design-dir /abs/path
```

### 2. Validator (`scripts/check-design.mjs`)

```bash
node scripts/check-design.mjs --design-dir /abs/path [--mode auto|draft|full] [--pretty] [--strict]
```

Checks:
- YAML frontmatter syntax (nested maps, inline/block arrays, `omitted`, block scalars) and real provenance
- Resolved `{token.ref}` references across prose and frontmatter
- **WCAG 2.2 AA contrast** on core semantic pairs (`ink`/`body`/`link`/`mute` on `canvas`, `on-primary` on `primary`, semantic `deep` on `soft`) and `components.*.textColor` on `backgroundColor`
- 1:1 parity between `DESIGN.md` and `tokens.css`
- Required sections per mode (`draft`: `Overview` + `Known Gaps`; `full`: 13 sections honoring Stitch `omitted` & aliases)
- `system.html` token link, `var(--...)` usage, and required specimens
- Zero raw color literals outside `tokens.css` (comment-aware; `@design-md-allow-color` logged as warning)

Outputs compact single-line JSON by default (`--pretty` for human formatting). Exit
code is `0` on pass, `1` on validation error, `2` on CLI error.

### 3. Preview server (`scripts/preview-server.mjs`, `start-preview.sh`, `stop-preview.sh`)

```bash
scripts/start-preview.sh --design-dir /abs/path
scripts/stop-preview.sh /abs/path
```

- `GET /` — side-by-side gallery grouped by artifact, with Desktop/Tablet/Mobile toggles
- `GET /<path>` — static files with live-reload injection on standalone HTML views (suppressed in embedded gallery `?embed=1` iframes to prevent browser HTTP/1.1 SSE connection exhaustion) and friendly browser rendering for `.md` docs (`?raw=1` for plain text)
- `GET /__reload` — SSE live-reload stream with build-id handshake and scroll restoration
- `GET /__health` — JSON readiness, build id, and artifact/option/view counts
- Binds `127.0.0.1`, picks a free port, enforces `realpath` traversal protection, and auto-exits after 30 minutes idle

## Repository layout

- `SKILL.md` — concise skill entrypoint following the AgentSkills.io spec
- `references/` — on-demand guides (`design-contract.md`, `visual-evidence.md`, `apply-to-project.md`, `accessibility.md`)
- `assets/` — starter templates (`DESIGN.draft.md`, `DESIGN.full.md`)
- `scripts/lib/design-core.mjs` — shared YAML parser, token mapper, and WCAG contrast engine
- `scripts/sync-design.mjs` — deterministic `tokens.css` / `system.html` generator + workspace scaffold
- `scripts/check-design.mjs` — contract and contrast validator
- `scripts/check-design.test.mjs` — unit & integration tests for core, sync, and validator
- `scripts/preview-server.mjs` — zero-dependency preview server
- `scripts/preview-server.test.mjs` — preview server tests
- `scripts/start-preview.sh` / `scripts/stop-preview.sh` — managed server lifecycle scripts

## Running tests

```bash
node --test scripts/*.test.mjs
```

## License

MIT. See [LICENSE](LICENSE).
