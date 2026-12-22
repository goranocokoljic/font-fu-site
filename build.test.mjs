// node --test
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BuildError, build, visitCounter, deadLinks, fill, lastChange, markdown, pageHeadings, parseSums, readZip, systemOf } from './build.mjs';
import { countDownloads, table } from './tools/downloads.mjs';
import { POSTER } from './tools/poster.mjs';
import { loadShareArt, missingLetters, readPng, shareImage, titleLines, writePng } from './share.mjs';

const SAMPLE = new URL('./sample-release/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

test('a zip of the release is read: names and contents', async () => {
  const files = readZip(await readFile(join(SAMPLE, 'fontfu-docs.zip')));
  assert.ok(files.has('docs.json'));
  assert.equal(JSON.parse(files.get('docs.json').toString()).pages[0].slug, 'install');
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

test('a page changed with its own words or with the release, whichever is later', () => {
  assert.equal(lastChange('2026-12-15T10:00:00+01:00', '2026-12-11T12:00:00Z'), '2026-12-15');
  assert.equal(lastChange('2026-12-01T10:00:00Z', '2026-12-11T12:00:00Z'), '2026-12-11');
  assert.equal(lastChange(null, '2026-12-11T12:00:00Z'), null);
});

test('the sample release builds a whole site', async () => {
  const r = await build({ offline: SAMPLE, comingSoon: [] }); // every system offered
  assert.equal(r.version, '1.0.0');
  const dist = new URL('./dist/', import.meta.url);
  const home = await readFile(new URL('index.html', dist), 'utf8');
  assert.match(home, /Version 1\.0\.0 is out/);
  assert.match(home, /releases\/latest\/download\/FontFu-windows-x64\.exe/);
  const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(home)[1]);
  assert.equal(data['@type'], 'SoftwareApplication');
  assert.equal(data.name, 'Font Fu');
  assert.equal(data.operatingSystem, 'Windows, macOS, Linux');
  assert.equal(data.applicationCategory, 'DesignApplication');
  assert.equal(data.offers.price, '0');
  assert.equal(data.softwareVersion, '1.0.0');
  assert.equal(data.datePublished, '2026-12-11');
  assert.equal(data.downloadUrl, 'https://fontfu.app/downloads/');
  assert.ok(data.license);
  assert.match(home, /<link rel="canonical" href="https:\/\/fontfu\.app\/">/);
  // The words people search for are in the text, not only in the pictures (aria-hidden).
  const words = home.replace(/<head>[\s\S]*?<\/head>/, '').replace(/<div class="(?:row__vis|card app|panel|mini)[^>]*aria-hidden="true">[\s\S]*?(?=<h3>|<button|<a |<\/section>)/g, ' ').replace(/<[^>]+>/g, '').toLowerCase();
  assert.ok(!words.includes('sphinx of black quartz'), 'the pictures are left out');
  for (const w of ['font manager', 'windows', 'macos', 'linux', 'free', 'open source', 'activate fonts', 'duplicates', 'google fonts', 'language support', 'variable fonts', 'command line', 'mcp server (model context protocol)']) {
    assert.ok(words.includes(w), `the home page does not say "${w}"`);
  }
  // The demo's start is a link, so it works without scripts; the script needs the other two.
  assert.match(home, /<a [^>]*href="\/demo\/" data-demo-start>/);
  // The demo opens in a window over the page; the window is empty until then.
  assert.match(home, /<dialog class="demo-window" data-demo-window aria-label="Font Fu, live demo">/);
  assert.match(home, /<button type="button" class="demo-window__close" data-demo-leave>Close /);
  assert.match(home, /<div class="demo-window__app" data-demo-app><\/div>/);
  assert.doesNotMatch(home, /<iframe/);
  // The picture of the hero is the demo itself (tools/poster.mjs), at the size that tool makes.
  const poster = /<img class="card demo__poster" src="\/img\/demo-poster\.webp" width="(\d+)" height="(\d+)" alt="[^"]+"/.exec(home);
  assert.ok(poster, 'the hero shows the picture of the demo');
  assert.deepEqual([Number(poster[1]), Number(poster[2])], [POSTER.width * POSTER.scale, POSTER.height * POSTER.scale]);
  const webp = await readFile(new URL(POSTER.file, dist));
  assert.equal(webp.subarray(0, 4).toString('latin1') + webp.subarray(8, 12).toString('latin1'), 'RIFFWEBP');
  assert.doesNotMatch(home, /coming soon/);
  assert.match(home, /MCP server \(Model Context Protocol\)/);
  const map = await readFile(new URL('sitemap.xml', dist), 'utf8');
  assert.match(map, /fontfu\.app\/docs\/activation\//);
  assert.match(map, /fontfu\.app\/docs\/<\/loc>/);
  const doc = await readFile(new URL('docs/install/index.html', dist), 'utf8');
  assert.match(doc, /<p class="docs__label">Start<\/p>/);
  assert.match(doc, /aria-current="page">Install Font Fu<\/a>/);
  assert.match(doc, /<\/h1>\n<nav class="docs__toc"[^>]*><p id="on-this-page">On this page<\/p>\n<ul>\n<li><a href="#windows">Windows<\/a><\/li>\n<\/ul><\/nav>/);
  // docs.json lists no headings for this page: they are read from its HTML, h2 only.
  const start = await readFile(new URL('docs/first-start/index.html', dist), 'utf8');
  assert.match(start, /<li><a href="#your-fonts">Where are your fonts\?<\/a><\/li>\n<li><a href="#catalogs-the-fm-command">Catalogs &amp; the fm command<\/a><\/li>\n<\/ul>/);
  assert.match(start, /<h2 id="catalogs-the-fm-command">Catalogs &amp; the <code>fm<\/code> command<\/h2>/);
  assert.doesNotMatch(await readFile(new URL('docs/activation/index.html', dist), 'utf8'), /On this page/);
  assert.match(await readFile(new URL('docs/index.html', dist), 'utf8'), /<h2>Using fonts<\/h2>/);
  const privacy = await readFile(new URL('privacy/index.html', dist), 'utf8');
  assert.match(privacy, /<h2>Font Fu privacy policy<\/h2>/);
  assert.match(privacy, /policy of Font Fu 1\.0\.0\. The newest text is <a href="https:\/\/github\.com\/goranocokoljic\/font-fu\/blob\/main\/PRIVACY\.md">/);
  assert.doesNotMatch(privacy, /Telemetry/);
  assert.match(home, /og:image" content="https:\/\/fontfu\.app\/img\/share\.png"/);
  assert.match(doc, /og:image" content="https:\/\/fontfu\.app\/img\/docs\/install\.png"/);
  const pictures = await Promise.all(['img/docs.png', 'img/docs/install.png', 'img/docs/activation.png'].map((f) => readFile(new URL(f, dist))));
  for (const picture of pictures) {
    const { width, height } = readPng(picture);
    assert.deepEqual([width, height], [1200, 630]);
    assert.ok(picture.length < 300 * 1024);
  }
  assert.ok(!pictures[1].equals(pictures[2]), 'each page has its own title on the picture');
  assert.doesNotMatch(map, /404|\/demo\//);
  assert.match(await readFile(new URL('robots.txt', dist), 'utf8'), /Disallow: \/demo\//);
  const downloads = await readFile(new URL('downloads/index.html', dist), 'utf8');
  assert.match(downloads, /font-fu_1\.0\.0_linux_x86_64\.flatpak/);
  assert.match(downloads, /collects no data about you: see <a href="\/privacy\/">/);
});

test('the docs can come from a folder in place of the release', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fontfu-docs-'));
  try {
    await writeFile(join(dir, 'docs.json'), JSON.stringify({ pages: [{ slug: 'only', title: 'Only page', file: 'only.html' }] }));
    const { mkdir } = await import('node:fs/promises');
    await mkdir(join(dir, 'img'));
    await writeFile(join(dir, 'img', 'one.webp'), 'picture');
    await writeFile(join(dir, 'only.html'), '<h1>Only page</h1><p>From a folder.</p><figure><img src="/docs/img/one.webp" alt="One"></figure>');
    const r = await build({ offline: SAMPLE, docs: dir });
    assert.equal(r.version, '1.0.0');
    assert.match(await readFile(new URL('./dist/docs/only/index.html', import.meta.url), 'utf8'), /From a folder\./);
    assert.equal(await readFile(new URL('./dist/docs/img/one.webp', import.meta.url), 'utf8'), 'picture');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('headings without an id get one that the page does not use yet', () => {
  const { html, headings } = pageHeadings('<h1 id="linux">Linux</h1><h2>Linux</h2><h2 class="x">Linux</h2>');
  assert.deepEqual(headings.map((h) => h.id), ['linux-2', 'linux-3']);
  assert.match(html, /<h2 id="linux-3" class="x">/);
});

test('a system that is coming soon has no download: not on the buttons, not in the list', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fontfu-site-'));
  try {
    await cp(SAMPLE, dir, { recursive: true });
    await rm(join(dir, 'FontFu-macos.dmg')); // the release need not carry it
    await build({ offline: dir, comingSoon: ['macos'] });
    const dist = new URL('./dist/', import.meta.url);
    const home = await readFile(new URL('index.html', dist), 'utf8');
    assert.match(home, /<span class="btn btn--outline btn--soon" data-os="macos" data-soon>macOS <small>coming soon<\/small><\/span>/);
    assert.match(home, /Font Fu for macOS is waiting for its signature/);
    assert.match(home, /releases\/latest\/download\/FontFu-windows-x64\.exe/);
    assert.match(home, /releases\/latest\/download\/FontFu-linux-x86_64\.AppImage/);
    const all = await readFile(new URL('downloads/index.html', dist), 'utf8');
    for (const page of [home, all]) assert.doesNotMatch(page, /\.dmg/, 'no page links a macOS file');
    assert.doesNotMatch(all, /<h2>macOS<\/h2>/);
    assert.match(all, /<h2>Windows<\/h2>/);
    const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(home)[1]);
    assert.equal(data.operatingSystem, 'Windows, Linux');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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

const BASE = 'https://github.com/o/r/blob/v1/PRIVACY.md';

test('PRIVACY.md to HTML: headings go one level down, wrapped lines are one paragraph', () => {
  assert.equal(markdown('# Title\r\n\r\nOne\r\ntwo.\r\n\r\n## Part\r\nText.', BASE), '<h2>Title</h2>\n<p>One two.</p>\n<h3>Part</h3>\n<p>Text.</p>');
});

test('PRIVACY.md to HTML: lists, also right under a paragraph and with wrapped items', () => {
  assert.equal(markdown('Two things:\n- **One.** First\n  item\n- two', BASE), '<p>Two things:</p>\n<ul>\n<li><strong>One.</strong> First item</li>\n<li>two</li>\n</ul>');
});

test('PRIVACY.md to HTML: links, inline code and bold; the rest is escaped', () => {
  assert.equal(markdown('See [the `x`](LICENSE) & <https://a.b/c?d=1&e=2>.', BASE), '<p>See <a href="https://github.com/o/r/blob/v1/LICENSE">the <code>x</code></a> &amp; <a href="https://a.b/c?d=1&amp;e=2">https://a.b/c?d=1&amp;e=2</a>.</p>');
  assert.equal(markdown('`**a** <b>` and **b `c`** <script>', BASE), '<p><code>**a** &lt;b&gt;</code> and <strong>b <code>c</code></strong> &lt;script&gt;</p>');
});

test('PRIVACY.md to HTML: tables', () => {
  const html = markdown('| A | B |\n|---|:--|\n| `~/x` | **y** |', BASE);
  assert.match(html, /<thead><tr><th>A<\/th><th>B<\/th><\/tr><\/thead>/);
  assert.match(html, /<tr><td><code>~\/x<\/code><\/td><td><strong>y<\/strong><\/td><\/tr>/);
});

test('PRIVACY.md to HTML: what the converter does not read stops the build', () => {
  for (const bad of ['```\ncode\n```', '1. one', '- a\n  - b', '> quote', '[x](javascript:alert)']) {
    assert.throws(() => markdown(bad, BASE), BuildError, bad);
  }
});

test('a release without PRIVACY.md is not built', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fontfu-site-'));
  try {
    await cp(SAMPLE, dir, { recursive: true });
    await rm(join(dir, 'PRIVACY.md'));
    await assert.rejects(build({ offline: dir }), (e) => e instanceof BuildError && e.message === 'The app repository has no PRIVACY.md at v1.0.0, so the site was not built.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('online, the files come from the latest release and PRIVACY.md from its tag', async (t) => {
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (address) => {
    const url = String(address);
    asked.push(url);
    const name = url.endsWith('/releases/latest') ? 'release.json' : url.split('/').pop();
    return new Response(await readFile(join(SAMPLE, name)));
  });
  const r = await build();
  assert.equal(r.version, '1.0.0');
  assert.ok(asked.includes('https://api.github.com/repos/goranocokoljic/font-fu/releases/latest'));
  assert.ok(asked.includes('https://github.com/goranocokoljic/font-fu/releases/download/v1.0.0/fontfu-demo.zip'));
  assert.ok(asked.includes('https://raw.githubusercontent.com/goranocokoljic/font-fu/v1.0.0/PRIVACY.md'));
});

test('a PNG that is written reads back the same', () => {
  const data = Buffer.from(Array.from({ length: 4 * 3 * 3 }, (_, i) => (i * 37) % 256));
  const back = readPng(writePng({ width: 4, height: 3, data }));
  assert.deepEqual([back.width, back.height, back.channels], [4, 3, 3]);
  assert.ok(back.data.equals(data));
});

test('the title on a share picture breaks into lines, and a very long one is cut', async () => {
  const art = await loadShareArt(fileURLToPath(new URL('./src/share/', import.meta.url)));
  assert.deepEqual(titleLines(art, 'Docs'), ['Docs']);
  assert.deepEqual(titleLines(art, 'Plugins for Adobe apps'), ['Plugins for Adobe', 'apps']);
  const long = titleLines(art, 'A title that goes on and on and on, far longer than any page of the docs will ever need');
  assert.equal(long.length, 3);
  assert.match(long[2], /…$/);
  assert.match(titleLines(art, 'W'.repeat(60))[0], /^W+…$/);
  assert.ok(shareImage(art, 'W'.repeat(60)).length > 0);
  assert.deepEqual(missingLetters(art, 'Fonts 漢字'), ['漢', '字']);
});

test('the visit counter: off, added by the build with a token, or added by Cloudflare; Privacy says which', async () => {
  const dist = new URL('./dist/', import.meta.url);
  await build({ offline: SAMPLE, visitCounter: {} });
  for (const page of ['index.html', 'privacy/index.html', 'docs/index.html']) {
    assert.doesNotMatch(await readFile(new URL(page, dist), 'utf8'), /cloudflareinsights|googletagmanager|google-analytics/);
  }
  assert.match(await readFile(new URL('privacy/index.html', dist), 'utf8'), /The site has no analytics, no cookies/);

  const token = '0123456789abcdef0123456789abcdef';
  await build({ offline: SAMPLE, visitCounter: { cloudflare_token: token } });
  const pages = ['index.html', 'downloads/index.html', 'privacy/index.html', 'licence/index.html', 'docs/index.html', '404.html'];
  for (const page of pages) {
    const html = await readFile(new URL(page, dist), 'utf8');
    assert.equal(html.split(`<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${token}"}'></script>`).length, 2, `${page} carries the counter once`);
    // The counter is the only thing a page loads from another address.
    const outside = [...html.matchAll(/<(?:script|img|link|iframe)\b[^>]*?(?:src|href)="(https?:\/\/[^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('https://fontfu.app'));
    assert.deepEqual(outside, ['https://static.cloudflareinsights.com/beacon.min.js'], page);
  }
  const privacy = await readFile(new URL('privacy/index.html', dist), 'utf8');
  assert.match(privacy, /counts visits with Cloudflare Web Analytics/);
  assert.doesNotMatch(privacy, /has no analytics/);
  // The demo is the app's own build: the site adds nothing to it.
  assert.doesNotMatch(await readFile(new URL('demo/index.html', dist), 'utf8'), /cloudflareinsights/);

  // Automatic: Cloudflare adds the script by itself, so the build adds none, and Privacy still says what is counted.
  await build({ offline: SAMPLE, visitCounter: { cloudflare: 'automatic' } });
  assert.doesNotMatch(await readFile(new URL('index.html', dist), 'utf8'), /cloudflareinsights/);
  assert.match(await readFile(new URL('privacy/index.html', dist), 'utf8'), /counts visits with Cloudflare Web Analytics/);
  assert.throws(() => visitCounter({ visit_counter: { cloudflare: 'automatic', cloudflare_token: token } }), (e) => e instanceof BuildError && /counted twice/.test(e.message));

  assert.throws(() => visitCounter({ visit_counter: { cloudflare_token: 'G-ABC123' } }), (e) => e instanceof BuildError && /not a Cloudflare Web Analytics token/.test(e.message));
  await build({ offline: SAMPLE }); // leave dist/ as site.json says
});

test("downloads by system: the site's buttons apart from the other installers, drafts and inner files left out", async () => {
  const site = JSON.parse(await readFile(new URL('./src/site.json', import.meta.url), 'utf8'));
  const asset = (name, download_count) => ({ name, download_count });
  const releases = [
    {
      tag_name: 'v1.0.1',
      published_at: '2026-12-20T10:00:00Z',
      assets: [asset('FontFu-windows-x64.exe', 40), asset('FontFu-linux-x86_64.AppImage', 7), asset('font-fu_1.0.1_windows_x64.exe', 300), asset('font-fu_1.0.1_windows_x64.exe.sig', 300), asset('latest.json', 900), asset('fontfu-demo.zip', 3)],
    },
    {
      tag_name: 'v1.0.0',
      published_at: '2026-12-17T20:00:00Z',
      assets: [asset('FontFu-windows-x64.exe', 100), asset('FontFu-macos.dmg', 9), asset('FontFu-linux-x86_64.AppImage', 20), asset('font-fu_1.0.0_windows_x64.msi', 5), asset('font-fu_1.0.0_linux_x86_64.flatpak', 4), asset('SHA256SUMS', 50)],
    },
    { tag_name: 'v1.1.0', draft: true, assets: [asset('FontFu-windows-x64.exe', 999)] },
  ];
  const counts = countDownloads(releases, site);
  assert.deepEqual(counts.total.buttons, { windows: 140, macos: 9, linux: 27 });
  assert.deepEqual(counts.total.other, { windows: 305, macos: 0, linux: 4 });
  assert.deepEqual(counts.releases.map((r) => [r.version, r.date, r.buttons.windows]), [['v1.0.1', '2026-12-20', 40], ['v1.0.0', '2026-12-17', 100]]);
  const text = table(counts, site);
  assert.match(text, /From the site's buttons\n\s+Windows\s+macOS\s+Linux\s+Total/);
  assert.match(text, /all releases\s+140\s+9\s+27\s+176/);
});
