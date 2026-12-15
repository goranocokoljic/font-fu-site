// The share picture of a docs page: the picture of src/share/ with the title of the page
// written on it. No dependencies: it reads and writes PNG files with node:zlib, and sets the
// title from pictures of the letters (made once by tools/share-docs.mjs).

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** An 8-bit RGB or RGBA PNG, not interlaced: what Chrome writes. */
export function readPng(buf) {
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG file');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const channels = { 2: 3, 6: 4 }[buf[25]];
  if (buf[24] !== 8 || !channels || buf[28] !== 0) throw new Error('a kind of PNG that share.mjs does not read');
  const parts = [];
  for (let at = 8; at < buf.length; at += 12 + buf.readUInt32BE(at)) {
    if (buf.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(buf.subarray(at + 8, at + 8 + buf.readUInt32BE(at)));
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? data[row + x - channels] : 0;
      const up = y ? data[row + x - stride] : 0;
      const corner = y && x >= channels ? data[row + x - stride - channels] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      data[row + x] = raw[y * (stride + 1) + 1 + x] + add;
    }
  }
  return { width, height, channels, data };
}

/** An RGB picture as a PNG file. */
export function writePng({ width, height, data }) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 2; // each row as its difference from the row above
    for (let x = 0; x < stride; x++) raw[y * (stride + 1) + 1 + x] = data[y * stride + x] - (y ? data[(y - 1) * stride + x] : 0);
  }
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'latin1');
    body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

export async function loadShareArt(dir) {
  const [base, letters, set] = await Promise.all([readFile(join(dir, 'docs.png')), readFile(join(dir, 'letters.png')), readFile(join(dir, 'letters.json'), 'utf8')]);
  return { base: readPng(base), sheet: readPng(letters), ...JSON.parse(set) };
}

const LEFT = 72;
const FIRST_LINE = 284; // the baseline of the first line
const LINE = 84;
const MAX_WIDTH = 700;
const MAX_LINES = 3;
const INK = [0x17, 0x15, 0x1a];

/** The characters of a title that the letters of src/share/ do not have. */
export const missingLetters = (art, title) => [...new Set(title)].filter((c) => !art.letters[c]);

function widthOf(art, text) {
  const chars = [...text];
  return chars.reduce((w, c, i) => w + art.letters[c].advance + (art.kern[c + chars[i + 1]] ?? 0) - art.size * 0.03, 0);
}

/** The title in lines that fit. What does not fit in three lines ends in "…". */
export function titleLines(art, title) {
  const fits = (s) => widthOf(art, s) <= MAX_WIDTH;
  const lines = [];
  for (const word of title.trim().split(/\s+/)) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && fits(longer)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  const cut = (s) => {
    while (!fits(`${s}…`)) s = [...s].slice(0, -1).join('');
    return `${s.trimEnd()}…`;
  };
  return lines.slice(0, MAX_LINES).map((s, i) => (!fits(s) || (i === MAX_LINES - 1 && lines.length > MAX_LINES) ? cut(s) : s));
}

/** The PNG file of the share picture with this title. */
export function shareImage(art, title) {
  const { base, sheet } = art;
  const data = Buffer.alloc(base.width * base.height * 3);
  for (let i = 0, n = base.width * base.height; i < n; i++) for (let k = 0; k < 3; k++) data[i * 3 + k] = base.data[i * base.channels + k];
  titleLines(art, title).forEach((line, row) => {
    const top = FIRST_LINE + row * LINE - art.baseline;
    const chars = [...line];
    let pen = LEFT;
    chars.forEach((c, i) => {
      const letter = art.letters[c];
      const left = Math.round(pen) - art.pad;
      for (let y = 0; y < art.height; y++) {
        for (let x = 0; x < letter.w; x++) {
          const ink = sheet.data[(y * sheet.width + letter.x + x) * sheet.channels] / 255;
          if (!ink) continue;
          const at = ((top + y) * base.width + left + x) * 3;
          for (let k = 0; k < 3; k++) data[at + k] = Math.round(data[at + k] * (1 - ink) + INK[k] * ink);
        }
      }
      pen += letter.advance + (art.kern[c + chars[i + 1]] ?? 0) - art.size * 0.03;
    });
  });
  return writePng({ width: base.width, height: base.height, data });
}
