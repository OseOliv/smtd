# Accessibility Contract (WCAG 2.2 AA & WAI-ARIA APG)

Apply from the first line of markup. Native HTML first; add ARIA only when native semantics cannot express the behavior.

- **Landmarks & headings:** `<header>`, `<nav>`, `<main>`, `<footer>`; one `<h1>`; sequential heading levels; lists for lists; real `<button>` for actions and `<a href>` for navigation (never clickable `<div>`/`<span>`).
- **Keyboard & focus:** every interactive control reachable in logical Tab order with a clear, unobscured `:focus-visible` ring; zero keyboard traps; `Esc` closes overlays/dialogs/menus and returns focus to the trigger.
- **APG widget patterns:** follow WAI-ARIA APG keyboard behavior for disclosure, menu, tabs (`ArrowLeft`/`ArrowRight`, `Home`/`End`), dialog (focus trap + `aria-modal`), combobox, sortable table, and tooltip. Research APG online *only* when building an unfamiliar complex widget.
- **Names & states:** every control has an accessible name; visible `<label>` for every input (never placeholder-only); errors linked with `aria-describedby` / `aria-invalid` and announced via `role="alert"` or `aria-live`; icon-only buttons carry `aria-label`; never communicate state by color alone.
- **Contrast:** `>= 4.5:1` for normal text, `>= 3:1` for large text (`>= 24px` or `>= 18.67px` bold) and UI boundaries/icons. Verified automatically on frontmatter tokens by `scripts/check-design.mjs`.
- **Targets (WCAG 2.5.8):** `>= 24×24` CSS px minimum; `>= 44×44` CSS px preferred for primary touch actions (extend hit area with padding without inflating visual chrome).
- **Motion:** respect `@media (prefers-reduced-motion: reduce)`; no autoplay; no flashing.
- **Forms (WCAG 3.3.7 / 3.3.8):** avoid redundant entry; no cognitive-function-test auth; provide clear inline recovery.
- **Reflow:** usable at `320px` width and `200%` zoom without horizontal scrolling or lost functionality.
- **Media:** meaningful `alt` for informative images, `alt=""` for decorative ones.
- **Verification:** when browser tooling is available, verify console errors, keyboard-only navigation, focus order, contrast, and desktop (`1440px`) + mobile (`390px`/`320px`) rendering before reporting.
