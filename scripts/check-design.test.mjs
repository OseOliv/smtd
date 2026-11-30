import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  contrastRatio,
  expectedVars,
  parseFrontmatter
} from './lib/design-core.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SYNC = path.join(SCRIPT_DIR, 'sync-design.mjs');
const CHECK = path.join(SCRIPT_DIR, 'check-design.mjs');

function runNode(script, args) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { code: 0, json: JSON.parse(stdout), raw: stdout };
  } catch (error) {
    const stdout = String(error.stdout ?? '');
    const stderr = String(error.stderr ?? '');
    let json = null;
    try {
      json = JSON.parse(stdout || stderr);
    } catch {
      json = null;
    }
    return { code: error.status ?? 1, json, raw: stdout || stderr };
  }
}

function makeTempDir(prefix = 'smtd-check-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function validDraftDesign(overrides = '') {
  return `---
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
  canvas-soft: "#f7f7f5"
  ink: "#161616"
  body: "#3f3f3f"
  mute: "#595959"
  hairline: "#e4e4e0"
  primary: "#161616"
  on-primary: "#ffffff"
  link: "#1a56db"
typography:
  display-lg:
    fontFamily: "{fonts.display}"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 42px
    letterSpacing: -0.6px
  body-md:
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
rounded:
  sm: 6px
  md: 8px
spacing:
  xs: 8px
  md: 16px
  lg: 24px
shadows:
  sm: "0 1px 2px #0000000a"
${overrides}---

# Option A

## Overview

Thesis using {colors.ink} on {colors.canvas} with {typography.body-md}.

## Known Gaps

Deferred full surface catalog until selection.
`;
}

test('parseFrontmatter supports nested maps, flow arrays, block arrays, and block scalars', () => {
  const input = `---
version: alpha
name: test-option
omitted: [Motion, "Iteration Guide"]
tags:
  - clean
  - crisp # inline comment
summary: >
  Line one
  line two
colors:
  light:
    canvas: "#ffffff" # surface
---
body
`;
  const { data, errors } = parseFrontmatter(input);
  assert.equal(errors.length, 0);
  assert.deepEqual(data.omitted, ['Motion', 'Iteration Guide']);
  assert.deepEqual(data.tags, ['clean', 'crisp']);
  assert.equal(data.summary, 'Line one line two');
  assert.equal(data.colors.light.canvas, '#ffffff');
});

test('expectedVars handles fonts inheritance, nested color groups, and motion tokens', () => {
  const { data } = parseFrontmatter(`---
fonts:
  body: system-ui, sans-serif
  display: Georgia, serif
colors:
  canvas: "#fff"
  light:
    accent: "#1a56db"
typography:
  display-lg:
    fontFamily: "{fonts.display}"
    fontSize: 32px
  body-md:
    fontSize: 16px
motion:
  fast:
    duration: 140ms
    timingFunction: ease-out
---
`);
  const vars = expectedVars(data);
  assert.equal(vars.get('--font-body')?.cssValue, 'system-ui, sans-serif');
  assert.equal(vars.get('--color-light-accent')?.cssValue, '#1a56db');
  assert.equal(vars.get('--type-display-lg-family')?.cssValue, 'var(--font-display)');
  assert.equal(vars.get('--type-display-lg-family')?.value, 'Georgia, serif');
  assert.equal(vars.get('--type-body-md-family')?.cssValue, 'var(--font-body)');
  assert.equal(vars.get('--motion-fast-duration')?.cssValue, '140ms');
  assert.equal(vars.get('--motion-fast-easing')?.cssValue, 'ease-out');
});

test('contrastRatio computes accurate WCAG 2.2 luminance ratios', () => {
  assert.equal(Number(contrastRatio('#000000', '#ffffff').toFixed(2)), 21);
  assert.equal(Number(contrastRatio('#ffffff', '#ffffff').toFixed(2)), 1);
  assert.ok(contrastRatio('#3f3f3f', '#ffffff') > 10);
  assert.ok(contrastRatio('#aaaaaa', '#ffffff') < 3);
  // Alpha compositing over solid background
  const blended = contrastRatio('rgba(0, 0, 0, 0.5)', '#ffffff');
  assert.ok(blended > 3.5 && blended < 4.5);
});

test('sync-design init + sync + check-design pass end-to-end in draft mode with zero drift', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const initRes = runNode(SYNC, ['init', '--design-dir', dir, '--artifact', 'login', '--kind', 'page', '--options', 'a,b']);
  assert.equal(initRes.code, 0);
  assert.equal(initRes.json.created.length, 2);

  // Replace TODOs with real content and create artifact HTML for both options.
  for (const opt of ['option-a', 'option-b']) {
    const optDir = path.join(dir, 'login', opt);
    const mdPath = path.join(optDir, 'DESIGN.md');
    const md = fs.readFileSync(mdPath, 'utf8').replaceAll('TODO', 'Defined for test');
    fs.writeFileSync(mdPath, md);
    fs.writeFileSync(
      path.join(optDir, 'index.html'),
      '<!doctype html><html><head><link rel="stylesheet" href="tokens.css"></head><body style="background: var(--color-canvas); color: var(--color-ink);"><h1>Login</h1></body></html>'
    );
  }

  const syncRes = runNode(SYNC, ['--design-dir', dir]);
  assert.equal(syncRes.code, 0);
  assert.equal(syncRes.json.synced, 2);

  // Verify spacing bars use valid --space-* (never broken --spacing.*).
  const sysHtml = fs.readFileSync(path.join(dir, 'login/option-a/system.html'), 'utf8');
  assert.match(sysHtml, /var\(--space-md\)/);
  assert.doesNotMatch(sysHtml, /--spacing\./);

  const checkRes = runNode(CHECK, ['--design-dir', dir]);
  assert.equal(checkRes.code, 0, JSON.stringify(checkRes.json));
  assert.equal(checkRes.json.ok, true);
  assert.equal(checkRes.json.mode, 'draft');
  assert.equal(checkRes.json.summary.errors, 0);
  assert.equal(checkRes.json.summary.warnings, 0);
  // Default output is compact single-line JSON.
  assert.equal(checkRes.raw.trim().includes('\n'), false);
});

test('sync-design preserves custom surfaces block across re-syncs', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const optDir = path.join(dir, 'option-a');
  fs.mkdirSync(optDir, { recursive: true });
  fs.writeFileSync(path.join(optDir, 'DESIGN.md'), validDraftDesign());

  assert.equal(runNode(SYNC, ['--design-dir', dir]).code, 0);
  const sysPath = path.join(optDir, 'system.html');
  const updated = fs.readFileSync(sysPath, 'utf8').replace(
    /<!-- @smtd-surfaces:start -->[\s\S]*?<!-- @smtd-surfaces:end -->/,
    '<!-- @smtd-surfaces:start -->\n  <section class="specimen" data-specimen="surfaces"><h2>Custom Table Surface</h2></section>\n  <!-- @smtd-surfaces:end -->'
  );
  fs.writeFileSync(sysPath, updated);

  assert.equal(runNode(SYNC, ['--design-dir', dir]).code, 0);
  assert.match(fs.readFileSync(sysPath, 'utf8'), /Custom Table Surface/);

  // --force-system clears custom surfaces.
  assert.equal(runNode(SYNC, ['--design-dir', dir, '--force-system']).code, 0);
  assert.doesNotMatch(fs.readFileSync(sysPath, 'utf8'), /Custom Table Surface/);
});

test('check-design catches WCAG contrast failures, raw colors, and ignores hex inside CSS comments', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const optDir = path.join(dir, 'option-a');
  fs.mkdirSync(optDir, { recursive: true });

  // Low-contrast body text (#cccccc on #ffffff -> ~1.61:1)
  const lowContrast = validDraftDesign().replace('body: "#3f3f3f"', 'body: "#cccccc"');
  fs.writeFileSync(path.join(optDir, 'DESIGN.md'), lowContrast);
  assert.equal(runNode(SYNC, ['--design-dir', dir]).code, 0);

  // CSS with hex inside a comment (must NOT fail), an allowed raw color (warning),
  // and an unallowed raw color (error), plus data-style attribute (must NOT fail).
  fs.writeFileSync(
    path.join(optDir, 'components.css'),
    [
      '/* Reference note: #ff00ff is not a declaration */',
      '.ok { color: var(--color-ink); }',
      '.allowed { border-color: #112233; /* @design-md-allow-color: hairline debug */ }',
      '.bad { background: #ff0000; }'
    ].join('\n')
  );
  fs.writeFileSync(
    path.join(optDir, 'index.html'),
    '<!doctype html><html><body data-style="color: #123456"><h1>Hello</h1></body></html>'
  );

  const checkRes = runNode(CHECK, ['--design-dir', dir]);
  assert.equal(checkRes.code, 1);

  const errorRules = checkRes.json.errors.map((e) => e.rule);
  const warningRules = checkRes.json.warnings.map((w) => w.rule);

  assert.ok(errorRules.includes('contrast-fail'), `Expected contrast-fail, got ${JSON.stringify(errorRules)}`);
  assert.equal(
    checkRes.json.errors.filter((e) => e.rule === 'raw-color-literal').length,
    1,
    `Expected exactly 1 raw-color-literal error (ignoring comment and data-style), got ${JSON.stringify(checkRes.json.errors)}`
  );
  assert.ok(
    warningRules.includes('color-literal-allowed'),
    `Expected @design-md-allow-color to emit warning, got ${JSON.stringify(warningRules)}`
  );
});

test('check-design full mode respects Google Stitch omitted sections and aliases', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const optDir = path.join(dir, 'option-a');
  fs.mkdirSync(optDir, { recursive: true });

  const fullDoc = `---
version: alpha
stage: full
name: option-a
artifact: component
provenance:
  source: brief
  source_url: ""
  captured_at: 2026-11-30
  method: brief
  confidence: high
omitted:
  - Motion
  - Iteration Guide
  - Agent Prompt Guide
fonts:
  body: system-ui, sans-serif
colors:
  canvas: "#ffffff"
  ink: "#161616"
  body: "#3f3f3f"
  primary: "#161616"
  on-primary: "#ffffff"
typography:
  body-md:
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
rounded:
  md: 8px
spacing:
  md: 16px
shadows:
  sm: "0 1px 2px #00000014"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
---

## Brand & Style
Minimal thesis using {colors.ink}.

## Colors
Palette notes.

## Typography
Type notes.

## Layout & Spacing
Spacing notes.

## Elevation
Depth notes.

## Shapes
Radius notes.

## Components
Button notes.

## Do's and Don'ts
Rules.

## Responsive Behavior
Reflow notes.

## Known Gaps
None.
`;
  fs.writeFileSync(path.join(optDir, 'DESIGN.md'), fullDoc);
  fs.writeFileSync(path.join(optDir, 'index.html'), '<!doctype html><html><body><button>Go</button></body></html>');
  assert.equal(runNode(SYNC, ['--design-dir', dir]).code, 0);

  const checkRes = runNode(CHECK, ['--design-dir', dir, '--mode', 'full']);
  assert.equal(checkRes.code, 0, JSON.stringify(checkRes.json));
  assert.equal(checkRes.json.summary.errors, 0);
});

test('assets/DESIGN.full.md template passes sync + full check with zero errors or warnings', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const initRes = runNode(SYNC, ['init', '--design-dir', dir, '--artifact', 'home', '--stage', 'full', '--options', 'a']);
  assert.equal(initRes.code, 0);

  const optDir = path.join(dir, 'home', 'option-a');
  const mdPath = path.join(optDir, 'DESIGN.md');
  fs.writeFileSync(mdPath, fs.readFileSync(mdPath, 'utf8').replaceAll('TODO', 'Specified for test'));
  fs.writeFileSync(
    path.join(optDir, 'index.html'),
    '<!doctype html><html><head><link rel="stylesheet" href="tokens.css"></head><body><h1>Home</h1></body></html>'
  );

  assert.equal(runNode(SYNC, ['--design-dir', dir]).code, 0);
  const checkRes = runNode(CHECK, ['--design-dir', dir, '--mode', 'full']);
  assert.equal(checkRes.code, 0, JSON.stringify(checkRes.json));
  assert.equal(checkRes.json.summary.errors, 0);
  assert.equal(checkRes.json.summary.warnings, 0, JSON.stringify(checkRes.json.warnings));
});
