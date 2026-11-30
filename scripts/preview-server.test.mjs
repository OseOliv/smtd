import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(SCRIPT_DIR, 'preview-server.mjs');
const START = path.join(SCRIPT_DIR, 'start-preview.sh');
const STOP = path.join(SCRIPT_DIR, 'stop-preview.sh');

function writeFile(root, relativePath, contents = '<!doctype html><html><body>ok</body></html>') {
  const target = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'smtd-preview-'));
  writeFile(root, 'DECISIONS.md', '# Decisions\n');
  writeFile(root, 'REVIEW.html');

  // Documented layout: <artifact>/option-*/index.html
  writeFile(root, 'brandbar/option-a/index.html');
  writeFile(root, 'brandbar/option-a/system.html');
  writeFile(root, 'brandbar/option-a/DESIGN.md', '# Brandbar A\n');
  writeFile(root, 'brandbar/option-b/index.html');
  writeFile(root, 'brandbar/option-b/DESIGN.md', '# Brandbar B\n');

  // Root-level option directories with several screens.
  writeFile(root, 'option-a/home.html');
  writeFile(root, 'option-a/video.html');
  writeFile(root, 'option-b/home.html');

  // Option files inside an artifact directory.
  writeFile(root, 'home/option-1.html');
  writeFile(root, 'home/option-2.html');

  return root;
}

function startServer(workspace) {
  const child = spawn(process.execPath, [SERVER, '--design-dir', workspace, '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });
  const started = new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`server start timeout: ${stderr}`)), 8000);
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString();
      const newline = buffer.indexOf('\n');
      if (newline === -1) return;
      clearTimeout(timer);
      try {
        resolve(JSON.parse(buffer.slice(0, newline)));
      } catch (error) {
        reject(error);
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited with ${code}: ${stderr}`));
    });
  });
  return { child, started };
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  if (child.exitCode === null) child.kill('SIGKILL');
}

test('gallery groups options by artifact and serves every option', async (t) => {
  const workspace = makeWorkspace();
  const { child, started } = startServer(workspace);
  t.after(async () => {
    await stopServer(child);
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  const info = await started;
  const gallery = await (await fetch(info.url)).text();

  assert.match(gallery, /<h2>brandbar<\/h2>/);
  assert.match(gallery, /<h2>home<\/h2>/);
  assert.match(gallery, /<h2>Root<\/h2>/);
  assert.equal((gallery.match(/<article class="card">/g) ?? []).length, 8);

  // system.html is documentation, never a card or an extra option.
  assert.doesNotMatch(gallery, /title="brandbar\/option-a\/system\.html"/);
  assert.match(gallery, /href="\/brandbar\/option-a\/DESIGN\.md"/);
  assert.match(gallery, /href="\/brandbar\/option-a\/system\.html"/);
  assert.match(gallery, />2 options</);
  assert.match(gallery, />2 options · 4 views</);

  // Thumbnails navigate in the same tab; secondary links use the new-tab fallback.
  assert.doesNotMatch(gallery, /<a class="frame"[^>]*target="_blank"/);
  assert.match(gallery, /<a class="open"[^>]*target="_blank"[^>]*data-preview-link/);
  assert.match(gallery, /window\.open\(link\.href, '_blank'\)/);
  assert.match(gallery, /window\.location\.assign\(link\.href\)/);

  const health = await (await fetch(new URL('/__health', info.url))).json();
  assert.deepEqual(
    { artifacts: health.artifacts, options: health.options, views: health.views },
    { artifacts: 3, options: 6, views: 8 }
  );
  assert.equal(info.ready, true);
  assert.equal(info.artifacts, 3);

  for (const relativePath of [
    'brandbar/option-a/',
    'brandbar/option-a/index.html',
    'brandbar/option-a/system.html',
    'brandbar/option-a/DESIGN.md',
    'option-a/home.html',
    'home/option-1.html',
    'REVIEW.html'
  ]) {
    const response = await fetch(new URL('/' + relativePath, info.url));
    assert.equal(response.status, 200, relativePath);
  }

  // Dot segments are normalized by the URL parser before the filesystem is
  // touched; what matters is that nothing outside the design directory leaks.
  const traversal = await fetch(new URL('/%2e%2e/%2e%2e/etc/passwd', info.url));
  assert.notEqual(traversal.status, 200);
  assert.ok(['Not found\n', 'Forbidden\n'].includes(await traversal.text()));
});

test('SSE announces the current build and reloads stale pages', async (t) => {
  const workspace = makeWorkspace();
  const { child, started } = startServer(workspace);
  t.after(async () => {
    await stopServer(child);
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  const info = await started;
  const before = await (await fetch(new URL('/__health', info.url))).json();

  const controller = new AbortController();
  const stream = await fetch(new URL('/__reload', info.url), { signal: controller.signal });
  const reader = stream.body.getReader();
  let received = '';
  while (!received.includes('event: hello')) {
    const { value, done } = await reader.read();
    if (done) break;
    received += new TextDecoder().decode(value);
  }
  controller.abort();

  const hello = received.match(/event: hello\ndata: ([0-9a-f]+)/);
  assert.ok(hello, received);
  assert.equal(hello[1], before.build);

  fs.appendFileSync(path.join(workspace, 'brandbar/option-a/index.html'), '\n<!-- changed -->\n');
  const after = await (await fetch(new URL('/__health', info.url))).json();
  assert.notEqual(after.build, before.build);
});

test('empty workspaces report that they are not ready yet', async (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'smtd-preview-empty-'));
  const { child, started } = startServer(workspace);
  t.after(async () => {
    await stopServer(child);
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  const info = await started;
  const gallery = await (await fetch(info.url)).text();
  assert.match(gallery, /No HTML artifacts yet/);
  assert.equal(info.ready, false);

  const health = await (await fetch(new URL('/__health', info.url))).json();
  assert.equal(health.artifacts, 0);
  assert.equal(health.views, 0);
});

test('start-preview reuses a healthy server and replaces a stale state file', async (t) => {
  const workspace = makeWorkspace();
  t.after(() => {
    try {
      execFileSync(STOP, [workspace], { stdio: 'ignore' });
    } catch {
      // The test may fail before the server starts.
    }
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  const first = JSON.parse(execFileSync(START, ['--design-dir', workspace]).toString());
  const second = JSON.parse(execFileSync(START, ['--design-dir', workspace]).toString());
  assert.equal(first.ready, true);
  assert.equal(second.url, first.url);

  execFileSync(STOP, [workspace], { stdio: 'ignore' });

  // A stale preview.json with a PID that does not belong to this server must not
  // be returned to the caller.
  const state = path.join(workspace, '.preview');
  fs.mkdirSync(state, { recursive: true });
  fs.writeFileSync(path.join(state, 'server.pid'), `${process.pid}\n`);
  fs.writeFileSync(
    path.join(state, 'preview.json'),
    JSON.stringify({ url: 'http://127.0.0.1:1/' }) + '\n'
  );

  const third = JSON.parse(execFileSync(START, ['--design-dir', workspace]).toString());
  assert.notEqual(third.url, 'http://127.0.0.1:1/');
  assert.equal(third.ready, true);
});

test('gallery embeds suppress SSE inside iframes and render markdown cleanly for browsers', async (t) => {
  const workspace = makeWorkspace();
  const { child, started } = startServer(workspace);
  t.after(async () => {
    await stopServer(child);
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  const info = await started;
  const gallery = await (await fetch(info.url)).text();
  assert.match(gallery, /<iframe src="\/brandbar\/option-a\/index\.html\?embed=1"/);

  // Embedded HTML must NOT receive live-reload SSE script (prevents HTTP/1.1 connection starvation).
  const embedded = await (await fetch(new URL('/brandbar/option-a/index.html?embed=1', info.url))).text();
  assert.doesNotMatch(embedded, /EventSource\('\/__reload'\)/);

  // Standalone HTML receives live-reload guarded against nested frames.
  const standalone = await (await fetch(new URL('/brandbar/option-a/index.html', info.url))).text();
  assert.match(standalone, /if\(window\.self!==window\.top\)return;/);
  assert.match(standalone, /EventSource\('\/__reload'\)/);

  // Markdown: HTML reader for browsers, raw text/plain for raw query or non-HTML clients.
  const mdBrowser = await fetch(new URL('/brandbar/option-a/DESIGN.md', info.url), {
    headers: { Accept: 'text/html' }
  });
  assert.match(mdBrowser.headers.get('content-type') ?? '', /text\/html/);
  assert.match(await mdBrowser.text(), /← Gallery/);

  const mdRaw = await fetch(new URL('/brandbar/option-a/DESIGN.md?raw=1', info.url), {
    headers: { Accept: 'text/html' }
  });
  assert.match(mdRaw.headers.get('content-type') ?? '', /text\/plain/);
  assert.equal(await mdRaw.text(), '# Brandbar A\n');

  // Symlink pointing outside the workspace must be rejected with 403.
  const outsideFile = path.join(os.tmpdir(), `smtd-outside-${process.pid}.txt`);
  fs.writeFileSync(outsideFile, 'secret');
  t.after(() => fs.rmSync(outsideFile, { force: true }));
  fs.symlinkSync(outsideFile, path.join(workspace, 'escape.txt'));
  const escaped = await fetch(new URL('/escape.txt', info.url));
  assert.equal(escaped.status, 403);
});
