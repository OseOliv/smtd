#!/usr/bin/env node
/**
 * show-me-the-design — zero-dependency design contract validator.
 *
 * Validates every DESIGN.md workspace under a design directory:
 *   - frontmatter parses and carries real provenance
 *   - every {token.ref} resolves
 *   - WCAG 2.2 AA contrast passes on core and component color pairs
 *   - tokens.css mirrors DESIGN.md 1:1
 *   - no raw color literals outside tokens.css
 *   - required sections and Known Gaps are present (mode: draft | full | auto)
 *   - system.html exists, links tokens.css, and carries the required specimens
 *
 * Usage: check-design.mjs --design-dir <path> [--mode auto|draft|full] [--pretty] [--strict]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ARTIFACT_KINDS,
  CONFIDENCE,
  DRAFT_REQUIRED_SECTIONS,
  FULL_REQUIRED_SECTIONS,
  METHODS,
  STAGES,
  bodyOffsetAfter,
  collectStringValues,
  evaluateContrast,
  expectedVars,
  getToken,
  isPlainObject,
  lineAt,
  maskFences,
  normalizeHeading,
  normalizeValue,
  parseFrontmatter,
  refsIn,
  walkDesignFiles
} from './lib/design-core.mjs';

const REQUIRED_SPECIMENS = ['swatches', 'type-ramp', 'radius', 'spacing', 'elevation', 'components'];
const OPTIONAL_FULL_SPECIMENS = ['surfaces'];
const NON_OMITTABLE_SECTIONS = new Set(['overview', 'known gaps']);

const COLOR_LITERAL =
  /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\b(?:oklab|oklch|lab|lch|hwb)\(/;

function fail(message) {
  process.stderr.write(JSON.stringify({ type: 'design-check', ok: false, error: message }) + '\n');
  process.exit(2);
}

function parseArguments(argv) {
  const options = { designDir: '', mode: 'auto', pretty: false, strict: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--design-dir') {
      options.designDir = argv[++index] ?? '';
    } else if (argument.startsWith('--design-dir=')) {
      options.designDir = argument.slice('--design-dir='.length);
    } else if (argument === '--mode') {
      options.mode = argv[++index] ?? 'auto';
    } else if (argument.startsWith('--mode=')) {
      options.mode = argument.slice('--mode='.length);
    } else if (argument === '--pretty') {
      options.pretty = true;
    } else if (argument === '--strict') {
      options.strict = true;
    } else if (argument === '--help' || argument === '-h') {
      process.stdout.write([
        'Usage: check-design.mjs --design-dir <path> [--mode auto|draft|full] [--pretty] [--strict]',
        '',
        'Options:',
        '  --design-dir PATH  Directory containing one or more DESIGN.md workspaces.',
        '  --mode MODE        Validation level: auto (default), draft, or full.',
        '                     auto uses frontmatter `stage` (defaulting to full).',
        '  --pretty           Pretty-print JSON output (default is compact single-line JSON).',
        '  --strict           Promote all warnings to errors.'
      ].join('\n') + '\n');
      process.exit(0);
    } else {
      fail(`Unknown argument: ${argument}`);
    }
  }
  if (!options.designDir) fail('Missing --design-dir');
  if (!['auto', 'draft', 'full'].includes(options.mode)) {
    fail(`Invalid --mode "${options.mode}". Expected: auto, draft, full`);
  }
  return options;
}

function maskCssComments(cssText) {
  return cssText.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
}

function parseCssVars(text) {
  const cleaned = maskCssComments(text);
  const map = new Map();
  const pattern = /--([a-zA-Z0-9_-]+)\s*:\s*([^;{}]+);/g;
  let match;
  while ((match = pattern.exec(cleaned)) !== null) {
    map.set(`--${match[1]}`, { value: match[2].trim(), index: match.index });
  }
  return map;
}

function hasOverrideNear(cssText, index) {
  const prefix = cssText.slice(Math.max(0, index - 400), index);
  return /@design-md-override/.test(prefix);
}

function scanCssColorLiterals(cssText, file, severity, errors, warnings) {
  const masked = maskCssComments(cssText).replace(/url\([^)]*\)/g, (match) => ' '.repeat(match.length));
  const rawLines = cssText.split(/\r?\n/);
  const declaration = /(?:^|[;{}])\s*([a-zA-Z-]+)\s*:\s*([^;{}]+)/g;
  let match;
  while ((match = declaration.exec(masked)) !== null) {
    const value = match[2];
    if (!COLOR_LITERAL.test(value)) continue;
    const index = match.index + match[0].indexOf(match[1]);
    const line = lineAt(masked, index);
    const sourceLine = rawLines[line - 1] ?? '';
    if (/@design-md-allow-color/.test(sourceLine)) {
      warnings.push({
        file,
        line,
        rule: 'color-literal-allowed',
        message: `Explicit @design-md-allow-color in "${match[1]}: ${value.trim()}".`
      });
      continue;
    }
    const entry = {
      file,
      line,
      rule: 'raw-color-literal',
      message: `Color literal in "${match[1]}: ${value.trim()}". Use a token from tokens.css.`
    };
    (severity === 'error' ? errors : warnings).push(entry);
  }
}

function scanInlineStyles(html, file, severity, errors, warnings) {
  const rawLines = html.split(/\r?\n/);
  const blocks = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  let match;
  while ((match = blocks.exec(html)) !== null) {
    if (/data-catalog-chrome/.test(match[0])) continue;
    const contentOffset = match.index + match[0].indexOf(match[1]);
    const content = match[1];
    const masked = maskCssComments(content).replace(/url\([^)]*\)/g, (value) => ' '.repeat(value.length));
    const declaration = /(?:^|[;{}])\s*([a-zA-Z-]+)\s*:\s*([^;{}]+)/g;
    let rule;
    while ((rule = declaration.exec(masked)) !== null) {
      if (!COLOR_LITERAL.test(rule[2])) continue;
      const index = contentOffset + rule.index;
      const line = lineAt(html, index);
      const sourceLine = rawLines[line - 1] ?? '';
      if (/@design-md-allow-color/.test(sourceLine)) {
        warnings.push({
          file,
          line,
          rule: 'color-literal-allowed',
          message: `Explicit @design-md-allow-color in "${rule[1]}: ${rule[2].trim()}".`
        });
        continue;
      }
      const entry = {
        file,
        line,
        rule: 'raw-color-literal',
        message: `Color literal in "${rule[1]}: ${rule[2].trim()}". Use a token from tokens.css.`
      };
      (severity === 'error' ? errors : warnings).push(entry);
    }
  }

  const inline = /(?<![a-zA-Z0-9_-])style\s*=\s*(["'])(.*?)\1/gis;
  while ((match = inline.exec(html)) !== null) {
    const value = match[2];
    if (!COLOR_LITERAL.test(value)) continue;
    const line = lineAt(html, match.index);
    if (/@design-md-allow-color/.test(value) || /@design-md-allow-color/.test(rawLines[line - 1] ?? '')) {
      warnings.push({
        file,
        line,
        rule: 'color-literal-allowed',
        message: 'Explicit @design-md-allow-color in inline style.'
      });
      continue;
    }
    const entry = {
      file,
      line,
      rule: 'raw-color-literal',
      message: 'Color literal in an inline style. Use var(--token) instead.'
    };
    (severity === 'error' ? errors : warnings).push(entry);
  }
}

function resolveMode(requestedMode, data, artifactValue) {
  if (requestedMode === 'draft' || requestedMode === 'full') return requestedMode;
  if (artifactValue === 'analysis') return 'full';
  if (typeof data.stage === 'string' && STAGES.has(data.stage)) return data.stage;
  return 'full';
}

export function validateDesign(designPath, rootDir, requestedMode, errors, warnings) {
  const directory = path.dirname(designPath);
  const relative = (file) => path.relative(rootDir, file) || file;
  const text = fs.readFileSync(designPath, 'utf8');
  const { data, end, errors: parseErrors } = parseFrontmatter(text);

  for (const error of parseErrors) {
    errors.push({ file: relative(designPath), ...error });
  }

  const bodyOffset = bodyOffsetAfter(text, end);
  const body = text.slice(bodyOffset);
  const maskedBody = maskFences(body);

  const requireToken = (tokenPath) => {
    const result = getToken(data, tokenPath);
    if (!result.found || (typeof result.value === 'string' && result.value.trim() === '')) {
      errors.push({
        file: relative(designPath),
        line: 1,
        rule: 'frontmatter-required',
        message: `Missing required frontmatter value: ${tokenPath}`
      });
      return false;
    }
    return true;
  };

  requireToken('version');
  requireToken('name');
  const artifact = getToken(data, 'artifact');
  if (!artifact.found || !ARTIFACT_KINDS.has(artifact.value)) {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'artifact-invalid',
      message: `artifact must be one of: ${[...ARTIFACT_KINDS].join(', ')}`
    });
  }

  if (data.stage !== undefined && !STAGES.has(data.stage)) {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'stage-invalid',
      message: `stage must be one of: draft, full (found "${data.stage}").`
    });
  }

  const effectiveMode = resolveMode(requestedMode, data, artifact.found ? artifact.value : '');

  requireToken('provenance.source');
  requireToken('provenance.captured_at');
  requireToken('provenance.method');
  requireToken('provenance.confidence');

  const method = getToken(data, 'provenance.method');
  if (method.found && !METHODS.has(method.value)) {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'method-invalid',
      message: `provenance.method must be one of: ${[...METHODS].join(', ')}`
    });
  }
  const confidence = getToken(data, 'provenance.confidence');
  if (confidence.found && !CONFIDENCE.has(confidence.value)) {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'confidence-invalid',
      message: `provenance.confidence must be one of: ${[...CONFIDENCE].join(', ')}`
    });
  }
  const capturedAt = getToken(data, 'provenance.captured_at');
  if (capturedAt.found && typeof capturedAt.value === 'string') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(capturedAt.value) || Number.isNaN(Date.parse(capturedAt.value))) {
      errors.push({
        file: relative(designPath),
        line: 1,
        rule: 'captured-at-invalid',
        message: `provenance.captured_at must be a real YYYY-MM-DD date (found "${capturedAt.value}").`
      });
    }
  }

  const sourceUrl = getToken(data, 'provenance.source_url');
  const needsUrl = method.found && method.value !== 'brief';
  if (needsUrl && (!sourceUrl.found || String(sourceUrl.value).trim() === '')) {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'source-url-required',
      message: `provenance.source_url is required when provenance.method is "${method.value}".`
    });
  }
  if (artifact.found && artifact.value === 'analysis' && method.found && method.value === 'brief') {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'analysis-requires-source',
      message: 'An analysis artifact needs provenance.method css-extraction or visual-inference.'
    });
  }
  if (artifact.found && artifact.value === 'analysis' && !/inspired interpretation/i.test(body)) {
    warnings.push({
      file: relative(designPath),
      line: 1,
      rule: 'analysis-label',
      message: 'Analysis bodies should label themselves as an "inspired interpretation", not an official specification.'
    });
  }

  for (const mapName of ['colors', 'typography', 'rounded', 'spacing']) {
    const value = data[mapName];
    if (!isPlainObject(value) || Object.keys(value).length === 0) {
      errors.push({
        file: relative(designPath),
        line: 1,
        rule: 'frontmatter-map',
        message: `Frontmatter map "${mapName}" is required and must not be empty.`
      });
    }
  }
  if (effectiveMode === 'full') {
    if (!isPlainObject(data.shadows)) {
      warnings.push({
        file: relative(designPath),
        line: 1,
        rule: 'shadows-missing',
        message: 'No shadows map. Elevation must then be justified by surface polarity in DESIGN.md.'
      });
    }
    if (!isPlainObject(data.components)) {
      warnings.push({
        file: relative(designPath),
        line: 1,
        rule: 'components-missing',
        message: 'No components map. Component tokens keep the language reusable.'
      });
    }
  }

  const varMap = expectedVars(data);

  // Every {a.b} reference must resolve.
  const resolveRefs = (matches, lineFor) => {
    for (const match of matches) {
      const tokenPath = match.tokenPath;
      const result = getToken(data, tokenPath);
      if (!result.found) {
        errors.push({
          file: relative(designPath),
          line: lineFor(match),
          rule: 'broken-token-ref',
          message: `Reference {${tokenPath}} does not resolve in the frontmatter.`
        });
      } else if (isPlainObject(result.value) && !/^(?:typography|motion)\.[^.]+$/.test(tokenPath)) {
        errors.push({
          file: relative(designPath),
          line: lineFor(match),
          rule: 'ref-not-scalar',
          message: `Reference {${tokenPath}} points to a group, not a value.`
        });
      }
    }
  };

  resolveRefs(refsIn(maskedBody), (match) => lineAt(body, match.index));

  // Validate token refs inside typography, colors, components, etc.
  for (const mapName of ['colors', 'typography', 'rounded', 'spacing', 'shadows', 'components']) {
    if (!isPlainObject(data[mapName])) continue;
    const values = [];
    collectStringValues(data[mapName], mapName, values);
    for (const entry of values) {
      resolveRefs(refsIn(entry.value), () => 1);
    }
  }

  // WCAG 2.2 AA contrast validation on frontmatter color pairs.
  const contrast = evaluateContrast(data, relative(designPath));
  errors.push(...contrast.errors);
  warnings.push(...contrast.warnings);

  // Required sections (honoring mode and `omitted` list).
  const headings = [];
  const headingPattern = /^##\s+(.+?)\s*$/gm;
  let heading;
  while ((heading = headingPattern.exec(maskedBody)) !== null) {
    headings.push({
      raw: heading[1],
      normalized: normalizeHeading(heading[1]),
      index: heading.index,
      line: lineAt(body, heading.index),
      end: heading.index + heading[0].length
    });
  }
  const present = new Set(headings.map((entry) => entry.normalized));
  const omitted = new Set(
    (Array.isArray(data.omitted) ? data.omitted : [])
      .map((item) => normalizeHeading(item))
      .filter((item) => !NON_OMITTABLE_SECTIONS.has(item))
  );

  const requiredSections = effectiveMode === 'draft' ? DRAFT_REQUIRED_SECTIONS : FULL_REQUIRED_SECTIONS;
  for (const section of requiredSections) {
    const normalized = normalizeHeading(section);
    if (!present.has(normalized) && !omitted.has(normalized)) {
      errors.push({
        file: relative(designPath),
        line: 1,
        rule: 'section-missing',
        message: `Missing required section (${effectiveMode} mode): ## ${section}`
      });
    }
  }

  const gaps = headings.find((entry) => entry.normalized === normalizeHeading('Known Gaps'));
  if (gaps) {
    const next = headings.find((entry) => entry.index > gaps.index);
    const sectionBody = body.slice(gaps.end, next ? next.index : body.length);
    const stripped = sectionBody.replace(/<!--[\s\S]*?-->/g, '').trim();
    if (stripped === '') {
      errors.push({
        file: relative(designPath),
        line: gaps.line,
        rule: 'known-gaps-empty',
        message: 'Known Gaps must state the limits, or literally "None." when there are none.'
      });
    }
  }

  if (/\bTODO\b/.test(text)) {
    warnings.push({
      file: relative(designPath),
      line: 1,
      rule: 'todo-present',
      message: 'DESIGN.md still contains TODO markers.'
    });
  }

  // tokens.css parity.
  const tokensPath = path.join(directory, 'tokens.css');
  if (!fs.existsSync(tokensPath)) {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'tokens-css-missing',
      message: 'tokens.css missing next to DESIGN.md. Run scripts/sync-design.mjs.'
    });
  } else {
    const cssText = fs.readFileSync(tokensPath, 'utf8');
    const cssVars = parseCssVars(cssText);
    for (const [name, expected] of varMap) {
      const actual = cssVars.get(name);
      if (!actual) {
        errors.push({
          file: relative(tokensPath),
          line: 1,
          rule: 'token-missing',
          message: `Missing ${name} (from ${expected.tokenPath}). Run scripts/sync-design.mjs.`
        });
        continue;
      }
      const actualNorm = normalizeValue(actual.value);
      const matchesResolved = actualNorm === normalizeValue(expected.value);
      const matchesCssExpr = actualNorm === normalizeValue(expected.cssValue);
      if (matchesResolved || matchesCssExpr) continue;

      const entry = {
        file: relative(tokensPath),
        line: lineAt(cssText, actual.index),
        rule: 'token-drift',
        message: `${name} is "${actual.value.trim()}" but ${expected.tokenPath} is "${expected.value}".`
      };
      if (hasOverrideNear(cssText, actual.index)) {
        entry.rule = 'token-override';
        entry.message += ' Explicit @design-md-override in use.';
        warnings.push(entry);
      } else {
        errors.push(entry);
      }
    }
    for (const [name, actual] of cssVars) {
      if (!/^--(font|color|radius|space|shadow|type|motion)-/.test(name)) continue;
      if (varMap.has(name)) continue;
      warnings.push({
        file: relative(tokensPath),
        line: lineAt(cssText, actual.index),
        rule: 'orphan-token',
        message: `${name} is not declared in DESIGN.md.`
      });
    }
  }

  // system.html contract.
  const systemPath = path.join(directory, 'system.html');
  if (!fs.existsSync(systemPath)) {
    errors.push({
      file: relative(designPath),
      line: 1,
      rule: 'system-html-missing',
      message: 'system.html missing. Run scripts/sync-design.mjs to generate it.'
    });
  } else {
    const system = fs.readFileSync(systemPath, 'utf8');
    if (!/href\s*=\s*["']\.?\/?tokens\.css["']/.test(system)) {
      errors.push({
        file: relative(systemPath),
        line: 1,
        rule: 'system-tokens-link',
        message: 'system.html must link tokens.css.'
      });
    }
    if (!/var\(--/.test(system)) {
      errors.push({
        file: relative(systemPath),
        line: 1,
        rule: 'system-no-tokens',
        message: 'system.html never uses a token variable.'
      });
    }
    for (const specimen of REQUIRED_SPECIMENS) {
      if (!system.includes(`data-specimen="${specimen}"`)) {
        errors.push({
          file: relative(systemPath),
          line: 1,
          rule: 'specimen-missing',
          message: `system.html is missing data-specimen="${specimen}".`
        });
      }
    }
    if (effectiveMode === 'full' && artifact.value !== 'component') {
      for (const specimen of OPTIONAL_FULL_SPECIMENS) {
        if (!system.includes(`data-specimen="${specimen}"`)) {
          warnings.push({
            file: relative(systemPath),
            line: 1,
            rule: 'specimen-optional',
            message: `system.html has no data-specimen="${specimen}" block.`
          });
        }
      }
    }
    if (artifact.found && artifact.value !== 'analysis') {
      const siblings = fs.readdirSync(directory).filter((name) => name.endsWith('.html') && name !== 'system.html');
      if (siblings.length === 0) {
        errors.push({
          file: relative(directory),
          line: 1,
          rule: 'artifact-page-missing',
          message: 'The option has no artifact HTML next to system.html.'
        });
      }
    }
    scanInlineStyles(system, relative(systemPath), 'warning', errors, warnings);
  }

  // Any CSS outside tokens.css must be token-only.
  const cssFiles = fs.readdirSync(directory).filter((name) => name.endsWith('.css') && name !== 'tokens.css');
  for (const name of cssFiles) {
    const cssPath = path.join(directory, name);
    const css = fs.readFileSync(cssPath, 'utf8');
    scanCssColorLiterals(css, relative(cssPath), 'error', errors, warnings);
  }

  const indexCandidates = fs.readdirSync(directory).filter((name) => name.endsWith('.html') && name !== 'system.html');
  for (const name of indexCandidates) {
    const htmlPath = path.join(directory, name);
    const html = fs.readFileSync(htmlPath, 'utf8');
    scanInlineStyles(html, relative(htmlPath), 'error', errors, warnings);
  }

  return { directory, tokens: varMap.size, artifact: artifact.found ? artifact.value : '', mode: effectiveMode };
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const designDir = path.resolve(options.designDir);

  if (!fs.existsSync(designDir) || !fs.statSync(designDir).isDirectory()) {
    fail(`Not a directory: ${designDir}`);
  }

  const errors = [];
  const warnings = [];
  const files = walkDesignFiles(designDir);
  let tokenCount = 0;
  const modes = new Set();

  if (files.length === 0) {
    errors.push({
      file: designDir,
      line: 1,
      rule: 'no-design-md',
      message: 'No DESIGN.md found under the design directory.'
    });
  }

  for (const file of files) {
    const result = validateDesign(file, designDir, options.mode, errors, warnings);
    tokenCount += result.tokens;
    modes.add(result.mode);
  }

  if (options.strict) {
    for (const warning of warnings) {
      errors.push({ ...warning, rule: `${warning.rule} (strict)` });
    }
  }

  const report = {
    type: 'design-check',
    ok: errors.length === 0,
    mode: options.mode === 'auto' ? ([...modes].join('+') || 'auto') : options.mode,
    designDir,
    summary: {
      designFiles: files.length,
      tokens: tokenCount,
      errors: errors.length,
      warnings: warnings.length
    },
    errors,
    warnings
  };

  process.stdout.write(JSON.stringify(report, null, options.pretty ? 2 : 0) + '\n');
  process.exitCode = errors.length === 0 ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
