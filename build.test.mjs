// node --test
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { BuildError, build, deadLinks, fill, parseSums, readZip, systemOf } from './build.mjs';

const SAMPLE = new URL('./sample-release/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

test('a zip of the release is read: names and contents', async () => {
  const files = readZip(await readFile(join(SAMPLE, 'fontfu-docs.zip')));
  assert.ok(files.has('docs.json'));
  assert.equal(JSON.parse(files.get('docs.json').toString()).pages[0].slug, 'getting-started');
});

test('SHA256SUMS lines become a name → hash map', () => {
  const sums = parseSums(`${'a'.repeat(64)}  one.exe\n${'B'.repeat(64)} *two.dmg\nnot a line\n`);
  assert.equal(sums.get('one.exe'), 'a'.repeat(64));
  assert.equal(sums.get('two.dmg'), 'b'.repeat(64));
  assert.equal(sums.size, 2);
});

test('a release file is put under its system by its name', () => {
  assert.equal(systemOf('font-fu_1.0.0_windows_x64.msi'), 'windows');
  assert.equal(systemOf('font-fu_1.0.0_macos_aarch64.dmg'), 'macos');
  assert.equal(systemOf('font-fu_1.0.0_linux_x86_64.flatpak'), 'linux');
  assert.equal(systemOf('font-fu-sketch-plugin.zip'), 'other');
});

test('a page that uses a value the build does not have stops the build', () => {
  assert.throws(() => fill('<p>{{nope}}</p>', {}), BuildError);
  assert.equal(fill('<p>{{version}}</p>', { version: '1.0.0' }), '<p>1.0.0</p>');
});

test('links inside the site that lead nowhere are found', () => {
  const pages = new Map([['/', '<a href="/docs/">ok</a> <a href="/gone/">no</a> <a href="https://x.y/z">out</a> <img src="/img/a.svg">']]);
  const dead = deadLinks(pages, new Set(['/docs/index.html', '/img/a.svg']));
  assert.deepEqual(dead, ['/ → /gone/']);
});

test('the sample release builds a whole site', async () => {
  const r = await build({ offline: SAMPLE });
  assert.equal(r.version, '1.0.0');
  const dist = new URL('./dist/', import.meta.url);
  const home = await readFile(new URL('index.html', dist), 'utf8');
  assert.match(home, /Version 1\.0\.0 is out/);
  assert.match(home, /releases\/latest\/download\/FontFu-windows-x64\.exe/);
  assert.match(home, /"@type":"SoftwareApplication"/);
  assert.match(home, /<link rel="canonical" href="https:\/\/fontfu\.app\/">/);
  assert.match(home, /MCP server \(Model Context Protocol\)/);
  const map = await readFile(new URL('sitemap.xml', dist), 'utf8');
  assert.match(map, /fontfu\.app\/docs\/activation\//);
  assert.doesNotMatch(map, /404|\/demo\//);
  assert.match(await readFile(new URL('robots.txt', dist), 'utf8'), /Disallow: \/demo\//);
  assert.match(await readFile(new URL('downloads/index.html', dist), 'utf8'), /font-fu_1\.0\.0_linux_x86_64\.flatpak/);
});

test('a release without the demo is not built', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fontfu-site-'));
  try {
    await cp(SAMPLE, dir, { recursive: true });
    await rm(join(dir, 'fontfu-demo.zip'));
    await assert.rejects(build({ offline: dir }), (e) => e instanceof BuildError && /fontfu-demo\.zip/.test(e.message));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
