// How many times Font Fu was downloaded, by system: GitHub's own count of each file of
// each release. Nothing is measured on the website for this, so there is no cookie and no
// banner, and a visitor with a content blocker is counted like any other.
//
//   node tools/downloads.mjs            a table
//   node tools/downloads.mjs --json     the same numbers as JSON
//
// "From the site's buttons" are the files with the fixed names of site.json
// (FontFu-windows-x64.exe and its two siblings). Only the home page and the downloads page
// link to them: the app's updater and the list of every file use the names with a version.
// So that row is the clicks on the download buttons that led to a download.
// "Other installers" are the files with a version in the name: the list on the downloads
// page, the app updating itself, and package managers.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isInternal, systemOf } from '../build.mjs';

const SYSTEMS = ['windows', 'macos', 'linux'];

/** Counts the downloads of GitHub's list of releases. Drafts are left out. */
export function countDownloads(releases, site) {
  const fixed = new Map(Object.entries(site.downloads).map(([os, d]) => [d.file, os]));
  const zero = () => Object.fromEntries(SYSTEMS.map((s) => [s, 0]));
  const rows = [];
  for (const r of releases) {
    if (r.draft) continue;
    const row = { version: r.tag_name, date: (r.published_at ?? '').slice(0, 10), buttons: zero(), other: zero() };
    for (const a of r.assets ?? []) {
      if (fixed.has(a.name)) {
        row.buttons[fixed.get(a.name)] += a.download_count;
        continue;
      }
      if (isInternal(a.name, site)) continue;
      const os = systemOf(a.name);
      if (os !== 'other') row.other[os] += a.download_count;
    }
    rows.push(row);
  }
  const total = { buttons: zero(), other: zero() };
  for (const row of rows) for (const kind of ['buttons', 'other']) for (const s of SYSTEMS) total[kind][s] += row[kind][s];
  return { releases: rows, total };
}

export function table(counts, site) {
  const labels = SYSTEMS.map((s) => site.downloads[s]?.label ?? s);
  const line = (name, n) => name.padEnd(22) + SYSTEMS.map((s) => String(n[s]).padStart(10)).join('') + String(SYSTEMS.reduce((sum, s) => sum + n[s], 0)).padStart(10);
  const head = ''.padEnd(22) + [...labels, 'Total'].map((l) => l.padStart(10)).join('');
  const part = (title, kind) => [title, head, ...counts.releases.map((r) => line(`  ${r.version}  ${r.date}`, r[kind])), line('  all releases', counts.total[kind]), ''];
  return [...part("From the site's buttons", 'buttons'), ...part('Other installers (the list of all files, updates, package managers)', 'other')].join('\n');
}

async function main() {
  const site = JSON.parse(await readFile(new URL('../src/site.json', import.meta.url), 'utf8'));
  const headers = { 'User-Agent': 'fontfu-site-build', Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const releases = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`https://api.github.com/repos/${site.app_repo}/releases?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for the releases of ${site.app_repo}.`);
    const list = await res.json();
    releases.push(...list);
    if (list.length < 100) break;
  }
  const counts = countDownloads(releases, site);
  console.log(process.argv.includes('--json') ? JSON.stringify(counts, null, 2) : table(counts, site));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`No numbers. ${e.message}`);
    process.exit(1);
  });
}
