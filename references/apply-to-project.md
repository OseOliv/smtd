# Apply Chosen Option to Project Code

Read this file **only** when the user explicitly approves applying a chosen option to the application codebase (e.g. "apply", "implement", "usar a opção B", "levar para o código").

## Pre-flight

1. Confirm the chosen option is recorded in `<workspace>/DECISIONS.md`. If not, ask which option to apply. If the target route/component is ambiguous, ask one focused question.
2. Locate the design workspace path. If unknown, ask — never reconstruct a mockup from memory.
3. Re-read the chosen option's `DESIGN.md`, `tokens.css`, `DECISIONS.md`, and `REFERENCES.md` (if present).
4. Inspect the target route/component, existing theme/tokens, UI library, i18n, state/data layer, and project conventions (`package.json`, `AGENTS.md`, `DESIGN.md`).
5. Build a concrete mapping before editing:
   - Each mockup region → existing project component (reuse first) or new component (justify why).
   - Each `DESIGN.md` token → existing project token or proposed addition.
   - If the project already has a `DESIGN.md` or token file, **propose a merge and show the diff** — never overwrite the project's existing design language.

## Implementation rules

- **Translate, never paste.** Rewrite the design idiomatically in the project's framework, UI library, styling conventions, file split, import aliases, and strict typing. Never copy mockup HTML, preview CSS, or `.preview` state into app paths.
- **Wire real behavior.** Connect real state, data, routing, and i18n. Leave zero lorem ipsum, fake handlers, or hardcoded mock arrays in production code.
- **Stop on missing backend/domain logic.** If the UI requires endpoints, permissions, or business rules the project lacks, stop and ask rather than inventing them.
- **Preserve accessibility.** Keep native semantics, labels, focus order, keyboard patterns, contrast, target sizes, and `prefers-reduced-motion` (see `references/accessibility.md`).
- **Keep scope tight.** Do not refactor unrelated files or add features absent from the chosen option.

## Verification & reporting

1. Run the project's type-check, lint, and tests; fix any regressions.
2. Verify the running application against the chosen mockup at `320 / 390 / 768 / 1440`, including a keyboard-only pass and contrast/target check.
3. Confirm no preview scaffolding, temporary routes, or unused mockup assets remain in the project tree.
4. Report: files changed, tokens/components added, intentional deviations from the mockup, and verification results.
5. Do not commit or open a PR unless asked. Never commit the design workspace or `.preview/`.
