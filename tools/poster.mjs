// Makes the picture of the hero from the demo itself: a screenshot of the real app as the
// demo shows it at its start, at the size of the frame on the home page. So the picture is
// what a visitor gets after 'Start the live demo', and is never older than the demo.
//
//   node build.mjs                         (or: node build.mjs --offline sample-release)
//   node tools/poster.mjs <path of chrome> [--dist]
//
// It serves dist/ on a local port, lets Chrome take the picture of /demo/, and writes
// src/img/demo-poster.webp (with --dist: dist/img/demo-poster.webp, which the deploy uses
// so that the site shows the demo of the release it was built from). It needs Chrome;
// build.mjs does not. When the picture comes out empty it writes nothing and stops, so a
// demo that does not start never replaces a good picture.
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The frame of the home page: the page is 1160 px wide with 24 px at each side, and the
// frame is 16:10. Twice the pixels, for sharp screens. index.html names the same size.
export const POSTER = { width: 1112, height: 695, scale: 2, file: 'img/demo-poster.webp' };

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain' };

function serve(dir) {
  const server = createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (path.endsWith('/') || path.endsWith('\\')) path += 'index.html';
    try {
      const data = await readFile(join(dir, path));
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

async function main() {
  const args = process.argv.slice(2);
  const toDist = args.includes('--dist');
  const chrome = args.find((a) => !a.startsWith('--'));
  if (!chrome) {
    console.error('usage: node tools/poster.mjs <path of chrome> [--dist]');
    process.exit(2);
  }
  const dist = join(ROOT, 'dist');
  const tmp = mkdtempSync(join(tmpdir(), 'fontfu-poster-'));
  const server = await serve(dist);
  // --no-sandbox: Chrome opens only this site's own files from this computer, and the build
  // servers do not allow its sandbox.
  // Not execFileSync: that would stop this process, and with it the server Chrome asks.
  const run = (...flags) =>
    new Promise((done, fail) =>
      execFile(chrome, ['--headless', '--no-sandbox', '--hide-scrollbars', '--disable-gpu', ...flags], { encoding: 'utf8', maxBuffer: 2e8, timeout: 120000 }, (err, stdout) => (err ? fail(new Error(`Chrome stopped: ${err.message.split('\n')[0]}`)) : done(stdout))),
    );
  try {
    const { width, height, scale } = POSTER;
    const png = join(tmp, 'demo.png');
    await run(`--window-size=${width},${height}`, `--force-device-scale-factor=${scale}`, '--virtual-time-budget=15000', `--screenshot=${png}`, `http://127.0.0.1:${server.address().port}/demo/`);

    // Chrome writes PNG only. A second page draws that PNG and hands it back as WebP, with
    // the share of pixels that are not the paper's white, to tell an app from an empty page.
    const page = join(tmp, 'webp.html');
    writeFileSync(
      page,
      `<!doctype html><meta charset="utf-8"><img id="i" src="data:image/png;base64,${readFileSync(png).toString('base64')}"><script>
const i = document.getElementById('i');
function go() {
  const c = document.createElement('canvas');
  c.width = i.naturalWidth; c.height = i.naturalHeight;
  const x = c.getContext('2d');
  x.drawImage(i, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let ink = 0, n = 0;
  for (let p = 0; p < d.length; p += 4 * 97) { n++; if (d[p] + d[p + 1] + d[p + 2] < 600) ink++; }
  const pre = document.createElement('pre');
  pre.textContent = JSON.stringify({ w: c.width, h: c.height, ink: ink / n, webp: c.toDataURL('image/webp', 0.9).split(',')[1] });
  document.body.appendChild(pre);
}
if (i.complete) go(); else i.onload = go;
</script>`,
    );
    const found = /<pre>(\{.*?\})<\/pre>/s.exec(await run('--virtual-time-budget=10000', '--dump-dom', pathToFileURL(page).href));
    if (!found) throw new Error('Chrome did not hand the picture back.');
    const got = JSON.parse(found[1].replaceAll('&quot;', '"'));
    if (got.w !== width * scale || got.h !== height * scale) throw new Error(`The picture is ${got.w} × ${got.h}, not ${width * scale} × ${height * scale}.`);
    if (got.ink < 0.01) throw new Error('The picture of the demo is empty: the demo did not start. Nothing was written.');
    const out = join(toDist ? dist : join(ROOT, 'src'), POSTER.file);
    const data = Buffer.from(got.webp, 'base64');
    writeFileSync(out, data);
    console.log(`${toDist ? 'dist' : 'src'}/${POSTER.file}: ${got.w} × ${got.h}, ${Math.round(data.length / 1024)} KB.`);
  } finally {
    server.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`No picture. ${e.message}`);
    process.exit(1);
  });
}
