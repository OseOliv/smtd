#!/usr/bin/env node
/**
 * show-me-the-design — deterministic token & catalog generator.
 *
 * Generates tokens.css (1:1 mirror of DESIGN.md frontmatter) and system.html
 * (live token catalog) from every DESIGN.md under a workspace, eliminating
 * manual boilerplate and token drift.
 *
 * Also provides `init` to scaffold a workspace with starter DESIGN.md files.
 *
 * Usage:
 *   sync-design.mjs --design-dir <path> [--tokens-only] [--force-system] [--pretty]
 *   sync-design.mjs init --design-dir <path> --artifact <slug> [--kind page]
 *                        [--options a,b] [--stage draft|full] [--force]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARTIFACT_KINDS,
  STAGES,
  expectedVars,
  isPlainObject,
  parseFrontmatter,
  resolveScalarValue,
  walkDesignFiles
} from './lib/design-core.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(SCRIPT_DIR, '..');
const SURFACES_START = '<!-- @smtd-surfaces:start -->';
const SURFACES_END = '<!-- @smtd-surfaces:end -->';

const CATEGORY_ORDER = [
  ['fonts', 'Fonts'],
  ['colors', 'Colors'],
  ['typography', 'Typography'],
  ['rounded', 'Radius'],
  ['spacing', 'Spacing'],
  ['shadows', 'Shadows'],
  ['motion', 'Motion']
];

function fail(message, code = 2) {
  process.stderr.write(JSON.stringify({ type: 'design-sync', ok: false, error: message }) + '\n');
  process.exit(code);
}

function printHelp() {
  process.stdout.write([
    'Usage:',
    '  sync-design.mjs --design-dir <path> [--tokens-only] [--force-system] [--pretty]',
    '  sync-design.mjs init --design-dir <path> --artifact <slug> [--kind <kind>] [--options a,b] [--stage draft|full] [--force]',
    '',
    'Commands:',
    '  (default)          Generate tokens.css and system.html for every DESIGN.md under --design-dir.',
    '  init               Scaffold option directories with starter DESIGN.md files.',
    '',
    'Options:',
    '  --design-dir PATH  Design workspace directory (required).',
    '  --tokens-only      Only generate tokens.css; leave system.html untouched.',
    '  --force-system     Overwrite system.html completely without preserving custom surfaces block.',
    '  --artifact SLUG    Artifact directory name for init (e.g. login, pricing-card).',
    '  --kind KIND        Artifact kind for init: page|section|component|state|flow|analysis (default: page).',
    '  --options LIST     Comma-separated option suffixes for init (default: a,b).',
    '  --stage STAGE      Template stage for init: draft|full (default: draft).',
    '  --force            Overwrite existing DESIGN.md during init.',
    '  --pretty           Pretty-print JSON output.'
  ].join('\n') + '\n');
}

function parseArguments(argv) {
  const options = {
    command: 'sync',
    designDir: '',
    tokensOnly: false,
    forceSystem: false,
    artifact: '',
    kind: 'page',
    optionList: ['a', 'b'],
    stage: 'draft',
    force: false,
    pretty: false
  };

  let index = 0;
  if (argv[0] === 'init' || argv[0] === 'sync') {
    options.command = argv[0];
    index = 1;
  }

  for (; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--design-dir') {
      options.designDir = argv[++index] ?? '';
    } else if (arg.startsWith('--design-dir=')) {
      options.designDir = arg.slice('--design-dir='.length);
    } else if (arg === '--tokens-only') {
      options.tokensOnly = true;
    } else if (arg === '--force-system') {
      options.forceSystem = true;
    } else if (arg === '--artifact') {
      options.artifact = argv[++index] ?? '';
    } else if (arg.startsWith('--artifact=')) {
      options.artifact = arg.slice('--artifact='.length);
    } else if (arg === '--kind') {
      options.kind = argv[++index] ?? 'page';
    } else if (arg.startsWith('--kind=')) {
      options.kind = arg.slice('--kind='.length);
    } else if (arg === '--options') {
      const raw = argv[++index] ?? '';
      options.optionList = raw.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith('--options=')) {
      const raw = arg.slice('--options='.length);
      options.optionList = raw.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg === '--stage') {
      options.stage = argv[++index] ?? 'draft';
    } else if (arg.startsWith('--stage=')) {
      options.stage = arg.slice('--stage='.length);
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--pretty') {
      options.pretty = true;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else {
      fail(`Unknown argument: ${arg}`);
    }
  }

  if (!options.designDir) fail('Missing --design-dir');
  if (options.command === 'init') {
    if (!ARTIFACT_KINDS.has(options.kind)) {
      fail(`Invalid --kind "${options.kind}". Expected: ${[...ARTIFACT_KINDS].join(', ')}`);
    }
    if (!STAGES.has(options.stage)) {
      fail(`Invalid --stage "${options.stage}". Expected: draft, full`);
    }
    if (options.optionList.length === 0) {
      fail('Empty --options list.');
    }
  }
  return options;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

export function renderTokensCss(data) {
  const vars = expectedVars(data);
  const grouped = new Map(CATEGORY_ORDER.map(([key]) => [key, []]));
  for (const [varName, entry] of vars) {
    const list = grouped.get(entry.category) ?? [];
    list.push([varName, entry.cssValue]);
    grouped.set(entry.category, list);
  }

  const lines = [
    '/* Generated from DESIGN.md by scripts/sync-design.mjs — edit DESIGN.md and re-run. */',
    ':root {'
  ];

  let emittedAny = false;
  for (const [key, label] of CATEGORY_ORDER) {
    const list = grouped.get(key);
    if (!list || list.length === 0) continue;
    if (emittedAny) lines.push('');
    lines.push(`  /* ${label} */`);
    for (const [varName, cssValue] of list) {
      lines.push(`  ${varName}: ${cssValue};`);
    }
    emittedAny = true;
  }

  lines.push('}', '');
  return lines.join('\n');
}

function collectTypographyEntries(obj, prefixParts = [], out = []) {
  if (!isPlainObject(obj)) return out;
  for (const [key, value] of Object.entries(obj)) {
    if (!isPlainObject(value)) continue;
    const isRole = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'].some((p) => p in value);
    if (isRole) {
      out.push({ slug: [...prefixParts, key].join('-'), props: value });
    } else {
      collectTypographyEntries(value, [...prefixParts, key], out);
    }
  }
  return out;
}

function collectFlatEntries(obj, prefixParts = [], out = []) {
  if (!isPlainObject(obj)) return out;
  for (const [key, value] of Object.entries(obj)) {
    const next = [...prefixParts, key];
    if (typeof value === 'string') {
      out.push({ slug: next.join('-'), path: next.join('.'), value });
    } else if (isPlainObject(value)) {
      collectFlatEntries(value, next, out);
    }
  }
  return out;
}

function sampleCopyForRole(slug) {
  if (/code|mono/.test(slug)) return 'sync-design --design-dir ./workspace';
  if (/caption|label|eyebrow/.test(slug)) return 'LABEL / METADATA · 2026';
  if (/button/.test(slug)) return 'Save changes';
  if (/display|heading|title|h[1-6]/.test(slug)) return 'Clear hierarchy shows what matters first.';
  return 'Body text explains the purpose of the surface in plain language.';
}

function extractCustomSurfaces(existingHtml) {
  const start = existingHtml.indexOf(SURFACES_START);
  const end = existingHtml.indexOf(SURFACES_END);
  if (start === -1 || end === -1 || end <= start) return null;
  const inner = existingHtml.slice(start + SURFACES_START.length, end).trim();
  if (!inner || inner.includes('data-surfaces-placeholder')) return null;
  return inner;
}

function defaultSurfacesBlock() {
  return `  <section class="specimen" data-specimen="surfaces" data-surfaces-placeholder aria-labelledby="surfaces-title">
    <h2 id="surfaces-title">Application surfaces</h2>
    <p>Add real product surface specimens here when finalizing this design language.</p>
    <div class="surface-grid">
      <div class="surface-frame"><strong>App shell</strong><span class="note">Navigation chrome and content frame.</span></div>
      <div class="surface-frame"><strong>Data table</strong><span class="note">Header, rows, empty, and error states.</span></div>
      <div class="surface-frame"><strong>Form / dialog</strong><span class="note">Labels, validation, focus trap, Esc recovery.</span></div>
      <div class="surface-frame"><strong>Feedback</strong><span class="note">Toast, banner, and empty-state recovery.</span></div>
    </div>
  </section>`;
}

export function renderSystemHtml(data, { existingHtml = '', forceSystem = false } = {}) {
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Design option';
  const stage = data.stage === 'draft' ? 'draft' : (data.artifact === 'analysis' ? 'analysis' : 'full');

  const colors = collectFlatEntries(data.colors).map((e) => ({
    ...e,
    resolved: resolveScalarValue(data, e.value)
  }));
  const typeRoles = collectTypographyEntries(data.typography);
  const radii = collectFlatEntries(data.rounded).map((e) => ({
    ...e,
    resolved: resolveScalarValue(data, e.value)
  }));
  const spaces = collectFlatEntries(data.spacing).map((e) => ({
    ...e,
    resolved: resolveScalarValue(data, e.value)
  }));
  const shadows = collectFlatEntries(data.shadows).map((e) => ({
    ...e,
    resolved: resolveScalarValue(data, e.value)
  }));

  const swatchesHtml = colors.map(({ slug, resolved }) => (
    `      <div class="swatch">`
    + `<div class="swatch-chip" style="background: var(--color-${escapeHtml(slug)})"></div>`
    + `<div class="swatch-meta">`
    + `<span class="swatch-name">${escapeHtml(slug)}</span>`
    + `<span class="swatch-value">--color-${escapeHtml(slug)} · ${escapeHtml(resolved)}</span>`
    + `</div></div>`
  )).join('\n');

  const rampHtml = typeRoles.map(({ slug, props }) => {
    const styleParts = [
      `font-family: var(--type-${slug}-family, var(--font-body, system-ui, sans-serif))`
    ];
    if (props.fontSize) styleParts.push(`font-size: var(--type-${slug}-size)`);
    if (props.fontWeight) styleParts.push(`font-weight: var(--type-${slug}-weight)`);
    if (props.lineHeight) styleParts.push(`line-height: var(--type-${slug}-leading)`);
    if (props.letterSpacing) styleParts.push(`letter-spacing: var(--type-${slug}-tracking)`);
    const meta = [props.fontSize, props.fontWeight, props.lineHeight, props.letterSpacing]
      .filter(Boolean)
      .join(' / ');
    return `      <div class="ramp-row">`
      + `<span class="ramp-label">${escapeHtml(slug)}${meta ? ` · ${escapeHtml(meta)}` : ''}</span>`
      + `<span style="${escapeHtml(styleParts.join('; '))}">${escapeHtml(sampleCopyForRole(slug))}</span>`
      + `</div>`;
  }).join('\n');

  const radiusHtml = radii.map(({ slug, resolved }) => (
    `      <div class="radius-cell">`
    + `<div class="radius-box" style="border-radius: var(--radius-${escapeHtml(slug)})"></div>`
    + `<span class="ramp-label">${escapeHtml(slug)} · ${escapeHtml(resolved)}</span>`
    + `</div>`
  )).join('\n');

  const spacingHtml = spaces.map(({ slug, resolved }) => (
    `      <div class="space-row">`
    + `<span class="space-name">${escapeHtml(slug)} (${escapeHtml(resolved)})</span>`
    + `<span class="space-bar" style="width: var(--space-${escapeHtml(slug)})"></span>`
    + `</div>`
  )).join('\n');

  const elevationHtml = shadows.length > 0
    ? shadows.map(({ slug }, idx) => (
      `      <div class="elevation-card" style="box-shadow: var(--shadow-${escapeHtml(slug)})">`
      + `<strong>Level ${idx + 1}</strong><span class="note">--shadow-${escapeHtml(slug)}</span>`
      + `</div>`
    )).join('\n')
    : `      <div class="elevation-card"><strong>Surface polarity</strong><span class="note">No shadow tokens declared; depth comes from surface contrast and hairlines.</span></div>`;

  const preservedSurfaces = !forceSystem && existingHtml ? extractCustomSurfaces(existingHtml) : null;
  const includeSurfaces = preservedSurfaces !== null || stage === 'full' || stage === 'analysis';
  const surfacesSection = includeSurfaces
    ? `\n  ${SURFACES_START}\n${preservedSurfaces ?? defaultSurfacesBlock()}\n  ${SURFACES_END}\n`
    : `\n  ${SURFACES_START}\n  ${SURFACES_END}\n`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)} — Design System Catalog</title>
<link rel="stylesheet" href="tokens.css">
<style data-catalog-chrome>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body {
    background: var(--color-canvas-soft, var(--color-canvas));
    color: var(--color-ink);
    font-family: var(--type-body-md-family, var(--font-body, system-ui, sans-serif));
    font-size: var(--type-body-md-size, 16px);
    line-height: var(--type-body-md-leading, 1.5);
  }
  .page {
    width: min(100% - 2 * var(--space-lg, 24px), 1120px);
    margin: 0 auto;
    padding: var(--space-3xl, 48px) 0 var(--space-4xl, 64px);
  }
  .page-head { margin-bottom: var(--space-2xl, 40px); }
  .eyebrow {
    margin: 0 0 var(--space-xs, 8px);
    color: var(--color-mute, var(--color-body, var(--color-ink)));
    font-family: var(--type-caption-mono-family, var(--font-mono, ui-monospace, monospace));
    font-size: var(--type-caption-mono-size, 12px);
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  h1 {
    margin: 0 0 var(--space-sm, 12px);
    font-family: var(--type-display-lg-family, var(--font-display, inherit));
    font-size: var(--type-display-lg-size, 32px);
    font-weight: var(--type-display-lg-weight, 600);
    line-height: var(--type-display-lg-leading, 1.2);
    letter-spacing: var(--type-display-lg-tracking, normal);
  }
  h2 {
    margin: 0 0 var(--space-md, 16px);
    font-family: var(--type-display-sm-family, var(--font-display, inherit));
    font-size: var(--type-display-sm-size, 20px);
    font-weight: var(--type-display-sm-weight, 600);
    line-height: var(--type-display-sm-leading, 1.3);
  }
  .lede { max-width: 62ch; margin: 0; color: var(--color-body, var(--color-ink)); }
  .specimen {
    margin: 0 0 var(--space-2xl, 40px);
    padding-top: var(--space-lg, 24px);
    border-top: 1px solid var(--color-hairline, var(--color-mute, currentColor));
  }
  .specimen > p { max-width: 62ch; color: var(--color-body, var(--color-ink)); margin-top: 0; }
  .swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: var(--space-sm, 12px); }
  .swatch {
    border: 1px solid var(--color-hairline, var(--color-mute, currentColor));
    border-radius: var(--radius-md, 8px);
    overflow: hidden;
    background: var(--color-canvas);
  }
  .swatch-chip { height: 56px; border-bottom: 1px solid var(--color-hairline, var(--color-mute, currentColor)); }
  .swatch-meta { padding: var(--space-xs, 8px) var(--space-sm, 12px); }
  .swatch-name, .swatch-value, .ramp-label, .space-name {
    display: block;
    font-family: var(--type-caption-mono-family, var(--font-mono, ui-monospace, monospace));
    font-size: var(--type-caption-mono-size, 12px);
  }
  .swatch-value, .ramp-label, .space-name, .note { color: var(--color-mute, var(--color-body, var(--color-ink))); }
  .ramp-row {
    display: grid;
    gap: var(--space-xxs, 4px);
    padding: var(--space-sm, 12px) 0;
    border-bottom: 1px solid var(--color-hairline, var(--color-mute, currentColor));
  }
  .ramp-row:last-child { border-bottom: 0; }
  .radius-grid, .elevation-grid, .space-grid, .component-grid, .surface-grid { display: grid; gap: var(--space-md, 16px); }
  .radius-grid { grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); }
  .radius-cell { display: grid; gap: var(--space-xs, 8px); justify-items: start; }
  .radius-box {
    width: 100%;
    height: 60px;
    background: var(--color-canvas);
    border: 1px solid var(--color-hairline, var(--color-mute, currentColor));
  }
  .elevation-grid { grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
  .elevation-card {
    display: grid;
    gap: var(--space-xxs, 4px);
    padding: var(--space-md, 16px);
    background: var(--color-canvas);
    border-radius: var(--radius-lg, var(--radius-md, 8px));
  }
  .space-grid { grid-template-columns: 1fr; gap: var(--space-xs, 8px); }
  .space-row { display: flex; gap: var(--space-sm, 12px); align-items: center; }
  .space-name { min-width: 132px; flex: none; }
  .space-bar {
    height: 12px;
    max-width: 100%;
    background: var(--color-primary, var(--color-ink));
    border-radius: var(--radius-xs, var(--radius-sm, 4px));
  }
  .component-grid { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); }
  .panel {
    display: grid;
    gap: var(--space-sm, 12px);
    align-content: start;
    padding: var(--space-lg, 24px);
    background: var(--color-canvas);
    border: 1px solid var(--color-hairline, var(--color-mute, currentColor));
    border-radius: var(--radius-lg, var(--radius-md, 8px));
  }
  .button {
    display: inline-flex;
    gap: var(--space-xs, 8px);
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: var(--space-xs, 8px) var(--space-lg, 24px);
    border: 1px solid transparent;
    border-radius: var(--radius-pill, var(--radius-md, 8px));
    font-family: var(--type-button-lg-family, var(--type-button-md-family, inherit));
    font-size: var(--type-button-lg-size, var(--type-button-md-size, 15px));
    font-weight: var(--type-button-lg-weight, var(--type-button-md-weight, 600));
    text-decoration: none;
    cursor: pointer;
  }
  .button-primary {
    background: var(--color-primary, var(--color-ink));
    color: var(--color-on-primary, var(--color-canvas));
  }
  .button-secondary {
    background: var(--color-canvas);
    color: var(--color-ink);
    border-color: var(--color-hairline-strong, var(--color-hairline, currentColor));
  }
  .button:focus-visible, .field:focus-visible {
    outline: 2px solid var(--color-link, var(--color-primary, currentColor));
    outline-offset: 2px;
  }
  .button[disabled] { opacity: 0.55; cursor: not-allowed; }
  .field {
    width: 100%;
    min-height: 44px;
    padding: var(--space-xs, 8px) var(--space-sm, 12px);
    border: 1px solid var(--color-hairline-strong, var(--color-hairline, currentColor));
    border-radius: var(--radius-sm, var(--radius-md, 6px));
    background: var(--color-canvas);
    color: var(--color-ink);
    font: inherit;
  }
  .field-label { font-size: var(--type-body-sm-size, 14px); font-weight: 600; }
  .field-hint { font-size: var(--type-caption-size, 12px); color: var(--color-mute, var(--color-body, var(--color-ink))); }
  .field-error { font-size: var(--type-caption-size, 12px); color: var(--color-error, var(--color-ink)); }
  .surface-grid { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
  .surface-frame {
    display: grid;
    gap: var(--space-xxs, 4px);
    min-height: 100px;
    align-content: start;
    padding: var(--space-md, 16px);
    background: var(--color-canvas-soft-2, var(--color-canvas-soft, var(--color-canvas)));
    border: 1px dashed var(--color-hairline-strong, var(--color-hairline, currentColor));
    border-radius: var(--radius-md, 8px);
  }
  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; animation: none !important; }
  }
</style>
</head>
<body>
<main class="page">
  <header class="page-head">
    <p class="eyebrow">Design system catalog · ${escapeHtml(stage)}</p>
    <h1>${escapeHtml(name)}</h1>
    <p class="lede">Generated directly from <code>DESIGN.md</code> and <code>tokens.css</code>. Change a token in <code>DESIGN.md</code> and re-run <code>sync-design.mjs</code>.</p>
  </header>

  <section class="specimen" data-specimen="swatches" aria-labelledby="swatches-title">
    <h2 id="swatches-title">Color roles</h2>
    <div class="swatches">
${swatchesHtml}
    </div>
  </section>

  <section class="specimen" data-specimen="type-ramp" aria-labelledby="type-title">
    <h2 id="type-title">Type ramp</h2>
    <div class="ramp">
${rampHtml}
    </div>
  </section>

  <section class="specimen" data-specimen="radius" aria-labelledby="radius-title">
    <h2 id="radius-title">Radius scale</h2>
    <div class="radius-grid">
${radiusHtml}
    </div>
  </section>

  <section class="specimen" data-specimen="spacing" aria-labelledby="spacing-title">
    <h2 id="spacing-title">Spacing scale</h2>
    <div class="space-grid">
${spacingHtml}
    </div>
  </section>

  <section class="specimen" data-specimen="elevation" aria-labelledby="elevation-title">
    <h2 id="elevation-title">Elevation ladder</h2>
    <div class="elevation-grid">
${elevationHtml}
    </div>
  </section>

  <section class="specimen" data-specimen="components" aria-labelledby="components-title">
    <h2 id="components-title">Components and states</h2>
    <div class="component-grid">
      <div class="panel">
        <button class="button button-primary" type="button">Primary action</button>
        <button class="button button-secondary" type="button">Secondary action</button>
        <button class="button button-primary" type="button" disabled>Disabled</button>
        <span class="note">44px minimum target height.</span>
      </div>
      <div class="panel">
        <label class="field-label" for="catalog-field">Email</label>
        <input class="field" id="catalog-field" type="email" placeholder="you@example.com" aria-describedby="catalog-hint">
        <span class="field-hint" id="catalog-hint">Used only to sign you in.</span>
        <span class="field-error" role="alert">Enter a valid email address.</span>
      </div>
      <div class="panel">
        <strong>Card</strong>
        <p class="note">Uses surface, hairline, spacing, and radius tokens.</p>
        <a class="button button-secondary" href="#components-title">Card action</a>
      </div>
    </div>
  </section>${surfacesSection}</main>
</body>
</html>
`;
}

function runInit(options) {
  const designDir = path.resolve(options.designDir);
  const templateFile = path.join(SKILL_ROOT, 'assets', `DESIGN.${options.stage}.md`);
  if (!fs.existsSync(templateFile)) {
    fail(`Starter template not found: ${templateFile}`);
  }
  const template = fs.readFileSync(templateFile, 'utf8');
  const today = new Date().toISOString().slice(0, 10);
  const created = [];
  const skipped = [];

  fs.mkdirSync(designDir, { recursive: true });
  const artifactSlug = options.artifact ? options.artifact.replace(/^\/+|\/+$/g, '') : '';

  for (const suffix of options.optionList) {
    const optionName = suffix.startsWith('option-') ? suffix : `option-${suffix}`;
    const targetDir = artifactSlug
      ? path.join(designDir, artifactSlug, optionName)
      : path.join(designDir, optionName);
    fs.mkdirSync(targetDir, { recursive: true });
    const designPath = path.join(targetDir, 'DESIGN.md');
    if (fs.existsSync(designPath) && !options.force) {
      skipped.push(path.relative(designDir, designPath));
      continue;
    }
    const content = template
      .replace(/^name:\s*.*$/m, `name: ${optionName}`)
      .replace(/^artifact:\s*.*$/m, `artifact: ${options.kind}`)
      .replace(/^(\s*captured_at:\s*).*$/m, `$1${today}`);
    fs.writeFileSync(designPath, content);
    created.push(path.relative(designDir, designPath));
  }

  const report = {
    type: 'design-init',
    ok: true,
    designDir,
    stage: options.stage,
    created,
    skipped
  };
  process.stdout.write(JSON.stringify(report, null, options.pretty ? 2 : 0) + '\n');
}

function runSync(options) {
  const designDir = path.resolve(options.designDir);
  if (!fs.existsSync(designDir) || !fs.statSync(designDir).isDirectory()) {
    fail(`Not a directory: ${designDir}`);
  }

  const files = walkDesignFiles(designDir);
  if (files.length === 0) {
    fail(`No DESIGN.md found under ${designDir}`, 1);
  }

  const generated = [];
  const errors = [];

  for (const designPath of files) {
    const dir = path.dirname(designPath);
    const text = fs.readFileSync(designPath, 'utf8');
    const { data, errors: parseErrors } = parseFrontmatter(text);
    if (parseErrors.length > 0) {
      for (const err of parseErrors) {
        errors.push({ file: path.relative(designDir, designPath), ...err });
      }
      continue;
    }

    const tokensPath = path.join(dir, 'tokens.css');
    fs.writeFileSync(tokensPath, renderTokensCss(data));
    generated.push(path.relative(designDir, tokensPath));

    if (!options.tokensOnly) {
      const systemPath = path.join(dir, 'system.html');
      const existingHtml = fs.existsSync(systemPath) ? fs.readFileSync(systemPath, 'utf8') : '';
      fs.writeFileSync(systemPath, renderSystemHtml(data, { existingHtml, forceSystem: options.forceSystem }));
      generated.push(path.relative(designDir, systemPath));
    }
  }

  const report = {
    type: 'design-sync',
    ok: errors.length === 0,
    designDir,
    synced: files.length - new Set(errors.map((e) => e.file)).size,
    files: generated,
    ...(errors.length > 0 ? { errors } : {})
  };
  process.stdout.write(JSON.stringify(report, null, options.pretty ? 2 : 0) + '\n');
  process.exitCode = errors.length === 0 ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const options = parseArguments(process.argv.slice(2));
  if (options.command === 'init') {
    runInit(options);
  } else {
    runSync(options);
  }
}
