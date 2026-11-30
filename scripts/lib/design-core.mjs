/**
 * show-me-the-design — shared zero-dependency core for parsing DESIGN.md,
 * resolving tokens, mapping CSS variables, and checking WCAG 2.2 contrast.
 */

import fs from 'node:fs';
import path from 'node:path';

export const ARTIFACT_KINDS = new Set(['page', 'section', 'component', 'state', 'flow', 'analysis']);
export const METHODS = new Set(['brief', 'visual-inference', 'css-extraction']);
export const CONFIDENCE = new Set(['high', 'medium', 'low']);
export const STAGES = new Set(['draft', 'full']);

export const TYPE_PROP_SUFFIX = {
  fontFamily: 'family',
  fontSize: 'size',
  fontWeight: 'weight',
  lineHeight: 'leading',
  letterSpacing: 'tracking'
};

export const MOTION_PROP_SUFFIX = {
  duration: 'duration',
  delay: 'delay',
  timingFunction: 'easing'
};

export const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.preview',
  'dist',
  'build',
  'templates',
  'assets',
  'references',
  'scripts'
]);

export const FULL_REQUIRED_SECTIONS = [
  'Overview',
  'Colors',
  'Typography',
  'Layout',
  'Elevation & Depth',
  'Shapes',
  'Components',
  "Do's and Don'ts",
  'Responsive Behavior',
  'Motion',
  'Iteration Guide',
  'Known Gaps',
  'Agent Prompt Guide'
];

export const DRAFT_REQUIRED_SECTIONS = [
  'Overview',
  'Known Gaps'
];

// Canonical aliases (including Google Stitch DESIGN.md spec headings).
export const SECTION_ALIASES = new Map([
  ['brand & style', 'overview'],
  ['brand and style', 'overview'],
  ['layout & spacing', 'layout'],
  ['layout and spacing', 'layout'],
  ['elevation', 'elevation & depth'],
  ['elevation and depth', 'elevation & depth'],
  ['motion & micro-interaction', 'motion'],
  ['motion & micro-interactions', 'motion'],
  ['motion and micro-interaction', 'motion'],
  ['motion and micro-interactions', 'motion'],
  ['dos and donts', 'dos and donts'],
  ['do and dont', 'dos and donts']
]);

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function normalizeHeading(value) {
  const cleaned = String(value)
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, '')
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/^\s*\d+[.)]\s*/, '')
    .replace(/[.:]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return SECTION_ALIASES.get(cleaned) ?? cleaned;
}

export function expandHex(hex) {
  if (hex.length === 3 || hex.length === 4) {
    return hex.split('').map((character) => character + character).join('');
  }
  return hex;
}

export function normalizeValue(raw) {
  let value = String(raw).trim().replace(/\s+/g, ' ');
  value = value.replace(/#([0-9a-fA-F]{3,8})\b/g, (_, hex) => `#${expandHex(hex).toLowerCase()}`);
  value = value.replace(/\s*,\s*/g, ', ');
  return value;
}

export function lineAt(text, index) {
  let line = 1;
  for (let cursor = 0; cursor < index && cursor < text.length; cursor += 1) {
    if (text[cursor] === '\n') line += 1;
  }
  return line;
}

export function maskFences(text) {
  return text.replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, ' '));
}

export function stripInlineComment(value) {
  if (value.startsWith('"') || value.startsWith("'")) {
    const quote = value[0];
    let escaped = false;
    for (let index = 1; index < value.length; index += 1) {
      const ch = value[index];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && quote === '"') {
        escaped = true;
        continue;
      }
      if (ch === quote) {
        const rest = value.slice(index + 1).trim();
        if (rest === '' || rest.startsWith('#')) {
          return value.slice(0, index + 1);
        }
        break;
      }
    }
    return value;
  }
  const marker = value.indexOf(' #');
  return marker === -1 ? value : value.slice(0, marker).trim();
}

export function stripQuotes(value) {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      const inner = value.slice(1, -1);
      return first === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner;
    }
  }
  return value;
}

function parseFlowArray(raw) {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  const items = [];
  let current = '';
  let quote = '';
  for (let index = 0; index < inner.length; index += 1) {
    const ch = inner[index];
    if (quote) {
      if (ch === quote && inner[index - 1] !== '\\') {
        quote = '';
      }
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      const item = stripQuotes(current.trim());
      if (item !== '') items.push(item);
      current = '';
    } else {
      current += ch;
    }
  }
  const last = stripQuotes(current.trim());
  if (last !== '') items.push(last);
  return items;
}

/**
 * Zero-dependency YAML frontmatter parser tailored to DESIGN.md.
 * Supports nested maps, inline flow arrays ([a, b]), block arrays (- item),
 * quoted/unquoted scalars, inline comments, and block scalars (|, >).
 */
export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  const errors = [];
  if (lines[0]?.trim() !== '---') {
    errors.push({
      rule: 'frontmatter-missing',
      line: 1,
      message: 'DESIGN.md must start with a --- frontmatter block.'
    });
    return { data: {}, end: -1, errors };
  }
  let end = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '---') {
      end = index;
      break;
    }
  }
  if (end === -1) {
    errors.push({
      rule: 'frontmatter-unclosed',
      line: 1,
      message: 'Frontmatter block is never closed with ---.'
    });
    return { data: {}, end: -1, errors };
  }

  const root = {};
  // Stack entries: { indent, parent, key, node }
  const stack = [{ indent: -1, parent: null, key: null, node: root }];

  for (let index = 1; index < end; index += 1) {
    const raw = lines[index];
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (raw.includes('\t')) {
      errors.push({ rule: 'frontmatter-tabs', line, message: 'Use spaces, not tabs, for indentation.' });
      continue;
    }
    const indent = raw.match(/^\s*/)[0].length;
    if (indent % 2 !== 0) {
      errors.push({
        rule: 'frontmatter-indent',
        line,
        message: `Indentation must be a multiple of 2 spaces (found ${indent}).`
      });
      continue;
    }

    // Block list item: "- value"
    if (trimmed.startsWith('- ') || trimmed === '-') {
      while (stack.length > 1 && stack[stack.length - 1].indent > indent) {
        stack.pop();
      }
      const top = stack[stack.length - 1];
      let target = top.node;
      if (!Array.isArray(target)) {
        if (top.parent && top.key !== null && isPlainObject(target) && Object.keys(target).length === 0) {
          target = [];
          top.parent[top.key] = target;
          top.node = target;
        } else {
          errors.push({
            rule: 'frontmatter-syntax',
            line,
            message: `Unexpected list item outside array: ${trimmed}`
          });
          continue;
        }
      }
      const itemRaw = stripInlineComment(trimmed.slice(1).trim());
      target.push(stripQuotes(itemRaw));
      continue;
    }

    const match = trimmed.match(/^([A-Za-z0-9_.-]+):(?:\s*(.*))?$/);
    if (!match) {
      errors.push({ rule: 'frontmatter-syntax', line, message: `Cannot parse line: ${trimmed}` });
      continue;
    }
    const key = match[1];
    const value = (match[2] ?? '').trim();

    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].node;
    if (!isPlainObject(parent)) {
      errors.push({ rule: 'frontmatter-syntax', line, message: `Cannot attach key "${key}" to non-object parent.` });
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(parent, key)) {
      errors.push({ rule: 'frontmatter-duplicate', line, message: `Duplicate key: ${key}` });
      continue;
    }

    // Multiline block scalar: | or > (with optional chomping indicator)
    if (/^[|>][+-]?$/.test(value)) {
      const folded = value.startsWith('>');
      const blockLines = [];
      let blockIndent = -1;
      while (index + 1 < end) {
        const nextRaw = lines[index + 1];
        const nextTrimmed = nextRaw.trim();
        if (nextTrimmed === '') {
          blockLines.push('');
          index += 1;
          continue;
        }
        const nextIndent = nextRaw.match(/^\s*/)[0].length;
        if (nextIndent <= indent) break;
        if (blockIndent === -1) blockIndent = nextIndent;
        blockLines.push(nextRaw.slice(Math.min(blockIndent, nextIndent)));
        index += 1;
      }
      while (blockLines.length > 0 && blockLines[blockLines.length - 1] === '') blockLines.pop();
      parent[key] = folded ? blockLines.join(' ').trim() : blockLines.join('\n').trim();
      continue;
    }

    if (value === '') {
      const node = {};
      parent[key] = node;
      stack.push({ indent, parent, key, node });
    } else {
      const cleaned = stripInlineComment(value);
      if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
        parent[key] = parseFlowArray(cleaned);
      } else {
        parent[key] = stripQuotes(cleaned);
      }
    }
  }

  return { data: root, end, errors };
}

export function bodyOffsetAfter(text, endLine) {
  if (endLine < 0) return 0;
  const lines = text.split(/\r?\n/);
  let offset = 0;
  for (let index = 0; index <= endLine; index += 1) {
    offset += (lines[index] ?? '').length;
    if (index < endLine) {
      offset += text.startsWith('\r\n', offset) ? 2 : 1;
    }
  }
  if (text.startsWith('\r\n', offset)) offset += 2;
  else if (text[offset] === '\n') offset += 1;
  return offset;
}

export function getToken(data, dottedPath) {
  const segments = dottedPath.split('.');
  let node = data;
  for (const segment of segments) {
    if (node === null || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, segment)) {
      return { found: false };
    }
    node = node[segment];
  }
  return { found: true, value: node };
}

export function refsIn(text) {
  const pattern = /\{([a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+)\}/g;
  return [...String(text).matchAll(pattern)].map((match) => ({
    tokenPath: match[1],
    index: match.index
  }));
}

export function collectStringValues(value, prefix, out) {
  if (typeof value === 'string') {
    out.push({ path: prefix, value });
  } else if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      collectStringValues(child, `${prefix}.${key}`, out);
    }
  }
}

/**
 * Resolves any `{path.to.token}` references inside a scalar string up to depth 5.
 */
export function resolveScalarValue(data, raw, depth = 0) {
  if (typeof raw !== 'string' || depth > 5) return String(raw ?? '');
  return raw.replace(/\{([a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+)\}/g, (full, tokenPath) => {
    const resolved = getToken(data, tokenPath);
    if (!resolved.found || typeof resolved.value !== 'string') return full;
    return resolveScalarValue(data, resolved.value, depth + 1);
  });
}

/**
 * Converts a frontmatter token path (e.g. `fonts.body`, `colors.primary`)
 * into its corresponding CSS variable name (`--font-body`, `--color-primary`),
 * or null if the path does not correspond to an emitted CSS custom property.
 */
export function tokenPathToCssVar(tokenPath) {
  const parts = tokenPath.split('.');
  const root = parts[0];
  const rest = parts.slice(1);
  if (rest.length === 0) return null;

  if (root === 'fonts') return `--font-${rest.join('-')}`;
  if (root === 'colors') return `--color-${rest.join('-')}`;
  if (root === 'rounded') return `--radius-${rest.join('-')}`;
  if (root === 'spacing') return `--space-${rest.join('-')}`;
  if (root === 'shadows') return `--shadow-${rest.join('-')}`;
  if (root === 'typography' && rest.length >= 2) {
    const prop = rest[rest.length - 1];
    const suffix = TYPE_PROP_SUFFIX[prop];
    if (!suffix) return null;
    return `--type-${rest.slice(0, -1).join('-')}-${suffix}`;
  }
  if (root === 'motion') {
    const last = rest[rest.length - 1];
    if (rest.length >= 2 && MOTION_PROP_SUFFIX[last]) {
      return `--motion-${rest.slice(0, -1).join('-')}-${MOTION_PROP_SUFFIX[last]}`;
    }
    return `--motion-${rest.join('-')}`;
  }
  return null;
}

/**
 * Replaces `{token.ref}` with `var(--...)` when the reference maps to a CSS var.
 */
export function toCssVarExpression(raw) {
  if (typeof raw !== 'string') return String(raw ?? '');
  return raw.replace(/\{([a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+)\}/g, (full, tokenPath) => {
    const cssVar = tokenPathToCssVar(tokenPath);
    return cssVar ? `var(${cssVar})` : full;
  });
}

function flattenScalarMap(obj, prefixParts, onLeaf) {
  if (!isPlainObject(obj)) return;
  for (const [key, value] of Object.entries(obj)) {
    const nextParts = [...prefixParts, key];
    if (typeof value === 'string') {
      onLeaf(nextParts, value);
    } else if (isPlainObject(value)) {
      flattenScalarMap(value, nextParts, onLeaf);
    }
  }
}

function walkTypographyRoles(obj, prefixParts, onRole) {
  if (!isPlainObject(obj)) return;
  for (const [key, value] of Object.entries(obj)) {
    if (!isPlainObject(value)) continue;
    const hasTypeProps = Object.keys(value).some((prop) => prop in TYPE_PROP_SUFFIX);
    if (hasTypeProps) {
      onRole([...prefixParts, key], value);
    } else {
      walkTypographyRoles(value, [...prefixParts, key], onRole);
    }
  }
}

/**
 * Computes the complete 1:1 map of expected CSS variables for a parsed DESIGN.md.
 * Each entry has: { category, tokenPath, rawValue, resolvedValue, cssValue }
 */
export function expectedVars(data) {
  const map = new Map();
  const add = (category, name, tokenPath, rawValue) => {
    if (typeof rawValue !== 'string') return;
    const resolvedValue = resolveScalarValue(data, rawValue);
    const hasRef = /\{[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+\}/.test(rawValue);
    const cssValue = hasRef ? toCssVarExpression(rawValue) : rawValue;
    map.set(name, { category, tokenPath, value: resolvedValue, rawValue, cssValue });
  };

  flattenScalarMap(data.fonts, [], (parts, value) => {
    add('fonts', `--font-${parts.join('-')}`, `fonts.${parts.join('.')}`, value);
  });
  flattenScalarMap(data.colors, [], (parts, value) => {
    add('colors', `--color-${parts.join('-')}`, `colors.${parts.join('.')}`, value);
  });
  flattenScalarMap(data.rounded, [], (parts, value) => {
    add('rounded', `--radius-${parts.join('-')}`, `rounded.${parts.join('.')}`, value);
  });
  flattenScalarMap(data.spacing, [], (parts, value) => {
    add('spacing', `--space-${parts.join('-')}`, `spacing.${parts.join('.')}`, value);
  });
  flattenScalarMap(data.shadows, [], (parts, value) => {
    add('shadows', `--shadow-${parts.join('-')}`, `shadows.${parts.join('.')}`, value);
  });
  walkTypographyRoles(data.typography, [], (parts, props) => {
    const roleSlug = parts.join('-');
    const rolePath = parts.join('.');
    // If fontFamily is omitted and fonts.body exists, inherit {fonts.body} automatically.
    const effectiveProps = { ...props };
    if (!effectiveProps.fontFamily && isPlainObject(data.fonts) && typeof data.fonts.body === 'string') {
      effectiveProps.fontFamily = '{fonts.body}';
    }
    for (const [prop, value] of Object.entries(effectiveProps)) {
      const suffix = TYPE_PROP_SUFFIX[prop];
      if (!suffix || typeof value !== 'string') continue;
      add('typography', `--type-${roleSlug}-${suffix}`, `typography.${rolePath}.${prop}`, value);
    }
  });
  if (isPlainObject(data.motion)) {
    for (const [key, value] of Object.entries(data.motion)) {
      if (typeof value === 'string') {
        add('motion', `--motion-${key}`, `motion.${key}`, value);
      } else if (isPlainObject(value)) {
        for (const [prop, propValue] of Object.entries(value)) {
          const suffix = MOTION_PROP_SUFFIX[prop];
          if (!suffix || typeof propValue !== 'string') continue;
          add('motion', `--motion-${key}-${suffix}`, `motion.${key}.${prop}`, propValue);
        }
      }
    }
  }

  return map;
}

export function walkDesignFiles(root) {
  const files = [];
  const walk = (directory) => {
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(fullPath);
      } else if (entry.isFile() && entry.name === 'DESIGN.md') {
        files.push(fullPath);
      }
    }
  };
  walk(root);
  return files.sort();
}

// ---------------------------------------------------------------------------
// WCAG 2.2 AA Contrast Calculation (zero dependencies)
// ---------------------------------------------------------------------------

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [clampByte((r + m) * 255), clampByte((g + m) * 255), clampByte((b + m) * 255)];
}

export function parseColor(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();

  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (hex) {
    const expanded = expandHex(hex[1]);
    const r = parseInt(expanded.slice(0, 2), 16);
    const g = parseInt(expanded.slice(2, 4), 16);
    const b = parseInt(expanded.slice(4, 6), 16);
    const a = expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (rgb) {
    let a = 1;
    if (rgb[4] !== undefined) {
      a = rgb[4].endsWith('%') ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    }
    return { r: clampByte(parseFloat(rgb[1])), g: clampByte(parseFloat(rgb[2])), b: clampByte(parseFloat(rgb[3])), a };
  }

  const hsl = value.match(/^hsla?\(\s*([\d.]+)(?:deg)?\s*[,\s]\s*([\d.]+)%\s*[,\s]\s*([\d.]+)%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (hsl) {
    let a = 1;
    if (hsl[4] !== undefined) {
      a = hsl[4].endsWith('%') ? parseFloat(hsl[4]) / 100 : parseFloat(hsl[4]);
    }
    const [r, g, b] = hslToRgb(parseFloat(hsl[1]), parseFloat(hsl[2]) / 100, parseFloat(hsl[3]) / 100);
    return { r, g, b, a };
  }

  return null;
}

function compositeOver(fg, bg) {
  const alpha = Math.max(0, Math.min(1, fg.a));
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
    a: 1
  };
}

function relativeLuminance({ r, g, b }) {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(fgRaw, bgRaw) {
  const fg = parseColor(fgRaw);
  const bg = parseColor(bgRaw);
  if (!fg || !bg) return null;
  if (bg.a < 1) return null;
  const effectiveFg = fg.a < 1 ? compositeOver(fg, bg) : fg;
  const l1 = relativeLuminance(effectiveFg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parsePx(value) {
  if (typeof value !== 'string') return null;
  const px = value.trim().match(/^([\d.]+)px$/i);
  if (px) return parseFloat(px[1]);
  const rem = value.trim().match(/^([\d.]+)rem$/i);
  if (rem) return parseFloat(rem[1]) * 16;
  return null;
}

function isLargeTypography(data, typographyRef) {
  if (typeof typographyRef !== 'string') return false;
  const ref = refsIn(typographyRef)[0];
  if (!ref) return false;
  const role = getToken(data, ref.tokenPath);
  if (!role.found || !isPlainObject(role.value)) return false;
  const sizePx = parsePx(role.value.fontSize);
  const weight = Number(role.value.fontWeight ?? 400);
  if (sizePx === null) return false;
  return sizePx >= 24 || (sizePx >= 18.67 && weight >= 700);
}

/**
 * Checks WCAG 2.2 AA contrast on core semantic pairs and component pairs.
 * Returns { errors: Array, warnings: Array }.
 */
export function evaluateContrast(data, file) {
  const errors = [];
  const warnings = [];
  const colors = isPlainObject(data.colors) ? data.colors : {};

  const checkPair = (fgLabel, fgRaw, bgLabel, bgRaw, minError, minWarn = minError) => {
    if (typeof fgRaw !== 'string' || typeof bgRaw !== 'string') return;
    const fgResolved = resolveScalarValue(data, fgRaw);
    const bgResolved = resolveScalarValue(data, bgRaw);
    const ratio = contrastRatio(fgResolved, bgResolved);
    if (ratio === null) return;
    const rounded = ratio.toFixed(2);
    if (ratio < minError) {
      errors.push({
        file,
        line: 1,
        rule: 'contrast-fail',
        message: `${fgLabel} (${fgResolved}) on ${bgLabel} (${bgResolved}) has contrast ${rounded}:1 (WCAG AA requires >= ${minError}:1).`
      });
    } else if (ratio < minWarn) {
      warnings.push({
        file,
        line: 1,
        rule: 'contrast-low',
        message: `${fgLabel} (${fgResolved}) on ${bgLabel} (${bgResolved}) has contrast ${rounded}:1 (recommended >= ${minWarn}:1 for normal body text).`
      });
    }
  };

  if (colors.canvas) {
    checkPair('colors.ink', colors.ink, 'colors.canvas', colors.canvas, 4.5);
    checkPair('colors.body', colors.body, 'colors.canvas', colors.canvas, 4.5);
    checkPair('colors.link', colors.link, 'colors.canvas', colors.canvas, 4.5);
    checkPair('colors.mute', colors.mute, 'colors.canvas', colors.canvas, 3.0, 4.5);
  }
  if (colors['canvas-soft']) {
    checkPair('colors.ink', colors.ink, 'colors.canvas-soft', colors['canvas-soft'], 4.5);
    checkPair('colors.body', colors.body, 'colors.canvas-soft', colors['canvas-soft'], 4.5);
  }
  if (colors.primary && colors['on-primary']) {
    checkPair('colors.on-primary', colors['on-primary'], 'colors.primary', colors.primary, 4.5);
  }
  for (const semantic of ['success', 'error', 'warning']) {
    if (colors[`${semantic}-deep`] && colors[`${semantic}-soft`]) {
      checkPair(
        `colors.${semantic}-deep`,
        colors[`${semantic}-deep`],
        `colors.${semantic}-soft`,
        colors[`${semantic}-soft`],
        4.5
      );
    }
  }

  if (isPlainObject(data.components)) {
    for (const [name, props] of Object.entries(data.components)) {
      if (!isPlainObject(props)) continue;
      if (typeof props.textColor !== 'string' || typeof props.backgroundColor !== 'string') continue;
      const large = isLargeTypography(data, props.typography);
      const required = large ? 3.0 : 4.5;
      checkPair(
        `components.${name}.textColor`,
        props.textColor,
        `components.${name}.backgroundColor`,
        props.backgroundColor,
        required
      );
    }
  }

  return { errors, warnings };
}
