// Makes src/share/ again: the share picture of the docs pages without its title, and the
// letters for the title. Run it after a change to tools/share-docs.html. It needs Chrome;
// build.mjs does not, it only reads the files made here.
//   node tools/share-docs.mjs <path of chrome>
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const chrome = process.argv[2];
if (!chrome) {
  console.error('usage: node tools/share-docs.mjs <path of chrome>');
  process.exit(2);
}
const page = new URL('./share-docs.html', import.meta.url).href;
const out = (name) => fileURLToPath(new URL(`../src/share/${name}`, import.meta.url));
const run = (...args) =>
  execFileSync(chrome, ['--headless', '--hide-scrollbars', '--virtual-time-budget=5000', ...args], { encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] });

mkdirSync(out(''), { recursive: true });
run('--window-size=1200,630', `--screenshot=${out('docs.png')}`, page);
const found = /<pre>([\w+/=]+)<\/pre>/.exec(run('--dump-dom', `${page}#letters`));
if (!found) throw new Error('Chrome did not write the letters.');
const { png, ...letters } = JSON.parse(Buffer.from(found[1], 'base64').toString('utf8'));
writeFileSync(out('letters.png'), Buffer.from(png, 'base64'));
writeFileSync(out('letters.json'), `${JSON.stringify(letters)}\n`);
console.log(`src/share/: the picture and ${Object.keys(letters.letters).length} letters.`);
