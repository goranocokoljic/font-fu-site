#!/usr/bin/env node
// Builds the Font Fu website into dist/. No dependencies: Node 22 and nothing installed.
//
//   node build.mjs                      from the latest GitHub release of the app
//   node build.mjs --offline <folder>   from files on disk (see sample-release/)
//   node build.mjs … --docs <folder>    the docs from a folder, not from the release:
//                                       what build-web.mjs of the app repository writes
//
// What comes from the release and is never committed here: the demo (fontfu-demo.zip),
// the docs (fontfu-docs.zip), the list of libraries (fontfu-licenses.json), the version,
// the date and the list of downloads. The app's privacy policy (PRIVACY.md) comes from the
// app repository at the tag of that release. Everything else is in src/.
// The build stops with one sentence when something is missing. It never writes a site
// without a demo or with an empty version.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { inflateRawSync } from 'node:zlib';
import { loadShareArt, missingLetters, shareImage } from './share.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');
const MAX_FILE = 25 * 1024 * 1024; // Cloudflare's limit for one static file

export class BuildError extends Error {}
const fail = (msg) => {
  throw new BuildError(msg);
};

// ---------------------------------------------------------------- small helpers

export const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function fill(template, values) {
  return template.replace(/\{\{([a-z_.]+)\}\}/g, (all, key) => {
    if (!(key in values)) fail(`The page uses {{${key}}}, and the build has no value for it.`);
    return values[key];
  });
}

export function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function formatSize(bytes) {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** `SHA256SUMS`: one "<hash>  <name>" per line. */
export function parseSums(text) {
  const sums = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (m) sums.set(m[2].trim(), m[1].toLowerCase());
  }
  return sums;
}

/** A zip's files, by name. Stored and deflated entries only; no zip64, no encryption. */
export function readZip(buf) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) fail('A zip from the release cannot be read (no end record).');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) fail('A zip from the release is in zip64 format, which this build does not read.');
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) fail('A zip from the release cannot be read (bad entry).');
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen).replaceAll('\\', '/');
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    if (name.startsWith('/') || name.split('/').includes('..') || /^[a-z]:/i.test(name)) {
      fail(`A zip from the release holds a file outside its folder: ${name}`);
    }
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + packed);
    if (method === 0) files.set(name, Buffer.from(data));
    else if (method === 8) files.set(name, inflateRawSync(data));
    else fail(`A zip from the release uses a compression this build does not read (${name}).`);
  }
  return files;
}

/** Which system a release file is for, from its name. */
export function systemOf(name) {
  if (/windows|\.msi$|\.exe$/i.test(name)) return 'windows';
  if (/macos|darwin|\.dmg$/i.test(name)) return 'macos';
  if (/linux|\.appimage$|\.flatpak$|\.deb$|\.rpm$/i.test(name)) return 'linux';
  return 'other';
}

/** Files of a release that are not downloads for people. */
export function isInternal(name, site) {
  return (
    /\.sig$|^latest\.json$|^SHA256SUMS$|_licenses\.txt$/i.test(name) ||
    [site.assets.demo, site.assets.docs, site.assets.licenses].includes(name)
  );
}

// ---------------------------------------------------------------- PRIVACY.md → HTML

/** The inside of a line: inline code, bold, [links](…) and <https://…>. The rest is text. */
function inlineMarkdown(text, base) {
  const link = (href, html) => {
    let url;
    try {
      url = new URL(href, base);
    } catch {
      fail(`PRIVACY.md has a link that cannot be read: ${href}`);
    }
    if (!/^https?:$/.test(url.protocol)) fail(`PRIVACY.md has a link that is not a web address: ${href}`);
    return `<a href="${esc(url.href)}">${html}</a>`;
  };
  let out = '';
  let at = 0;
  for (const m of text.matchAll(/`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|<(https?:\/\/[^>\s]+)>/g)) {
    out += esc(text.slice(at, m.index));
    if (m[1] !== undefined) out += `<code>${esc(m[1])}</code>`;
    else if (m[2] !== undefined) out += `<strong>${inlineMarkdown(m[2], base)}</strong>`;
    else if (m[3] !== undefined) out += link(m[4], inlineMarkdown(m[3], base));
    else out += link(m[5], esc(m[5]));
    at = m.index + m[0].length;
  }
  return out + esc(text.slice(at));
}

/**
 * The Markdown that PRIVACY.md of the app uses, as HTML: headings, paragraphs, "-" lists,
 * tables, links, inline code and bold. Headings go one level down, because the page has
 * its own h1. `base` is the address that relative links start from. Other kinds of block
 * stop the build, so that the policy is never shown broken.
 */
export function markdown(source, base) {
  const inline = (s) => inlineMarkdown(s, base);
  const cells = (line) =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      .split(/(?<!\\)\|/)
      .map((c) => inline(c.trim().replaceAll('\\|', '|')));
  const out = [];
  for (const block of source.replace(/\r\n?/g, '\n').split(/\n(?:[ \t]*\n)+|\n(?=#{1,6} )|(?<=^#{1,6} .*)\n/m)) {
    const lines = block.split('\n').filter((l) => l.trim());
    if (!lines.length) continue;
    const heading = /^(#{1,5}) (.+?)(?: #+)?$/.exec(lines[0]);
    if (heading) {
      const level = heading[1].length + 1;
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (lines[0].startsWith('|') && /^[|\s:-]+$/.test(lines[1] ?? '')) {
      const row = (line, tag) => `<tr>${cells(line).map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
      const body = lines.slice(2).map((l) => row(l, 'td')).join('\n');
      out.push(`<div class="table-box"><table><thead>${row(lines[0], 'th')}</thead><tbody>\n${body}\n</tbody></table></div>`);
    } else if (/^(```|~~~|>|!\[|\d+[.)] |\s+[-*+] |[*+] |---|\|)/.test(lines[0]) || lines.some((l) => /^\s+[-*+] /.test(l))) {
      fail(`PRIVACY.md uses a kind of Markdown that this build does not read: ${lines[0].trim()}`);
    } else {
      // Lines before the first "- " are a paragraph; a line that does not start an item continues it.
      const text = [];
      const items = [];
      for (const line of lines) {
        if (line.startsWith('- ')) items.push(line.slice(2).trim());
        else if (items.length) items[items.length - 1] += ` ${line.trim()}`;
        else text.push(line.trim());
      }
      if (text.length) out.push(`<p>${inline(text.join(' '))}</p>`);
      if (items.length) out.push(`<ul>\n${items.map((i) => `<li>${inline(i)}</li>`).join('\n')}\n</ul>`);
    }
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- the release

async function loadRelease(site, offline) {
  if (offline) {
    const dir = resolve(offline);
    const meta = JSON.parse(await readFile(join(dir, 'release.json'), 'utf8').catch(() => fail(`${dir} has no release.json.`)));
    const get = (name) => readFile(join(dir, name)).catch(() => null);
    return { meta, get, source: get };
  }
  const headers = { 'User-Agent': 'fontfu-site-build', Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${site.app_repo}/releases/latest`, { headers });
  if (res.status === 404) fail(`${site.app_repo} has no published release yet, so there is nothing to build the site from.`);
  if (!res.ok) fail(`GitHub answered ${res.status} for the latest release of ${site.app_repo}.`);
  const meta = await res.json();
  const get = async (name) => {
    const asset = meta.assets.find((a) => a.name === name);
    if (!asset) return null;
    const file = await fetch(asset.browser_download_url, { headers: { 'User-Agent': headers['User-Agent'] } });
    if (!file.ok) fail(`GitHub answered ${file.status} for ${name}.`);
    return Buffer.from(await file.arrayBuffer());
  };
  // A file of the app repository itself, as it was at the tag of this release.
  const source = async (name) => {
    const file = await fetch(`https://raw.githubusercontent.com/${site.app_repo}/${encodeURIComponent(meta.tag_name)}/${name}`, {
      headers: { 'User-Agent': headers['User-Agent'] },
    });
    if (file.status === 404) return null;
    if (!file.ok) fail(`GitHub answered ${file.status} for ${name}.`);
    return Buffer.from(await file.arrayBuffer());
  };
  return { meta, get, source };
}

async function need(release, sums, name) {
  const data = await release.get(name);
  if (!data) fail(`The latest release has no ${name}, so the site was not built.`);
  const want = sums.get(name);
  if (!want) fail(`SHA256SUMS of the latest release does not list ${name}.`);
  const have = createHash('sha256').update(data).digest('hex');
  if (have !== want) fail(`${name} does not match its SHA-256 in SHA256SUMS.`);
  return data;
}

// ---------------------------------------------------------------- pages

const ICON =
  '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3v10"/><path d="M5.5 9 10 13.5 14.5 9"/><path d="M4 16.5h12"/></svg>';

/** A system whose download is not offered yet: `"coming_soon": true` at its entry in site.json. */
const offered = (site) => Object.entries(site.downloads).filter(([, d]) => !d.coming_soon);
const comingSoon = (site) => Object.entries(site.downloads).filter(([, d]) => d.coming_soon);
const listOf = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

function downloadButtons(site) {
  const base = `https://github.com/${site.app_repo}/releases/latest/download/`;
  const links = Object.entries(site.downloads)
    .map(([os, d]) =>
      d.coming_soon
        ? // Not a link: there is nothing to download yet. The script still puts it first for a visitor on that system.
          `<span class="btn btn--outline btn--soon" data-os="${os}" data-soon>${esc(d.label)} <small>coming soon</small></span>`
        : `<a class="btn btn--outline" data-os="${os}" href="${base}${encodeURIComponent(d.file)}" aria-label="Download Font Fu for ${esc(d.label)}">${ICON}<span><span class="btn__long">Download for </span>${esc(d.label)}</span></a>`,
    )
    .join('\n');
  const soon = comingSoon(site).map(([, d]) => esc(d.label));
  const note = soon.length
    ? `\n<p class="fine downloads__note">Font Fu for ${listOf(soon)} is waiting for its signature, so that it opens without a warning. <a href="https://github.com/${site.app_repo}/releases">Watch the releases on GitHub</a> to hear when it is out.</p>`
    : '';
  return `<div class="downloads" data-downloads>\n${links}${note}\n</div>`;
}

/**
 * Counting visits, without cookies: Cloudflare Web Analytics. site.json says how it is on:
 *   "visit_counter": { "cloudflare": "automatic" }      Cloudflare adds its script to every page by itself
 *                                                        (its setting for the domain; nothing is added here)
 *   "visit_counter": { "cloudflare_token": "…" }        the build adds the script, with this token
 *   "visit_counter": {}                                  the site counts nothing
 * Returns the line for the head of every page and the paragraphs of the Privacy page, so
 * that the page always says what the site does.
 */
export function visitCounter(site) {
  const { cloudflare: mode = '', cloudflare_token: token = '' } = site.visit_counter ?? {};
  if (mode !== '' && mode !== 'automatic') fail('site.json: visit_counter.cloudflare is "automatic" or is left out.');
  if (mode === 'automatic' && token !== '') fail('site.json: visit_counter has both "automatic" and a token. With both, every visit would be counted twice: keep one.');
  if (mode === '' && token === '') {
    return {
      head: '',
      words: `  <p>The site has no analytics, no cookies, no advertising and no forms. Its pages, fonts and pictures all come from this address; nothing is loaded from another company's servers.</p>`,
    };
  }
  if (token !== '' && !/^[0-9a-f]{32}$/.test(token)) fail('site.json: visit_counter.cloudflare_token is not a Cloudflare Web Analytics token (32 characters, 0-9 and a-f).');
  return {
    head: token === '' ? '' : `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${token}"}'></script>\n`,
    words: [
      `  <p>The site has no cookies, no advertising and no forms, and it does not follow you from page to page or to other sites.</p>`,
      `  <p>It counts visits with Cloudflare Web Analytics, from the company that also hosts the site. One small script from Cloudflare tells it that a page was opened: which page, the page that linked to it, the kind of browser and system, the country, and how fast the page loaded. It stores nothing in your browser and does not recognise you on a later visit. <a href="https://www.cloudflare.com/web-analytics/">Cloudflare describes it here</a>. A content blocker that stops the script changes nothing on the site.</p>`,
      `  <p>That script is the only thing loaded from another address. The pages, fonts and pictures all come from this one, and there is no Google Analytics and no advertising network.</p>`,
    ].join('\n'),
  };
}

function headOf(site, page, extra = '') {
  const url = site.url + page.path;
  const image = site.url + (page.image ?? site.share_image);
  const title = page.path === '/' ? page.title : `${page.title} · ${site.name}`;
  if (!page.title || !page.description) fail(`The page ${page.path} has no title or no description in site.json.`);
  if (page.description.length > 160) fail(`The description of ${page.path} is longer than 160 characters.`);
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(page.description)}">`,
    page.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(site.name)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(page.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    extra,
  ]
    .filter(Boolean)
    .join('\n');
}

function softwareJsonLd(site, version, published) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: site.name,
    description: site.pages['index.html'].description,
    url: site.url + '/',
    applicationCategory: 'DesignApplication',
    operatingSystem: offered(site).map(([, d]) => d.label).join(', '),
    softwareVersion: version,
    datePublished: published.slice(0, 10),
    downloadUrl: site.url + '/downloads/',
    license: 'https://spdx.org/licenses/MIT.html',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;
}

function downloadsPage(site, meta, sums) {
  const groups = { windows: [], macos: [], linux: [], other: [] };
  const fixed = new Set(Object.values(site.downloads).map((d) => d.file));
  const soon = new Set(comingSoon(site).map(([os]) => os));
  for (const a of meta.assets) {
    if (isInternal(a.name, site) || fixed.has(a.name)) continue;
    if (soon.has(systemOf(a.name))) continue; // not offered yet: its files are not listed either
    groups[systemOf(a.name)].push(a);
  }
  const titles = { windows: 'Windows', macos: 'macOS', linux: 'Linux', other: 'Plug-ins and other files' };
  let html = '';
  for (const [key, list] of Object.entries(groups)) {
    if (!list.length) continue;
    const rows = list
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        (a) =>
          `<tr><td><a href="${esc(a.browser_download_url)}">${esc(a.name)}</a><div class="hash">SHA-256 ${esc(sums.get(a.name) ?? 'not listed')}</div></td><td>${formatSize(a.size)}</td></tr>`,
      )
      .join('\n');
    html += `<h2>${titles[key]}</h2>\n<div class="table-box"><table><thead><tr><th>File</th><th>Size</th></tr></thead><tbody>\n${rows}\n</tbody></table></div>\n`;
  }
  return html;
}

function licencePage(own, libraries, demoFonts) {
  const item = (name, note, text) =>
    `<details data-name="${esc(name.toLowerCase())}"><summary>${esc(name)}<small>${esc(note)}</small></summary><pre>${esc(text)}</pre></details>`;
  const libs = libraries
    .map((l) => item(`${l.name}${l.version ? ` ${l.version}` : ''}`, l.license ?? l.licence ?? '', l.text ?? ''))
    .join('\n');
  const fonts = demoFonts.map((f) => item(f.family, f.licence ?? f.license ?? '', f.text ?? '')).join('\n');
  return { own_mit: esc(own.mit), own_apache: esc(own.apache), libraries: libs, library_count: String(libraries.length), demo_fonts: fonts };
}

async function folderFiles(dir) {
  const files = new Map();
  for (const name of await walk(dir)) files.set(name.slice(1), await readFile(join(dir, name)));
  return files;
}

/**
 * The h2 headings of a docs page: those docs.json lists, otherwise those in the page's
 * HTML. A heading without an id gets one, so that the list can link to it.
 */
export function pageHeadings(html, listed) {
  if (listed?.length) return { html, headings: listed };
  const used = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const headings = [];
  const out = html.replace(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g, (all, attrs, inner) => {
    // The text stays as HTML text (&amp; and the like), without tags.
    const label = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    let id = /\sid="([^"]+)"/.exec(attrs)?.[1];
    const found = id !== undefined;
    if (!found) {
      const slug = label.replace(/&[a-z0-9#]+;/gi, ' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'part';
      id = slug;
      for (let n = 2; used.has(id); n++) id = `${slug}-${n}`;
      used.add(id);
    }
    headings.push({ id, html: label });
    return found ? all : `<h2 id="${id}"${attrs}>${inner}</h2>`;
  });
  return { html: out, headings };
}

/** 'On this page', put right under the h1 of the page. */
function withContents(html, listed) {
  const page = pageHeadings(html, listed);
  if (!page.headings.length) return page.html;
  const links = page.headings.map((h) => `<li><a href="#${esc(h.id)}">${h.html ?? esc(h.text)}</a></li>`).join('\n');
  const toc = `<nav class="docs__toc" aria-labelledby="on-this-page"><p id="on-this-page">On this page</p>\n<ul>\n${links}\n</ul></nav>`;
  const at = page.html.indexOf('</h1>');
  return at < 0 ? `${toc}\n${page.html}` : `${page.html.slice(0, at + 5)}\n${toc}${page.html.slice(at + 5)}`;
}

/**
 * The docs: a home page at /docs/ and one page at /docs/<slug>/ for every page of
 * docs.json, which lists `groups` (title, pages) and `pages` (slug, title, description,
 * file, headings). Written by scripts/docs/build-web.mjs of the app repository.
 */
export function docsPages(docs, version) {
  const index = JSON.parse(docs.get('docs.json')?.toString('utf8') ?? fail('The docs have no docs.json.'));
  if (!index.pages?.length) fail('docs.json lists no pages.');
  const bySlug = new Map(index.pages.map((p) => [p.slug, p]));
  const groups = index.groups?.length ? index.groups : [{ title: 'Docs', pages: index.pages.map((p) => p.slug) }];
  const order = groups.flatMap((g) => g.pages).map((slug) => bySlug.get(slug) ?? fail(`docs.json has a group with the page ${slug}, which it does not list.`));
  const url = (p) => `/docs/${p.slug}/`;
  const nav = (current) =>
    groups
      .map((g) => {
        const links = g.pages
          .map((slug) => {
            const p = bySlug.get(slug);
            return `<a href="${url(p)}"${p === current ? ' aria-current="page"' : ''}>${esc(p.title)}</a>`;
          })
          .join('\n');
        return `<p class="docs__label">${esc(g.title)}</p>\n${links}`;
      })
      .join('\n');

  const home = groups
    .map(
      (g) =>
        `<h2>${esc(g.title)}</h2>\n<div class="docs-home">${g.pages
          .map((slug) => bySlug.get(slug))
          .map((p) => `<a href="${url(p)}"><b>${esc(p.title)}</b><span>${esc(p.description ?? '')}</span></a>`)
          .join('\n')}</div>`,
    )
    .join('\n');
  const pages = [
    {
      path: '/docs/',
      image: '/img/docs.png',
      title: 'Docs',
      description: 'How to install Font Fu, set it up and use it: every page of the Font Fu documentation.',
      content: `<div class="wrap plain"><h1>Docs</h1><p>Everything about Font Fu ${esc(version)}, from the installer to the command line. New here? Start with <a href="${url(order[0])}">${esc(order[0].title)}</a>.</p>\n${home}</div>`,
    },
  ];
  order.forEach((p, i) => {
    const body = docs.get(p.file)?.toString('utf8') ?? fail(`The docs have no ${p.file}, which docs.json lists.`);
    const prev = i > 0 ? `<a href="${url(order[i - 1])}">← ${esc(order[i - 1].title)}</a>` : '<span></span>';
    const next = i < order.length - 1 ? `<a href="${url(order[i + 1])}">${esc(order[i + 1].title)} →</a>` : '<span></span>';
    pages.push({
      path: url(p),
      image: `/img/docs/${p.slug}.png`,
      title: p.title,
      description: p.description || `${p.title}: how it works in Font Fu, the free font manager for Windows, macOS and Linux.`,
      content: `<div class="wrap plain"><div class="docs"><nav class="docs__nav" aria-label="Docs">\n<a href="/docs/">All docs</a>\n${nav(p)}\n</nav><article class="docs__body">\n${withContents(body, p.headings)}\n<p class="fine">These pages describe Font Fu ${esc(version)}.</p><div class="docs__pager">${prev}${next}</div></article></div></div>`,
    });
  });
  return pages;
}

// ---------------------------------------------------------------- checks

async function walk(dir, base = dir, out = []) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, base, out);
    else out.push(p.slice(base.length).replaceAll('\\', '/'));
  }
  return out;
}

/** Links inside the site that lead nowhere. `pages` maps a path to its HTML. */
export function deadLinks(pages, files) {
  const has = (p) => files.has(p) || files.has(`${p.replace(/\/$/, '')}/index.html`) || files.has(`${p}index.html`);
  const dead = [];
  for (const [page, html] of pages) {
    for (const m of html.matchAll(/(?:href|src)="(\/[^"#?]*)(?:[#?][^"]*)?"/g)) {
      const target = decodeURIComponent(m[1]);
      if (target !== '/' && !has(target)) dead.push(`${page} → ${target}`);
    }
  }
  return dead;
}

// ---------------------------------------------------------------- the date of a page

/**
 * The day of the last commit that changed a file, from git. Null when git cannot say:
 * no git, a file not committed yet, or a clone without its history (the date of the file
 * itself is no help there, it is the day of the clone).
 */
async function committed(file) {
  const git = async (...args) => (await promisify(execFile)('git', args, { cwd: ROOT })).stdout.trim();
  try {
    if ((await git('rev-parse', '--is-shallow-repository')) !== 'false') return null;
    return (await git('log', '-1', '--format=%cI', '--', file)) || null;
  } catch {
    return null;
  }
}

/**
 * The day a page last changed: its own words or the release whose version it shows,
 * whichever is later. Null when the first is not known.
 */
export function lastChange(commit, published) {
  if (!commit) return null;
  return new Date(Math.max(new Date(commit), new Date(published))).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- the build

export async function build({ offline, docs: docsDir, comingSoon: soonSystems, visitCounter: visitCounterSetting } = {}) {
  const site = JSON.parse(await readFile(join(SRC, 'site.json'), 'utf8'));
  // The tests say which systems are coming soon; otherwise site.json does.
  if (soonSystems) for (const [os, d] of Object.entries(site.downloads)) d.coming_soon = soonSystems.includes(os);
  if (visitCounterSetting !== undefined) site.visit_counter = visitCounterSetting; // the tests
  const release = await loadRelease(site, offline);
  const { meta } = release;
  const version = String(meta.tag_name ?? '').replace(/^v/, '');
  if (!version) fail('The latest release has no version (tag name).');
  const published = meta.published_at ?? fail('The latest release has no date.');

  const sumsFile = await release.get('SHA256SUMS');
  if (!sumsFile) fail('The latest release has no SHA256SUMS, so its files cannot be checked.');
  const sums = parseSums(sumsFile.toString('utf8'));
  for (const d of Object.values(site.downloads)) {
    if (d.coming_soon) continue; // no button points at it
    if (!meta.assets.some((a) => a.name === d.file)) fail(`The latest release has no ${d.file}, which the download buttons point at.`);
  }
  const demo = readZip(await need(release, sums, site.assets.demo));
  const docs = docsDir ? await folderFiles(resolve(docsDir)) : readZip(await need(release, sums, site.assets.docs));
  const libraries = JSON.parse((await need(release, sums, site.assets.licenses)).toString('utf8'));
  if (!demo.has('index.html')) fail(`${site.assets.demo} has no index.html.`);
  const repoUrl = `https://github.com/${site.app_repo}`;
  const policy = (await release.source('PRIVACY.md'))?.toString('utf8') ?? '';
  if (!policy.trim()) fail(`The app repository has no PRIVACY.md at ${meta.tag_name}, so the site was not built.`);
  const privacy = markdown(policy, `${repoUrl}/blob/${encodeURIComponent(meta.tag_name)}/PRIVACY.md`);
  const own = {
    mit: (await readFile(join(SRC, 'legal', 'LICENSE-MIT'), 'utf8')).trim(),
    apache: (await readFile(join(SRC, 'legal', 'LICENSE-APACHE'), 'utf8')).trim(),
  };
  const demoFonts = demo.has('licenses.json') ? JSON.parse(demo.get('licenses.json').toString('utf8')) : [];

  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  for (const dir of ['css', 'js', 'img', 'fonts']) await cp(join(SRC, dir), join(DIST, dir), { recursive: true });
  await cp(join(SRC, 'root'), DIST, { recursive: true }); // favicon, icons, manifest: served from /
  for (const [name, data] of demo) {
    const to = join(DIST, 'demo', name);
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, data);
  }

  const layout = await readFile(join(SRC, '_layout.html'), 'utf8');
  const counter = visitCounter(site);
  const shared = {
    version: esc(version),
    date: formatDate(published),
    repo_url: repoUrl,
    release_url: esc(meta.html_url ?? `${repoUrl}/releases/latest`),
    releases_url: `${repoUrl}/releases`,
    downloads: downloadButtons(site),
    download_list: downloadsPage(site, meta, sums),
    app_privacy: privacy,
    visit_counter: counter.head,
    site_counting: counter.words,
    year: String(new Date(published).getUTCFullYear()),
    ...licencePage(own, libraries, demoFonts),
  };

  const out = new Map(); // path of the page → its HTML
  const lastmod = new Map();
  const emit = (page, content, extraHead = '') => {
    const html = fill(layout, { ...shared, head: headOf(site, page, extraHead), content, body_class: page.path === '/' ? 'home' : 'inner' });
    out.set(page.path, html);
  };
  for (const [file, page] of Object.entries(site.pages)) {
    const content = fill(await readFile(join(SRC, file), 'utf8'), shared);
    emit(page, content, file === 'index.html' ? softwareJsonLd(site, version, published) : '');
    lastmod.set(page.path, lastChange(await committed(join(SRC, file)), published));
  }
  // The pictures of the docs (`img/…` in the docs folder or zip) are served from /docs/img/.
  for (const [name, data] of docs) {
    if (!name.startsWith('img/')) continue;
    const to = join(DIST, 'docs', name);
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, data);
  }
  // Every docs page has its own share picture: one design, with the page's title on it.
  const art = await loadShareArt(join(SRC, 'share'));
  for (const page of docsPages(docs, version)) {
    const missing = missingLetters(art, page.title);
    if (missing.length) fail(`The share image of ${page.path} cannot show "${missing.join('')}" of the title (see tools/share-docs.html).`);
    await mkdir(dirname(join(DIST, page.image)), { recursive: true });
    await writeFile(join(DIST, page.image), shareImage(art, page.title));
    emit(page, page.content);
    lastmod.set(page.path, published.slice(0, 10));
  }

  for (const [path, html] of out) {
    const file = path === '/404.html' ? join(DIST, '404.html') : join(DIST, path, 'index.html');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, html);
  }

  const indexed = [...out.keys()].filter((p) => p !== '/404.html' && !Object.values(site.pages).find((x) => x.path === p)?.noindex);
  await writeFile(
    join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed
      .map((p) => `  <url><loc>${site.url}${p}</loc>${lastmod.get(p) ? `<lastmod>${lastmod.get(p)}</lastmod>` : ''}</url>`)
      .join('\n')}\n</urlset>\n`,
  );
  await writeFile(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /demo/\n\nSitemap: ${site.url}/sitemap.xml\n`);
  await writeFile(join(DIST, '_headers'), '/demo/*\n  X-Robots-Tag: noindex\n/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n');

  const files = new Set(await walk(DIST));
  for (const [path, html] of out) {
    const image = /<meta property="og:image" content="([^"]+)">/.exec(html)?.[1].slice(site.url.length);
    if (!files.has(image)) fail(`The share image ${image} of ${path} is missing (see tools/share.html).`);
  }
  const dead = deadLinks(out, files);
  if (dead.length) fail(`Links inside the site that lead nowhere:\n  ${dead.join('\n  ')}`);
  for (const f of files) {
    const size = (await stat(join(DIST, f))).size;
    if (size > MAX_FILE) fail(`${f} is ${formatSize(size)}, over the 25 MB that the host takes for one file.`);
  }
  return { version, pages: out.size, files: files.size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
  };
  try {
    const r = await build({ offline: arg('--offline'), docs: arg('--docs') });
    console.log(`Built Font Fu ${r.version}: ${r.pages} pages, ${r.files} files in dist/.`);
  } catch (e) {
    if (!(e instanceof BuildError)) throw e;
    console.error(`Not built. ${e.message}`);
    process.exit(1);
  }
}
