import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const config = JSON.parse(await fs.readFile('profile/config.json', 'utf8'));
const cardsDir = path.resolve('profile/cards');
await fs.mkdir(cardsDir, { recursive: true });

/* ───────────────────────── helpers ───────────────────────── */

const n1 = (v) => +v.toFixed(1);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safe = (s) => String(s).replace(/→/g, '->').replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
const trunc = (s, max) => (s.length > max ? s.slice(0, Math.max(0, max - 1)).trimEnd() + '…' : s);
const CHAR_W = 0.6;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (s) => parseInt(crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 8), 16);
const shortHash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 7);

const themeCss = (mode) => {
  const t = config.theme[mode];
  const linkCol = mode === 'dark' ? t.levels[3] : t.levels[4];
  return (
    `text{font-family:'JBMono',ui-monospace,SFMono-Regular,Menlo,monospace}` +
    `.fbg{fill:${t.bg}}.fbd{fill:${t.border}}.ft{fill:${t.text}}.fx{fill:${t.muted}}.fa{fill:${linkCol}}.sbd{stroke:${t.border}}.st{stroke:${t.text}}.sa{stroke:${linkCol}}` +
    t.levels.map((c, i) => `.f${i}{fill:${c}}`).join('') +
    t.avatarShades.map((c, i) => `.h${i}{fill:${c}}`).join('')
  );
};

/* ───────────────────────── font subsetting ───────────────────────── */

let fontBuffer = null;
async function getFontCss(chars) {
  if (!fontBuffer) {
    const localPath = path.resolve('profile/fonts/JetBrainsMono-Regular.ttf');
    try {
      fontBuffer = await fs.readFile(localPath);
    } catch {
      await fs.mkdir(path.dirname(localPath), { recursive: true });
      const res = await fetch('https://github.com/JetBrains/JetBrainsMono/raw/master/fonts/ttf/JetBrainsMono-Regular.ttf');
      if (res.ok) {
        fontBuffer = Buffer.from(await res.arrayBuffer());
        await fs.writeFile(localPath, fontBuffer);
      } else {
        return '';
      }
    }
  }
  const uniqueChars = [...new Set([...chars, ' ', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '-', ':'])].join('');
  const subset = await subsetFont(fontBuffer, uniqueChars, { targetFormat: 'woff2' });
  return `@font-face{font-family:'JBMono';font-weight:400 700;src:url(data:font/woff2;base64,${subset.toString('base64')}) format('woff2')}`;
}

/* ───────────────────────── spring animation Card builder ───────────────────────── */

const HIDDEN = {
  pop: 'opacity:0;transform:scale(.2)',
  fade: 'opacity:0;transform:translateY(8px)',
  flip: 'opacity:0;transform:scaleX(0)',
  drop: 'opacity:0;transform:translateY(-34px)',
  in: 'opacity:0'
};
const OVER = {
  pop: 'opacity:1;transform:scale(1.18)',
  fade: 'opacity:1;transform:translateY(-1px)',
  flip: 'opacity:1;transform:scaleX(1.06)',
  drop: 'opacity:1;transform:translateY(3px)',
  in: 'opacity:1'
};

class Card {
  constructor(id, w, h, T, mode, { alt, sample = false }) {
    Object.assign(this, { id, w, h, T, mode, alt, body: [], defs: [], extraCss: '', chars: new Set(), kfs: new Map() });
    this.body.push(`<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="18" stroke-width="2" class="fbg sbd"/>`);
    if (sample) this.samplePill();
  }
  cl(kind, delay = 0) {
    if (!kind) return '';
    const s = Math.round(Math.min(Math.max((delay / this.T) * 100, 0), 84) * 2) / 2;
    const key = kind[0] + Math.round(s * 10);
    this.kfs.set(key, [kind, s]);
    return `a ${key}`;
  }
  rect(x, y, w, h, { f = '', s = '', sw, rx, k, d = 0 } = {}) {
    const cls = [f, s, this.cl(k, d)].filter(Boolean).join(' ');
    this.body.push(`<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"${rx ? ` rx="${rx}"` : ''}${sw ? ` stroke-width="${sw}"` : ''} class="${cls}"/>`);
  }
  text(x, y, str, { size = 20, w = 400, f = 'ft', anchor, k, d = 0 } = {}) {
    str = safe(str);
    for (const ch of str) this.chars.add(ch);
    const cls = [f, this.cl(k, d)].filter(Boolean).join(' ');
    this.body.push(`<text x="${n1(x)}" y="${n1(y)}" font-size="${size}"${w === 700 ? ' font-weight="700"' : ''}${anchor ? ` text-anchor="${anchor}"` : ''} class="${cls}">${esc(str)}</text>`);
  }
  raw(s) { this.body.push(s); }
  samplePill() {
    const label = 'Sample data', size = 15, w = label.length * size * CHAR_W + 20;
    this.pendingSample = { x: this.w - 36 - w, w, label, size };
  }
  async svg() {
    if (this.pendingSample) {
      const p = this.pendingSample;
      this.rect(p.x, 24, p.w, 28, { f: 'fbg', s: 'sbd', sw: 2, rx: 8 });
      this.text(p.x + 10, 43, p.label, { size: p.size, f: 'fx' });
    }
    const { w, h, T } = this;
    const kf = [...this.kfs].map(([key, [kind, s]]) => {
      const b = n1(s + 1.6), c = n1(s + 3.2);
      if (kind === 'in') {
        return `@keyframes ${key}{0%,${s}%{opacity:0}${c}%,92%{opacity:1}97%,100%{opacity:0}}`;
      }
      return `@keyframes ${key}{0%,${s}%{${HIDDEN[kind]}}${b}%{${OVER[kind]}}${c}%,92%{opacity:1;transform:none}97%,100%{${HIDDEN[kind]}}}`;
    }).join('');
    const names = [...this.kfs.keys()].map((k) => `.${k}{animation-name:${k}}`).join('');
    const css =
      (await getFontCss(this.chars)) + themeCss(this.mode) +
      `.a{transform-box:fill-box;transform-origin:center}` +
      `@media (prefers-reduced-motion:no-preference){.a{animation-duration:${T}s;animation-iteration-count:infinite;animation-timing-function:cubic-bezier(.3,.7,.3,1)}${names}${kf}${this.extraCss}}`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(this.alt)}"><title>${esc(this.alt)}</title><style>${css}</style>${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}${this.body.join('')}</svg>`;
  }
}

/* ───────────────────────── icons ───────────────────────── */

const CUSTOM_ICONS = {
  linkedin: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z',
  resume: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm0 2.5L17.5 8H14V4.5zM8 12h8v1.8H8V12zm0 3.6h8v1.8H8v-1.8zm0-7.2h4v1.8H8V8.4z'
};

function iconSvg(slug, x, y, size, fillClass) {
  const sc = size / 24;
  const tr = `translate(${n1(x)} ${n1(y)}) scale(${n1(sc * 1000) / 1000})`;
  if (CUSTOM_ICONS[slug]) return `<g transform="${tr}"><path d="${CUSTOM_ICONS[slug]}" class="${fillClass}"/></g>`;
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  if (simpleIcons[key]) return `<g transform="${tr}"><path d="${simpleIcons[key].path}" class="${fillClass}"/></g>`;
  return `<g transform="${tr}" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="sa"><path d="M8 6L2 12l6 6M16 6l6 6-6 6"/></g>`;
}

/* ───────────────────────── GitHub data ───────────────────────── */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : iso;
}
function fmtRange(a, b) {
  if (!a || !b) return '';
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return ya === yb ? `${da} ${MONTHS[ma - 1]} – ${db} ${MONTHS[mb - 1]} ${yb}` : `${da} ${MONTHS[ma - 1]} ${ya} – ${db} ${MONTHS[mb - 1]} ${yb}`;
}

let ghData = null;
try {
  ghData = JSON.parse(await fs.readFile('profile/data/github.json', 'utf8'));
} catch {
  ghData = buildSampleData();
}

function buildSampleData() {
  const days = [];
  const today = new Date();
  for (let i = 364; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const seed = (i * 37 + 13) % 100;
    const count = seed < 30 ? 0 : seed < 55 ? 2 : seed < 78 ? 5 : seed < 92 ? 9 : 14;
    days.push({
      date: d.toISOString().slice(0, 10),
      contributionCount: count,
      contributionLevel: count === 0 ? 'NONE' : count < 3 ? 'FIRST_QUARTILE' : count < 7 ? 'SECOND_QUARTILE' : count < 11 ? 'THIRD_QUARTILE' : 'FOURTH_QUARTILE'
    });
  }
  return {
    isSample: true,
    stats: { commits: 420, prs: 28, issues: 19, stars: 64, repos: 22, followers: 18 },
    languages: [
      { name: 'Python', pct: 34 },
      { name: 'JavaScript', pct: 26 },
      { name: 'Dart', pct: 18 },
      { name: 'C++', pct: 12 },
      { name: 'Other', pct: 10 }
    ],
    totalContributions: days.reduce((s, d) => s + d.contributionCount, 0),
    days
  };
}

function computeStreaks(days) {
  let longest = 0, longestStart = '', longestEnd = '', longestStartIdx = -1, longestEndIdx = -1;
  let cur = 0, curStart = '', curStartIdx = 0;
  days.forEach((d, idx) => {
    if (d.contributionCount > 0) {
      if (cur === 0) { curStart = d.date; curStartIdx = idx; }
      cur++;
      if (cur > longest) {
        longest = cur;
        longestStart = curStart;
        longestEnd = d.date;
        longestStartIdx = curStartIdx;
        longestEndIdx = idx;
      }
    } else {
      cur = 0;
    }
  });
  let current = 0, currentStart = '', currentEnd = '';
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].contributionCount > 0) {
      if (current === 0) currentEnd = days[i].date;
      currentStart = days[i].date;
      current++;
    } else if (i < days.length - 1) {
      break;
    }
  }
  return { longest, longestStart, longestEnd, longestStartIdx, longestEndIdx, current, currentStart, currentEnd };
}

const streakDays = ghData.days.slice(-364);
const streaks = computeStreaks(streakDays);

/* ───────────────────────── Gojo 40x40 edge-detected portrait ───────────────────────── */

const AVATAR_SIZE = 40;
async function getAvatarGrid() {
  try {
    const hi = AVATAR_SIZE * 2;
    const { data } = await sharp(config.avatarPath)
      .resize(hi, hi, { fit: 'cover', position: 'centre' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const px = (x, y) => data[Math.max(0, Math.min(hi - 1, y)) * hi + Math.max(0, Math.min(hi - 1, x))];
    const edge = new Float32Array(hi * hi);
    for (let y = 0; y < hi; y++) {
      for (let x = 0; x < hi; x++) {
        const gx = -px(x - 1, y - 1) - 2 * px(x - 1, y) - px(x - 1, y + 1)
                   + px(x + 1, y - 1) + 2 * px(x + 1, y) + px(x + 1, y + 1);
        const gy = -px(x - 1, y - 1) - 2 * px(x, y - 1) - px(x + 1, y - 1)
                   + px(x - 1, y + 1) + 2 * px(x, y + 1) + px(x + 1, y + 1);
        edge[y * hi + x] = Math.min(1, Math.hypot(gx, gy) / 420);
      }
    }

    const grid = [];
    for (let y = 0; y < AVATAR_SIZE; y++) {
      for (let x = 0; x < AVATAR_SIZE; x++) {
        let sumLum = 0, maxEdge = 0, maxLum = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const xx = x * 2 + dx, yy = y * 2 + dy;
            const lum = data[yy * hi + xx];
            sumLum += lum;
            if (lum > maxLum) maxLum = lum;
            const e = edge[yy * hi + xx];
            if (e > maxEdge) maxEdge = e;
          }
        }
        const avgLum = sumLum / 4;
        let darkness = (255 - avgLum) / 255;
        if (darkness < 0.35 && maxEdge > 0.22) darkness = Math.max(darkness, Math.min(0.85, maxEdge * 0.9));
        if (avgLum < 80 && maxLum > 140) darkness = 0.42;
        let shade = 0;
        if (darkness > 0.08) shade = Math.min(6, Math.max(1, Math.round(darkness * 6)));
        grid.push(shade);
      }
    }
    return grid;
  } catch {
    return Array.from({ length: AVATAR_SIZE * AVATAR_SIZE }, (_, i) => (i % 7));
  }
}

const avatarGrid = await getAvatarGrid();

/* ───────────────────────── 5x7 Pixel Font ───────────────────────── */

const GLYPHS = {
  A: '.###./#...#/#...#/#####/#...#/#...#/#...#', B: '####./#...#/#...#/####./#...#/#...#/####.',
  C: '.###./#...#/#..../#..../#..../#...#/.###.', D: '####./#...#/#...#/#...#/#...#/#...#/####.',
  E: '#####/#..../#..../####./#..../#..../#####', F: '#####/#..../#..../####./#..../#..../#....',
  G: '.###./#...#/#..../#.###/#...#/#...#/.###.', H: '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  I: '.###./..#../..#../..#../..#../..#../.###.', J: '..###/...#./...#./...#./...#./#..#./.##..',
  K: '#...#/#..#./#.#../##.../#.#../#..#./#...#', L: '#..../#..../#..../#..../#..../#..../#####',
  M: '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#', N: '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#',
  O: '.###./#...#/#...#/#...#/#...#/#...#/.###.', P: '####./#...#/#...#/####./#..../#..../#....',
  Q: '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#', R: '####./#...#/#...#/####./#.#../#..#./#...#',
  S: '.####/#..../#..../.###./....#/....#/####.', T: '#####/..#../..#../..#../..#../..#../..#..',
  U: '#...#/#...#/#...#/#...#/#...#/#...#/.###.', V: '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  W: '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#', X: '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  Y: '#...#/#...#/.#.#./..#../..#../..#../..#..', Z: '#####/....#/...#./..#../.#.../#..../#####',
  ' ': '...../...../...../...../...../...../.....'
};

function nameCells(name) {
  const cells = [];
  let col = 0;
  for (const ch of name.toUpperCase().slice(0, 8)) {
    const rows = (GLYPHS[ch] ?? GLYPHS[' ']).split('/');
    rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') cells.push([col + x, y]); }));
    col += 6;
  }
  return { cells, cols: col - 1 };
}

/* ───────────────────────── Cards ───────────────────────── */

// 1. Header (1280x420) — 40x40 Gojo portrait grouped into 12 radial rings (ultra-smooth on mobile!) + light-sweep SAMARTH
function headerCard(mode) {
  const c = new Card('header', 1280, 420, 13, mode, {
    alt: `${config.headerName}: ${config.role}, ${config.location}.`
  });

  // Portrait background pattern = 1 DOM node instead of ~900 empty rects
  const px0 = 40, py0 = 30, pitch = 9, size = 7, N = AVATAR_SIZE;
  c.defs.push(`<pattern id="avBg" x="${px0}" y="${py0}" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse"><rect width="${size}" height="${size}" rx="2" class="h0"/></pattern>`);
  c.raw(`<rect x="${px0}" y="${py0}" width="${N * pitch - (pitch - size)}" height="${N * pitch - (pitch - size)}" fill="url(#avBg)"/>`);

  // Group foreground Gojo squares into 12 radial-ring <g> layers (12 animated nodes instead of 1,600!)
  const mid = (N - 1) / 2, maxD = Math.hypot(mid, mid);
  const rings = Array.from({ length: 12 }, () => []);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const shade = avatarGrid[y * N + x];
      if (shade === 0) continue;
      const ringIdx = Math.min(11, Math.floor((Math.hypot(x - mid, y - mid) / maxD) * 12));
      rings[ringIdx].push(`<rect x="${px0 + x * pitch}" y="${py0 + y * pitch}" width="${size}" height="${size}" rx="2" class="h${shade}"/>`);
    }
  }
  rings.forEach((rects, i) => {
    if (!rects.length) return;
    const cls = c.cl('in', 0.15 + i * 0.14);
    c.raw(`<g class="${cls}">${rects.join('')}</g>`);
  });

  // Contribution-graph SAMARTH grid (pattern for empty tiles = 1 DOM node!)
  const gx = 452, gy = 62, gp = 16, gs = 13, cols = 48, rows = 11;
  const gw = cols * gp - (gp - gs), gh = rows * gp - (gp - gs);
  c.defs.push(`<pattern id="nmBg" x="${gx}" y="${gy}" width="${gp}" height="${gp}" patternUnits="userSpaceOnUse"><rect width="${gs}" height="${gs}" rx="3" class="f0"/></pattern>`);
  c.raw(`<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" fill="url(#nmBg)"/>`);

  // Quiet background scatter grouped into 8 column slices
  const r = rng(42);
  const scatterGroups = Array.from({ length: 8 }, () => []);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const p = r();
      const lvl = p < 0.62 ? 0 : p < 0.88 ? 1 : 2;
      if (!lvl) continue;
      const gIdx = Math.min(7, Math.floor((x / cols) * 8));
      scatterGroups[gIdx].push(`<rect x="${gx + x * gp}" y="${gy + y * gp}" width="${gs}" height="${gs}" rx="3" class="f${lvl}"/>`);
    }
  }
  scatterGroups.forEach((rects, i) => {
    if (!rects.length) return;
    c.raw(`<g class="${c.cl('in', 0.25 + i * 0.16)}">${rects.join('')}</g>`);
  });

  // Lit SAMARTH squares grouped by letter column (7 letters -> crisp wave pop!)
  const { cells, cols: nCols } = nameCells(config.headerName);
  const startCol = Math.floor((cols - nCols) / 2), startRow = 2;
  const lit = cells.map(([x, y]) => [x + startCol, y + startRow]);
  const letterGroups = new Map();
  for (const [x, y] of lit) {
    const letterIdx = Math.floor((x - startCol) / 6);
    if (!letterGroups.has(letterIdx)) letterGroups.set(letterIdx, []);
    letterGroups.get(letterIdx).push(`<rect x="${gx + x * gp}" y="${gy + y * gp}" width="${gs}" height="${gs}" rx="3" class="f4"/>`);
  }
  for (const [letterIdx, rects] of letterGroups) {
    c.raw(`<g class="${c.cl('pop', 1.5 + letterIdx * 0.16)}">${rects.join('')}</g>`);
  }

  // Smooth GPU-friendly light sweep across the SAMARTH squares (zero Gaussian blur!)
  c.defs.push(`<linearGradient id="sw" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${mode === 'light' ? 0.65 : 0.8}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
  c.defs.push(`<clipPath id="nm">${lit.map(([x, y]) => `<rect x="${gx + x * gp}" y="${gy + y * gp}" width="${gs}" height="${gs}" rx="3"/>`).join('')}</clipPath>`);
  c.raw(`<g clip-path="url(#nm)"><rect class="sweep" x="${gx - 220}" y="${gy}" width="220" height="${gh}" fill="url(#sw)" opacity="0"/></g>`);
  c.extraCss += `.sweep{animation:sweepKf ${c.T}s linear infinite}@keyframes sweepKf{0%,34%{transform:translateX(0);opacity:0}36%{opacity:1}52%{opacity:1}54%,100%{transform:translateX(${gw + 240}px);opacity:0}}`;

  // Crisp large text + blinking cursor
  c.text(gx, 38, `~/${config.username.toLowerCase()} $ whoami`, { size: 20, f: 'fx', k: 'fade', d: 0.25 });
  c.text(gx, 300, config.role, { size: 34, w: 700, k: 'fade', d: 1.1 });
  c.rect(gx, 324, 16, 16, { f: 'f3', rx: 3, k: 'pop', d: 1.4 });
  c.text(gx + 30, 340, config.location, { size: 24, f: 'fx', k: 'fade', d: 1.4 });
  const handle = '@' + config.username;
  c.text(gx, 384, handle, { size: 22, w: 700, f: 'fa', k: 'fade', d: 1.7 });
  c.raw(`<rect x="${n1(gx + handle.length * 22 * CHAR_W + 10)}" y="366" width="12" height="20" rx="2" class="f3 cur"/>`);
  c.extraCss += `.cur{animation:blink 1s steps(1) infinite}@keyframes blink{50%{opacity:0}}`;
  return c;
}

// 2. About (git log --graph --oneline --decorate) — real commits + animated branch line + large white text
function aboutCard(mode) {
  const entries = (ghData.recentCommits && ghData.recentCommits.length > 0)
    ? ghData.recentCommits.slice(0, 5)
    : config.about.map((a) => ({ hash: shortHash(a.message), message: a.message, date: a.date }));
  const pitch = 60, y0 = 122, H = y0 + (entries.length - 1) * pitch + 52;
  const c = new Card('about', 1280, H, 12, mode, {
    alt: 'Recent git log commits: ' + entries.map((r) => `${r.repo ? r.repo + ': ' : ''}${r.message} (${r.date})`).join('; ')
  });
  [['f1', 0], ['f2', 22], ['f3', 44]].forEach(([f, dx]) => c.rect(40 + dx, 36, 14, 14, { f, rx: 3 }));
  c.text(124, 50, 'git log --graph --oneline --decorate', { size: 20, f: 'fx', k: 'fade', d: 0.1 });

  const nx = 56, step = 0.65, t0 = 0.35;
  const yEnd = y0 + (entries.length - 1) * pitch;
  for (let y = y0 + 14; y < yEnd; y += 9) {
    const nearNode = entries.some((_, i) => Math.abs(y - (y0 + i * pitch)) < 14);
    if (nearNode) continue;
    c.rect(nx - 2.5, y, 5, 5, { f: 'f2', rx: 1, k: 'pop', d: Math.max(0.1, t0 + ((y - y0) / pitch) * step - 0.2) });
  }

  entries.forEach((item, i) => {
    const y = y0 + i * pitch, d = t0 + i * step;
    c.rect(nx - 8, y - 8, 16, 16, { f: i === 0 ? 'f4' : 'f3', rx: 3, k: 'pop', d });
    const hash = item.hash || shortHash(item.message);
    c.text(96, y + 7, hash, { size: 22, w: 700, f: 'fa', k: 'fade', d: d + 0.1 });
    let mx = 96 + 7 * 22 * CHAR_W + 18;
    if (i === 0) {
      const label = '(HEAD -> main)', ls = 17, lw = label.length * ls * CHAR_W + 18;
      c.rect(mx, y - 14, lw, 28, { f: 'f0', s: 'sa', sw: 2, rx: 6, k: 'pop', d: d + 0.15 });
      c.text(mx + 9, y + 5, label, { size: ls, w: 700, f: 'fa', k: 'fade', d: d + 0.15 });
      mx += lw + 16;
    }
    const labelText = item.repo ? `${item.repo}: ${item.message}` : item.message;
    const maxChars = Math.floor((1240 - 150 - mx) / (20 * CHAR_W));
    c.text(mx, y + 7, trunc(labelText, maxChars), { size: 20, k: 'fade', d: d + 0.2 });
    c.text(1240, y + 7, item.date, { size: 19, f: 'fx', anchor: 'end', k: 'fade', d: d + 0.25 });
  });
  return c;
}

// 3. Stack (~/stack) — horizontal flip tiles
function stackCard(mode) {
  const items = config.stack.slice(0, 16), cols = 8, tw = 136, th = 126, gap = 16, x0 = 40, y0 = 84;
  const rows = Math.ceil(items.length / cols), H = y0 + rows * th + (rows - 1) * gap + 40;
  const c = new Card('stack', 1280, H, 12, mode, { alt: 'Tech stack: ' + items.map((i) => i.name).join(', ') });
  c.text(40, 50, '~/stack', { size: 24, w: 700, k: 'fade', d: 0.1 });
  c.text(1240, 50, `${items.length} tools`, { size: 20, f: 'fx', anchor: 'end', k: 'fade', d: 0.1 });
  items.forEach((it, i) => {
    const col = i % cols, row = (i / cols) | 0, x = x0 + col * (tw + gap), y = y0 + row * (th + gap);
    const d = 0.25 + i * 0.12;
    const cls = c.cl('flip', d);
    const label = safe(it.name);
    for (const ch of label) c.chars.add(ch);
    const fs = Math.min(19, (tw - 16) / (label.length * CHAR_W));
    c.raw(`<g class="${cls}"><rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="14" class="f0"/>${iconSvg(it.icon, x + tw / 2 - 24, y + 22, 48, 'fa')}<text x="${x + tw / 2}" y="${y + th - 20}" font-size="${n1(fs)}" text-anchor="middle" class="ft">${esc(label)}</text></g>`);
  });
  return c;
}

// 4. Stats (~/stats) — Tetris drop blocks
function statsCard(mode) {
  const s = ghData.stats;
  const items = [
    ['commits', s.commits, '12 mo'],
    ['PRs', s.prs, '12 mo'],
    ['issues', s.issues, '12 mo'],
    ['stars', s.stars, 'total'],
    ['repos', s.repos, 'total']
  ];
  const c = new Card('stats', 630, 360, 11, mode, {
    alt: `Stats: ${items.map(([l, v]) => `${v} ${l}`).join(', ')}`,
    sample: ghData.isSample
  });
  c.text(36, 50, '~/stats', { size: 24, w: 700, k: 'fade', d: 0.1 });
  const maxV = Math.max(1, ...items.map((i) => i[1])), maxBlocks = 9, base = 288, bw = 54, bh = 14, bp = 18;
  items.forEach(([label, v, span], i) => {
    const cx = 36 + ((630 - 72) / 5) * (i + 0.5);
    const nBlocks = v <= 0 ? 0 : Math.max(1, Math.round((Math.log10(v + 1) / Math.log10(maxV + 1)) * maxBlocks));
    const d0 = 0.25 + i * 0.28;
    for (let j = 0; j < nBlocks; j++) {
      const f = j >= nBlocks - 1 ? 'f4' : j < nBlocks / 3 ? 'f2' : 'f3';
      c.rect(cx - bw / 2, base - (j + 1) * bp + (bp - bh), bw, bh, { f, rx: 3, k: 'drop', d: d0 + j * 0.065 });
    }
    c.text(cx, base - nBlocks * bp - 10, String(v), { size: 26, w: 700, anchor: 'middle', k: 'fade', d: d0 + nBlocks * 0.065 + 0.1 });
    c.text(cx, base + 28, label, { size: 19, anchor: 'middle', k: 'fade', d: d0 + 0.1 });
    c.text(cx, base + 50, span, { size: 16, f: 'fx', anchor: 'middle', k: 'fade', d: d0 + 0.1 });
  });
  return c;
}

// 5. Languages (~/languages) — monochrome Gojo Blue 10x10 grid grouped by row (10 animated rows instead of 100 rects!)
function languagesCard(mode) {
  const entries = ghData.languages.slice(0, 5).map((l) => ({ name: l.name, n: l.pct }));
  // Ensure exact 100 squares
  let sum = entries.reduce((a, e) => a + e.n, 0);
  if (entries.length && sum !== 100) entries[0].n = Math.max(1, entries[0].n + (100 - sum));
  const shades = ['f4', 'f3', 'f2', 'f1', 'f0'];
  entries.forEach((e, i) => (e.f = e.name === 'Other' ? 'f0' : shades[Math.min(shades.length - 1, i)]));

  const c = new Card('languages', 630, 360, 12, mode, {
    alt: 'Languages: ' + entries.map((e) => `${e.name} ${e.n}%`).join(', '),
    sample: ghData.isSample
  });
  c.text(36, 50, '~/languages', { size: 24, w: 700, k: 'fade', d: 0.1 });

  const gx = 36, gy = 74, gp = 27, gs = 24;
  const rowsSvg = Array.from({ length: 10 }, () => []);
  let k = 0;
  entries.forEach((e) => {
    e.startRow = Math.floor(k / 10);
    for (let j = 0; j < e.n && k < 100; j++, k++) {
      const x = k % 10, y = (k / 10) | 0;
      const border = e.f === 'f0' ? ' sbd" stroke-width="1' : '';
      rowsSvg[y].push(`<rect x="${gx + x * gp}" y="${gy + y * gp}" width="${gs}" height="${gs}" rx="4" class="${e.f}${border}"/>`);
    }
  });
  rowsSvg.forEach((rects, row) => {
    c.raw(`<g class="${c.cl('pop', 0.25 + row * 0.16)}">${rects.join('')}</g>`);
  });

  entries.forEach((e, i) => {
    const y = 108 + i * 48, d = 0.25 + e.startRow * 0.16;
    c.rect(332, y - 17, 20, 20, { f: e.f, s: e.f === 'f0' ? 'sbd' : '', sw: e.f === 'f0' ? 1 : undefined, rx: 4, k: 'pop', d });
    c.text(364, y, trunc(e.name, 11), { size: 21, k: 'fade', d });
    c.text(594, y, e.n + '%', { size: 21, w: 700, f: 'fa', anchor: 'end', k: 'fade', d });
  });
  return c;
}

// 6. Streak (~/streak) — pattern background + popping active days + day-by-day longest streak outline
function streakCard(mode) {
  const days = streakDays;
  const first = days[0]?.date || '', last = days[days.length - 1]?.date || '';
  const c = new Card('streak', 1280, 340, 14, mode, {
    alt: `Contribution graph: ${ghData.totalContributions} contributions, current streak ${streaks.current} days, longest streak ${streaks.longest} days.`,
    sample: ghData.isSample
  });
  c.text(40, 50, '~/streak', { size: 24, w: 700, k: 'fade', d: 0.1 });

  const gx = 40, gy = 98, pitch = 17, cs = 14, numCols = Math.ceil(days.length / 7);
  // Pattern for all 364 empty slots = 1 DOM node!
  c.defs.push(`<pattern id="stBg" x="${gx}" y="${gy}" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse"><rect width="${cs}" height="${cs}" rx="3" class="f0"/></pattern>`);
  c.raw(`<rect x="${gx}" y="${gy}" width="${numCols * pitch - (pitch - cs)}" height="${7 * pitch - (pitch - cs)}" fill="url(#stBg)"/>`);

  // Months
  let lastMonth = -1, lastCol = -99;
  const pos = [];
  days.forEach((d, i) => {
    const col = Math.floor(i / 7), row = i % 7;
    const x = gx + col * pitch, y = gy + row * pitch;
    pos.push([x, y]);
    if (row === 0 && d.date) {
      const m = parseInt(d.date.slice(5, 7), 10) - 1;
      if (m !== lastMonth && col - lastCol >= 4) {
        c.text(x, 86, MONTHS[m], { size: 16, f: 'fx', k: 'fade', d: 0.2 });
        lastCol = col;
      }
      lastMonth = m;
    }
    const lvl = d.contributionLevel === 'FOURTH_QUARTILE' ? 4 : d.contributionLevel === 'THIRD_QUARTILE' ? 3 : d.contributionLevel === 'SECOND_QUARTILE' ? 2 : d.contributionLevel === 'FIRST_QUARTILE' ? 1 : 0;
    if (lvl > 0) {
      c.rect(x, y, cs, cs, { f: `f${lvl}`, rx: 3, k: 'pop', d: 0.3 + col * 0.035 + row * 0.01 });
    }
  });

  // Longest streak lights up day-by-day
  if (streaks.longest > 0 && streaks.longestStartIdx >= 0) {
    const step = Math.min(0.14, 2.4 / streaks.longest);
    for (let i = streaks.longestStartIdx; i <= streaks.longestEndIdx; i++) {
      const [x, y] = pos[i];
      c.rect(x - 1, y - 1, cs + 2, cs + 2, { f: 'f4', s: 'st', sw: 1.5, rx: 4, k: 'pop', d: 2.0 + (i - streaks.longestStartIdx) * step });
    }
  }

  // Legend + caption
  c.text(gx, 252, 'less', { size: 16, f: 'fx', k: 'fade', d: 1.1 });
  for (let i = 0; i < 5; i++) c.rect(gx + 52 + i * 20, 239, 14, 14, { f: `f${i}`, rx: 3, k: 'pop', d: 1.1 + i * 0.05 });
  c.text(gx + 160, 252, 'more', { size: 16, f: 'fx', k: 'fade', d: 1.1 });
  c.rect(gx, 280, 16, 16, { f: 'f4', s: 'st', sw: 1.5, rx: 4, k: 'pop', d: 2.0 });
  const cap = streaks.longest ? `longest streak: ${streaks.longest} day${streaks.longest > 1 ? 's' : ''}, ${fmtRange(streaks.longestStart, streaks.longestEnd)}` : 'no streak yet';
  c.text(gx + 28, 294, cap, { size: 19, f: 'fx', k: 'fade', d: 2.0 });

  // Vertical numbers on the right
  const bx = gx + numCols * pitch + 42;
  const blocks = [
    [String(ghData.totalContributions), 'total contributions', fmtRange(first, last)],
    [String(streaks.current), 'current streak', streaks.current ? fmtRange(streaks.currentStart, streaks.currentEnd) : 'no active streak'],
    [String(streaks.longest), 'longest streak', streaks.longest ? fmtRange(streaks.longestStart, streaks.longestEnd) : 'none yet']
  ];
  blocks.forEach(([num, label, dates], i) => {
    const y = 66 + i * 90, d = 0.55 + i * 0.45;
    if (i) c.rect(bx, y - 14, 1240 - bx, 2, { f: 'fbd' });
    c.text(bx, y + 30, num, { size: 40, w: 700, f: i === 2 ? 'fa' : 'ft', k: 'fade', d });
    c.text(bx, y + 52, label, { size: 18, k: 'fade', d });
    c.text(bx, y + 70, dates, { size: 15, f: 'fx', k: 'fade', d });
  });
  return c;
}

// 7. Projects Heading (1280x120)
function projectsHeadCard(mode) {
  const c = new Card('projects-heading', 1280, 120, 10, mode, {
    alt: 'Projects: ' + config.projects.map((p) => p.name).join(', ')
  });
  c.text(40, 62, 'Projects', { size: 40, w: 700, k: 'fade', d: 0.1 });
  c.text(40, 94, `$ ls -l projects/   # ${config.projects.length} repos`, { size: 20, f: 'fx', k: 'fade', d: 0.3 });
  const lv = [1, 2, 3, 4];
  config.projects.forEach((_, i) => {
    c.rect(1240 - (config.projects.length - i) * 44 + 8, 46, 32, 32, { f: `f${lv[i % 4]}`, rx: 6, k: 'pop', d: 0.45 + i * 0.18 });
  });
  return c;
}

// 8. Project Card (630x250) — animated 6x3 mini grid + crisp 20px white description
function projectCard(mode, p, idx) {
  const c = new Card(`project-${idx + 1}`, 630, 250, 11 + (idx % 2), mode, {
    alt: `${p.name}: ${p.description} (${p.language})`
  });
  const r = rng(seedOf(p.name));
  for (let y = 0; y < 3; y++) {
    for (let x = 0; x < 6; x++) {
      const lvl = Math.floor(r() * 5);
      const px = 630 - 36 - 6 * 13 + x * 13, py = 34 + y * 13;
      if (!lvl) c.rect(px, py, 10, 10, { f: 'f0', rx: 2 });
      else c.rect(px, py, 10, 10, { f: `f${lvl}`, rx: 2, k: 'pop', d: 0.3 + x * 0.08 + y * 0.05 });
    }
  }
  const nameSize = Math.max(20, Math.min(28, Math.floor(466 / (p.name.length * CHAR_W))));
  c.text(36, 58, trunc(p.name, Math.floor(466 / (nameSize * CHAR_W))), { size: nameSize, w: 700, f: 'fa', k: 'fade', d: 0.2 });

  const maxC = Math.floor((630 - 72) / (20 * CHAR_W));
  const words = safe(p.description).split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxC) { lines.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > 3) { lines.length = 3; lines[2] = trunc(lines[2], maxC); }
  lines.forEach((l, i) => c.text(36, 108 + i * 30, l, { size: 20, k: 'fade', d: 0.45 + i * 0.14 }));

  const by = 214;
  c.rect(36, by - 14, 16, 16, { f: 'f3', rx: 3, k: 'pop', d: 0.9 });
  c.text(60, by, p.language, { size: 19, f: 'fx', k: 'fade', d: 0.9 });
  let tx = 60 + p.language.length * 19 * CHAR_W + 22;
  p.tags.slice(0, 3).forEach((t, i) => {
    const w = t.length * 17 * CHAR_W + 22;
    c.rect(tx, by - 23, w, 32, { f: 'f0', rx: 8, k: 'pop', d: 1.05 + i * 0.14 });
    c.text(tx + 11, by - 1, t, { size: 17, k: 'fade', d: 1.05 + i * 0.14 });
    tx += w + 10;
  });
  return c;
}

// 9. Link Card (300x84) — icon badge + bold label + subtitle + 3 diagonal squares
function linkCard(mode, l, idx) {
  const slug = l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const sub = l.sub || l.url.replace(/^https?:\/\/(www\.)?|^mailto:/, '').slice(0, 16);
  const c = new Card(`link-${slug}`, 300, 84, 10, mode, { alt: `${l.name}: ${sub}` });
  const d = 0.2 + idx * 0.2;
  c.rect(16, 16, 52, 52, { f: 'f0', rx: 10, k: 'pop', d });
  c.raw(`<g class="${c.cl('pop', d + 0.1)}">${iconSvg(l.icon, 28, 28, 28, 'fa')}</g>`);
  c.text(82, 40, trunc(l.name, 12), { size: 22, w: 700, k: 'fade', d: d + 0.1 });
  c.text(82, 64, trunc(sub, 16), { size: 16, f: 'fx', k: 'fade', d: d + 0.15 });
  for (let i = 0; i < 3; i++) c.rect(262 + i * 8, 46 - i * 8, 6, 6, { f: `f${i + 2}`, rx: 1, k: 'pop', d: d + 0.2 + i * 0.1 });
  return c;
}

// 10. Footer (1280x190) — typing $ git push origin main + 48-block progress bar + 100% + Everything up-to-date
function footerCard(mode) {
  const c = new Card('footer', 1280, 190, 11, mode, { alt: 'git push origin main: Everything up-to-date.' });
  const cmd = 'git push origin main', size = 28;
  c.text(40, 62, '$', { size, w: 700, f: 'fa', k: 'fade', d: 0.2 });
  [...cmd].forEach((ch, i) => {
    if (ch !== ' ') c.text(40 + (i + 2) * size * CHAR_W, 62, ch, { size, k: 'fade', d: 0.4 + i * 0.04 });
  });
  const n = 48;
  // Pattern track for 48 empty squares = 1 DOM node!
  c.defs.push(`<pattern id="ftBg" x="40" y="92" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="16" height="16" rx="3" class="f0"/></pattern>`);
  c.raw(`<rect x="40" y="92" width="${n * 20 - 4}" height="16" fill="url(#ftBg)"/>`);
  for (let i = 0; i < n; i++) {
    c.rect(40 + i * 20, 92, 16, 16, { f: i > n - 5 ? 'f4' : 'f3', rx: 3, k: 'pop', d: 1.4 + i * 0.03 });
  }
  c.text(40 + n * 20 + 6, 106, '100%', { size: 20, w: 700, f: 'fa', k: 'fade', d: 2.9 });
  c.rect(40, 134, 18, 18, { f: 'f4', rx: 4, k: 'pop', d: 3.1 });
  c.text(70, 151, 'Everything up-to-date', { size: 26, w: 700, k: 'fade', d: 3.1 });
  return c;
}

/* ───────────────────────── Render all SVGs ───────────────────────── */

let totalBytes = 0;
for (const mode of ['light', 'dark']) {
  const cards = [
    headerCard(mode),
    aboutCard(mode),
    stackCard(mode),
    statsCard(mode),
    languagesCard(mode),
    streakCard(mode),
    projectsHeadCard(mode),
    ...config.projects.map((p, i) => projectCard(mode, p, i)),
    ...config.links.map((l, i) => linkCard(mode, l, i)),
    footerCard(mode)
  ];
  for (const card of cards) {
    const svg = await card.svg();
    totalBytes += svg.length;
    await fs.writeFile(path.join(cardsDir, `${card.id}-${mode}.svg`), svg);
  }
}

/* ───────────────────────── Write README.md & preview.html ───────────────────────── */

const pic = (name, alt, width = '100%') =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img alt="${esc(alt)}" src="profile/cards/${name}-light.svg" width="${width}"></picture>`;

const projectRows = [];
for (let i = 0; i < config.projects.length; i += 2) {
  const pair = config.projects.slice(i, i + 2).map((p, j) => {
    const idx = i + j + 1;
    return `<a href="${esc(p.url)}">${pic(`project-${idx}`, p.name, '49%')}</a>`;
  }).join('\n  ');
  projectRows.push(`<p align="center">\n  ${pair}\n</p>`);
}

const linkWidth = `${Math.floor(94 / config.links.length)}%`;
const readme = `<!-- Auto-generated by profile/render.mjs -->
${pic('header', `${config.username} Header`, '100%')}

${pic('about', 'About Me - Git Log', '100%')}

${pic('stack', 'Tech Stack', '100%')}

<p align="center">
  ${pic('stats', 'GitHub Stats', '49%')}
  ${pic('languages', 'Languages', '49%')}
</p>

${pic('streak', 'Contribution Streak', '100%')}

${pic('projects-heading', 'Projects', '100%')}

${projectRows.join('\n')}

<p align="center">
  ${config.links.map((l) => {
    const slug = l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return `<a href="${esc(l.url)}">${pic(`link-${slug}`, l.name, linkWidth)}</a>`;
  }).join('\n  ')}
</p>

${pic('footer', 'Git Push Footer', '100%')}
`;

await fs.writeFile('README.md', readme);

const previewProjectRows = [];
for (let i = 0; i < config.projects.length; i += 2) {
  const pair = config.projects.slice(i, i + 2);
  const center = pair.length === 1 ? ' style="justify-content:center"' : '';
  const items = pair.map((p, j) => {
    const idx = i + j + 1;
    return `<a class="half" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer"><img data-card="project-${idx}" src="profile/cards/project-${idx}-light.svg" alt="${esc(p.name)}" /></a>`;
  }).join('\n      ');
  previewProjectRows.push(`<div class="row"${center}>\n      ${items}\n    </div>`);
}

const previewLinks = config.links.map((l) => {
  const slug = l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `<a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer"><img data-card="link-${slug}" src="profile/cards/link-${slug}-light.svg" alt="${esc(l.name)}" /></a>`;
}).join('\n      ');

const previewHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(config.username)} Profile Preview</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 24px; background: #ffffff; color: #111; }
    body.dark { background: #0d1117; color: #e6edf3; }
    .container { max-width: 896px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .container.mobile { max-width: 420px; }
    .row { display: flex; justify-content: space-between; gap: 1.5%; }
    img { width: 100%; height: auto; display: block; }
    .half { width: 49%; display: block; transition: transform 0.15s ease; }
    .btn { flex: 1; display: block; transition: transform 0.15s ease; }
    a.half:hover, a.btn:hover { transform: translateY(-2px); }
    .bar { display: flex; gap: 10px; margin-bottom: 12px; }
    button { padding: 8px 14px; cursor: pointer; }
  </style>
</head>
<body class="dark">
  <div class="container" id="wrap">
    <div class="bar">
      <button onclick="toggleTheme()">Toggle Light / Dark</button>
      <button onclick="document.getElementById('wrap').classList.toggle('mobile')">Toggle Desktop / Mobile (420px)</button>
    </div>
    <img data-card="header" src="profile/cards/header-dark.svg" />
    <img data-card="about" src="profile/cards/about-dark.svg" />
    <img data-card="stack" src="profile/cards/stack-dark.svg" />
    <div class="row">
      <div class="half"><img data-card="stats" src="profile/cards/stats-dark.svg" /></div>
      <div class="half"><img data-card="languages" src="profile/cards/languages-dark.svg" /></div>
    </div>
    <img data-card="streak" src="profile/cards/streak-dark.svg" />
    <img data-card="projects-heading" src="profile/cards/projects-heading-dark.svg" />
    ${previewProjectRows.join('\n    ')}
    <div class="row">
      ${previewLinks}
    </div>
    <img data-card="footer" src="profile/cards/footer-dark.svg" />
  </div>
  <script>
    let mode = 'dark';
    function toggleTheme() {
      mode = mode === 'light' ? 'dark' : 'light';
      document.body.classList.toggle('dark', mode === 'dark');
      document.querySelectorAll('img[data-card]').forEach(img => {
        img.src = \`profile/cards/\${img.dataset.card}-\${mode}.svg\`;
      });
    }
  </script>
</body>
</html>
`;

await fs.writeFile('preview.html', previewHtml);
console.log(`Rendered smooth Gojo Blue SVGs (${(totalBytes / 1024).toFixed(0)} KB total) and updated README.md & preview.html.`);
