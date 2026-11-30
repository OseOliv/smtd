---
version: alpha
stage: full
name: option-a
artifact: page
provenance:
  source: brief
  source_url: ""
  captured_at: TODO
  method: brief
  confidence: high
fonts:
  display: system-ui, -apple-system, "Segoe UI", sans-serif
  body: system-ui, -apple-system, "Segoe UI", sans-serif
  mono: ui-monospace, SFMono-Regular, Menlo, monospace
colors:
  canvas: "#ffffff"
  canvas-soft: "#f7f7f5"
  canvas-soft-2: "#efefec"
  ink: "#161616"
  body: "#3f3f3f"
  mute: "#636360"
  hairline: "#e4e4e0"
  hairline-strong: "#a3a39d"
  primary: "#161616"
  on-primary: "#ffffff"
  link: "#1a56db"
  link-deep: "#123fa8"
  success: "#1a7f4b"
  success-soft: "#e6f5ec"
  success-deep: "#0f5c34"
  error: "#c02626"
  error-soft: "#fbe9e9"
  error-deep: "#8c1a1a"
  warning: "#9a6700"
  warning-soft: "#fff4d6"
  warning-deep: "#6b4800"
typography:
  display-xl:
    fontFamily: "{fonts.display}"
    fontSize: 48px
    fontWeight: 600
    lineHeight: 52px
    letterSpacing: -1px
  display-lg:
    fontFamily: "{fonts.display}"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 38px
    letterSpacing: -0.6px
  display-md:
    fontFamily: "{fonts.display}"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: -0.3px
  display-sm:
    fontFamily: "{fonts.display}"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.2px
  body-lg:
    fontSize: 18px
    fontWeight: 400
    lineHeight: 28px
  body-md:
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
  body-md-strong:
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
  body-sm:
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  body-sm-strong:
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  caption:
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  caption-mono:
    fontFamily: "{fonts.mono}"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  code:
    fontFamily: "{fonts.mono}"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
  button-md:
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  button-lg:
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
rounded:
  none: 0px
  xs: 4px
  sm: 6px
  md: 8px
  lg: 12px
  xl: 16px
  pill: 999px
  full: 9999px
spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 40px
  3xl: 48px
  4xl: 64px
  5xl: 96px
  6xl: 128px
  section: 160px
shadows:
  hairline: "inset 0 0 0 1px #00000014"
  sm: "0 1px 2px #0000000a, inset 0 0 0 1px #00000014"
  md: "0 2px 4px #0000000f, 0 8px 16px -8px #00000014, inset 0 0 0 1px #00000014"
  lg: "0 4px 8px #0000000f, 0 16px 32px -12px #0000001a, inset 0 0 0 1px #00000014"
  modal: "0 8px 16px #00000014, 0 32px 48px -16px #0000001f, inset 0 0 0 1px #00000014"
motion:
  fast:
    duration: 140ms
    timingFunction: ease-out
  standard:
    duration: 240ms
    timingFunction: cubic-bezier(0.2, 0.8, 0.2, 1)
components:
  nav-bar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    padding: "{spacing.sm} {spacing.lg}"
    height: 64px
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.pill}"
    padding: "{spacing.sm} {spacing.lg}"
  button-secondary:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline-strong}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.pill}"
    padding: "{spacing.sm} {spacing.lg}"
  input:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    borderColor: "{colors.hairline-strong}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm} {spacing.md}"
  card:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.body}"
    borderColor: "{colors.hairline}"
    rounded: "{rounded.lg}"
    padding: "{spacing.lg}"
    shadow: "{shadows.sm}"
---

# <Option name> — Design Language

## Overview

TODO: subject, audience, job of the artifact, single thesis, and 3–5 testable principles.

## Colors

- **Brand & Accent:** TODO — `{colors.primary}`, `{colors.on-primary}`, `{colors.link}`, allowed/forbidden uses.
- **Surface:** TODO — `{colors.canvas}`, `{colors.canvas-soft}`, `{colors.canvas-soft-2}` alternation and depth polarity.
- **Text:** TODO — `{colors.ink}`, `{colors.body}`, `{colors.mute}` and contrast pairs.
- **Semantic:** TODO — success, error, warning (`base`, `soft`, `deep`).

## Typography

- **Families:** TODO — `{fonts.display}`, `{fonts.body}`, `{fonts.mono}` roles and limits.
- **Hierarchy:** TODO — how `{typography.display-xl}` down to `{typography.caption}` and `{typography.code}` divide roles.
- **Principles:** TODO — weight ceiling, tracking, casing, max line length.
- **Font Substitutes:** TODO — proprietary faces + open-source substitute + weights + license, or "No substitutes needed."

## Layout

- **Spacing System:** TODO — base unit, steps (`{spacing.sm}`..`{spacing.section}`), forbidden in-between values.
- **Grid & Container:** TODO — max width, gutters, column patterns, collapse rules.
- **Whitespace Philosophy:** TODO — where the page breathes and where it stays dense.

## Elevation & Depth

TODO: elevation ladder (`{shadows.hairline}`..`{shadows.modal}` or surface polarity) and which level each surface uses.

## Shapes

- **Border Radius Scale:** TODO — `{rounded.sm}`..`{rounded.pill}` mapping per component class.
- **Imagery & Iconography Geometry:** TODO — aspect ratios, crop rules, icon stroke/grid, forbidden treatments.

## Components

- **Buttons:** TODO — variants, sizes, states (default/hover/focus/disabled/loading), heights.
- **Cards & Containers:** TODO — chrome, elevation, internal spacing, exclusions.
- **Inputs & Forms:** TODO — field chrome, labels, errors, focus ring.
- **Navigation:** TODO — structure, active state, mobile collapse.
- **Signature:** TODO — the defining element described precisely enough to rebuild.

## Do's and Don'ts

- **Do:** TODO (3 testable rules protecting the thesis, tokens, and accessibility).
- **Don't:** TODO (3 concrete anti-patterns off-limits for this language).

## Responsive Behavior

- **Breakpoints:** Mobile `< 600px`, Tablet `600–959px`, Desktop `960–1279px`, Wide `>= 1280px` — TODO key changes.
- **Touch Targets:** 24×24px minimum, 44×44px preferred for primary actions.
- **Collapsing & Images:** TODO — collapse order per region and image scaling/crop behavior.

## Motion

TODO: budget (max one orchestrated moment), tokens (`{motion.fast}`, `{motion.standard}`), forbidden effects, and `prefers-reduced-motion` handling.

## Iteration Guide

TODO: which tokens are frozen, which may be extended, and what must be re-verified after edits.

## Known Gaps

TODO: state what could not be verified or inferred, or write "None." with a real basis.

## Agent Prompt Guide

- **Quick ref:** Canvas `{colors.canvas}`, ink `{colors.ink}`, primary `{colors.primary}`, link `{colors.link}`; display `{typography.display-lg}`, body `{typography.body-md}`; radius `{rounded.md}`, card padding `{spacing.lg}`.
- **Signature:** TODO.
- **Never:** TODO.

> Build a <artifact> for <audience> using this design language. Read `DESIGN.md` and `tokens.css` first. Use only declared tokens, follow Do's and Don'ts, satisfy WCAG 2.2 AA, and verify at 320 / 390 / 768 / 1440.
