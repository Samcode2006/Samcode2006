import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const config = JSON.parse(await fs.readFile('profile/config.json', 'utf8'));
const cardsDir = path.resolve('profile/cards');
await fs.mkdir(cardsDir, { recursive: true });

// Load real GitHub data or fallback to clearly marked sample data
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
      { name: 'Python', color: '#3572A5', pct: 34 },
      { name: 'JavaScript', color: '#F7DF1E', pct: 26 },
      { name: 'Dart', color: '#0175C2', pct: 18 },
      { name: 'C++', color: '#F34B7D', pct: 12 },
      { name: 'Other', color: '#516B8C', pct: 10 }
    ],
    totalContributions: days.reduce((s, d) => s + d.contributionCount, 0),
    days
  };
}

function computeStreaks(days) {
  let longest = 0, longestStart = '', longestEnd = '';
  let cur = 0, curStart = '';
  for (const d of days) {
    if (d.contributionCount > 0) {
      if (cur === 0) curStart = d.date;
      cur++;
      if (cur > longest) {
        longest = cur;
        longestStart = curStart;
        longestEnd = d.date;
      }
    } else {
      cur = 0;
    }
  }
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
  return { longest, longestStart, longestEnd, current, currentStart, currentEnd };
}

const streaks = computeStreaks(ghData.days);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
function fmtShortDate(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-').map(Number);
  if (!m || !d) return iso;
  return `${d} ${MONTHS[m - 1]}`;
}

// Font subsetting (cached locally in profile/fonts/JetBrainsMono-Regular.ttf)
let fontBuffer = null;
async function getFontBase64(text) {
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
  const uniqueChars = [...new Set(text + '0123456789.-:()/>+-_@~/$,&% ')].join('');
  const subset = await subsetFont(fontBuffer, uniqueChars, { targetFormat: 'woff2' });
  return subset.toString('base64');
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const shortHash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 7);

function iconPath(slug) {
  if (slug === 'linkedin') {
    return `<path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" fill="currentColor" />`;
  }
  if (slug === 'resume') {
    return `<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm0 2.5L17.5 8H14V4.5zM8 12h8v1.8H8V12zm0 3.6h8v1.8H8v-1.8zm0-7.2h4v1.8H8V8.4z" fill="currentColor" />`;
  }
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  const icon = simpleIcons[key];
  if (icon) return `<path d="${icon.path}" fill="currentColor" />`;
  return `<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>`;
}

// 5x7 Pixel Font for Header Name (includes R, T, H for SAMARTH)
const PIXEL_FONT = {
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  B: ['11110','10001','10001','11110','10001','10001','11110'],
  C: ['01110','10001','10000','10000','10000','10001','01110'],
  D: ['11100','10010','10001','10001','10001','10010','11100'],
  E: ['11111','10000','10000','11110','10000','10000','11111'],
  F: ['11111','10000','10000','11110','10000','10000','10000'],
  G: ['01110','10001','10000','10111','10001','10001','01110'],
  H: ['10001','10001','10001','11111','10001','10001','10001'],
  I: ['11111','00100','00100','00100','00100','00100','11111'],
  J: ['00111','00010','00010','00010','10010','10010','01100'],
  K: ['10001','10010','10100','11000','10100','10010','10001'],
  L: ['10000','10000','10000','10000','10000','10000','11111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  N: ['10001','11001','10101','10011','10001','10001','10001'],
  O: ['01110','10001','10001','10001','10001','10001','01110'],
  P: ['11110','10001','10001','11110','10000','10000','10000'],
  R: ['11110','10001','10001','11110','10100','10010','10001'],
  S: ['01111','10000','10000','01110','00001','00001','11110'],
  T: ['11111','00100','00100','00100','00100','00100','00100'],
  U: ['10001','10001','10001','10001','10001','10001','01110'],
  V: ['10001','10001','10001','10001','10001','01010','00100'],
  W: ['10001','10001','10001','10101','10101','11011','10001'],
  X: ['10001','10001','01010','00100','01010','10001','10001'],
  Y: ['10001','10001','01010','00100','00100','00100','00100'],
  Z: ['11111','00001','00010','00100','01000','10000','11111'],
  ' ': ['00000','00000','00000','00000','00000','00000','00000']
};

// Build 60x60 Gojo avatar grid combining tone + Sobel edge detection
const AVATAR_SIZE = 60;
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
        if (darkness < 0.35 && maxEdge > 0.22) {
          darkness = Math.max(darkness, Math.min(0.85, maxEdge * 0.9));
        }
        if (avgLum < 80 && maxLum > 140) {
          darkness = 0.42;
        }
        let shade = 0;
        if (darkness > 0.08) {
          shade = Math.min(6, Math.max(1, Math.round(darkness * 6)));
        }
        grid.push(shade);
      }
    }
    return grid;
  } catch {
    return Array.from({ length: AVATAR_SIZE * AVATAR_SIZE }, (_, i) => (i % 7));
  }
}

const avatarGrid = await getAvatarGrid();

async function wrapSvg(w, h, body, extraCss, fontText) {
  const fontB64 = await getFontBase64(fontText);
  const fontFace = fontB64
    ? `@font-face { font-family: 'JBMono'; src: url(data:font/woff2;base64,${fontB64}) format('woff2'); font-weight: 400 700; }`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">
<style>
${fontFace}
text { font-family: 'JBMono', ui-monospace, SFMono-Regular, Menlo, monospace; }
@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; opacity: 1 !important; transform: none !important; }
}
${extraCss}
</style>
${body}
</svg>`;
}

// Card 1: Header (1280x420) — Gojo 60x60 avatar + glowing SAMARTH inside GitHub contribution grid + whoami + blinking cursor
async function renderHeader(mode) {
  const t = config.theme[mode];
  const shades = t.avatarShades;
  const cell = 5, gap = 1, ox = 36, oy = 30;
  let avatarSvg = '';
  for (let y = 0; y < AVATAR_SIZE; y++) {
    for (let x = 0; x < AVATAR_SIZE; x++) {
      const idx = y * AVATAR_SIZE + x;
      const shade = avatarGrid[idx];
      const fill = shade === 0 ? t.levels[0] : shades[shade];
      const delay = ((x + y) * 0.012).toFixed(3);
      avatarSvg += `<rect x="${ox + x * (cell + gap)}" y="${oy + y * (cell + gap)}" width="${cell}" height="${cell}" rx="1.5" fill="${fill}" class="sq" style="animation-delay:${delay}s"/>`;
    }
  }

  const name = config.headerName.toUpperCase().slice(0, 8);
  const nx = 446, ny = 82, pSize = 13, pGap = 4, step = pSize + pGap;
  const textCols = name.length * 6 - 1;
  const padX = 2, padY = 1;
  const gridCols = textCols + padX * 2;
  const gridRows = 7 + padY * 2;
  const gridW = gridCols * step - pGap;
  const gridH = gridRows * step - pGap;

  const litSet = new Set();
  for (let c = 0; c < name.length; c++) {
    const ch = PIXEL_FONT[name[c]] || PIXEL_FONT[' '];
    for (let r = 0; r < 7; r++) {
      for (let col = 0; col < 5; col++) {
        if (ch[r][col] === '1') {
          litSet.add(`${padX + c * 6 + col},${padY + r}`);
        }
      }
    }
  }

  let nameSvg = `<rect x="${nx - 14}" y="${ny - 14}" width="${gridW + 28}" height="${gridH + 28}" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="1.5"/>`;
  for (let r = 0; r < gridRows; r++) {
    for (let col = 0; col < gridCols; col++) {
      const px = nx + col * step;
      const py = ny + r * step;
      const on = litSet.has(`${col},${r}`);
      if (on) {
        const delay = (0.15 + col * 0.032 + r * 0.015).toFixed(3);
        nameSvg += `<rect x="${px}" y="${py}" width="${pSize}" height="${pSize}" rx="3" fill="${t.levels[4]}" filter="url(#gojoGlow)" class="glow" style="animation-delay:${delay}s"/>`;
      } else {
        const noise = (col * 31 + r * 17 + col * r * 7) % 13;
        const fill = noise === 0 ? t.levels[2] : noise <= 2 ? t.levels[1] : t.levels[0];
        const op = noise === 0 ? '0.55' : noise <= 2 ? '0.68' : '0.88';
        nameSvg += `<rect x="${px}" y="${py}" width="${pSize}" height="${pSize}" rx="3" fill="${fill}" opacity="${op}" class="bgSq"/>`;
      }
    }
  }

  const promptText = `~/${config.username.toLowerCase()} $ whoami`;
  const handleText = `@${config.username}`;
  const cursorX = nx - 12 + handleText.length * 13.4 + 10;

  const defs = `
    <defs>
      <filter id="gojoGlow" x="-40%" y="-40%" width="180%" height="180%">
        <feGaussianBlur stdDeviation="${mode === 'dark' ? '2.4' : '1.4'}" result="blur"/>
        <feMerge>
          <feMergeNode in="blur"/>
          <feMergeNode in="SourceGraphic"/>
        </feMerge>
      </filter>
    </defs>
  `;

  const css = `
    .sq { opacity: 1; animation: pop 12s ease-in-out infinite; }
    .glow { opacity: 1; animation: shine 3.8s ease-in-out infinite; }
    .cursor { animation: blink 1.1s steps(2, start) infinite; }
    @keyframes pop { 0% { opacity: 0.25; } 12%, 82% { opacity: 1; } 94%, 100% { opacity: 0.25; } }
    @keyframes shine { 0%, 100% { opacity: 0.72; } 45%, 60% { opacity: 1; } }
    @keyframes blink { 0%, 49% { opacity: 1; } 50%, 100% { opacity: 0; } }
  `;
  const body = `
    ${defs}
    <rect x="1" y="1" width="1278" height="418" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    ${avatarSvg}
    <text x="${nx - 12}" y="48" font-size="20" fill="${t.muted}">${esc(promptText)}</text>
    ${nameSvg}
    <text x="${nx - 12}" y="296" font-size="32" font-weight="700" fill="${t.text}">${esc(config.role)}</text>
    <rect x="${nx - 12}" y="319" width="14" height="14" rx="3" fill="${t.levels[3]}"/>
    <text x="${nx + 12}" y="333" font-size="22" fill="${t.muted}">${esc(config.location)}</text>
    <text x="${nx - 12}" y="373" font-size="22" font-weight="700" fill="${t.levels[3]}">${esc(handleText)}</text>
    <rect x="${cursorX}" y="354" width="11" height="22" rx="2" fill="${t.levels[4]}" class="cursor"/>
  `;
  return wrapSvg(1280, 420, body, css, promptText + config.role + config.location + handleText);
}

// Card 2: About (git log --graph --oneline --decorate) with terminal squares, dotted line, (HEAD -> main) pill & REAL commit dates
async function renderAbout(mode) {
  const t = config.theme[mode];
  const entries = (ghData.recentCommits && ghData.recentCommits.length > 0)
    ? ghData.recentCommits.slice(0, 5)
    : config.about;
  const h = 98 + entries.length * 60;
  let rows = '';
  let textAll = 'git log --graph --oneline --decorate (HEAD -> main)';
  entries.forEach((item, i) => {
    const y = 114 + i * 60;
    const hash = item.hash || shortHash(item.message);
    const isHead = i === 0;
    const maxMsg = isHead ? 42 : 58;
    const label = item.repo ? `${item.repo}: ${item.message}` : item.message;
    const msg = label.length > maxMsg ? label.slice(0, maxMsg - 3).trimEnd() + '...' : label;
    const delay = (i * 0.24).toFixed(2);
    textAll += hash + msg + item.date;

    const headBadge = isHead
      ? `<rect x="184" y="${y - 21}" width="168" height="28" rx="14" fill="${t.levels[0]}" stroke="${t.levels[3]}" stroke-width="1.5"/>
         <text x="268" y="${y - 2}" font-size="15" font-weight="700" text-anchor="middle" fill="${t.levels[mode === 'dark' ? 4 : 4]}">(HEAD -&gt; main)</text>`
      : '';
    const msgX = isHead ? 368 : 184;
    const dotFill = isHead ? t.levels[4] : t.levels[3 - Math.min(2, i - 1)];

    rows += `
      <g class="row" style="animation-delay:${delay}s">
        <rect x="44" y="${y - 14}" width="15" height="15" rx="3" fill="${dotFill}"/>
        <text x="76" y="${y - 1}" font-size="20" font-weight="700" fill="${t.levels[3]}">${esc(hash)}</text>
        ${headBadge}
        <text x="${msgX}" y="${y - 1}" font-size="20" fill="${t.text}">${esc(msg)}</text>
        <text x="1236" y="${y - 1}" font-size="17" text-anchor="end" fill="${t.muted}">${esc(item.date)}</text>
      </g>`;
  });
  const css = `
    .row { animation: slideIn 11s ease-in-out infinite; }
    @keyframes slideIn { 0% { opacity: 0; transform: translateX(-8px); } 10%, 86% { opacity: 1; transform: translateX(0); } 96%, 100% { opacity: 0; } }
  `;
  const body = `
    <rect x="1" y="1" width="1278" height="${h - 2}" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <rect x="36" y="36" width="13" height="13" rx="3" fill="${t.levels[1]}"/>
    <rect x="56" y="36" width="13" height="13" rx="3" fill="${t.levels[2]}"/>
    <rect x="76" y="36" width="13" height="13" rx="3" fill="${t.levels[3]}"/>
    <text x="106" y="49" font-size="20" fill="${t.muted}">git log --graph --oneline --decorate</text>
    <line x1="51" y1="114" x2="51" y2="${h - 46}" stroke="${t.levels[2]}" stroke-width="3" stroke-dasharray="4 6" stroke-linecap="round"/>
    ${rows}
  `;
  return wrapSvg(1280, h, body, css, textAll);
}

// Card 3: Stack (~/stack + count badge)
async function renderStack(mode) {
  const t = config.theme[mode];
  const cols = 8, tile = 136, gap = 14, ox = 46, oy = 82;
  const rowsCount = Math.ceil(config.stack.length / cols);
  const h = oy + rowsCount * (tile + gap) + 24;
  let tiles = '', textAll = `~/stack ${config.stack.length} tools`;
  config.stack.forEach((s, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const x = ox + c * (tile + gap), y = oy + r * (tile + gap);
    const delay = (i * 0.06).toFixed(2);
    textAll += s.name;
    tiles += `
      <g class="tile" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="12" fill="${t.levels[0]}" stroke="${t.border}"/>
        <g transform="translate(${x + 52}, ${y + 26}) scale(1.35)" color="${t.levels[mode === 'dark' ? 3 : 4]}">${iconPath(s.icon)}</g>
        <text x="${x + tile / 2}" y="${y + 108}" font-size="18" text-anchor="middle" fill="${t.text}">${esc(s.name)}</text>
      </g>`;
  });
  const css = `
    .tile { transform-box: fill-box; transform-origin: center; animation: flipIn 12s ease-in-out infinite; }
    @keyframes flipIn { 0% { opacity: 0; transform: scaleY(0.2); } 10%, 86% { opacity: 1; transform: scaleY(1); } 96%, 100% { opacity: 0; } }
  `;
  const body = `
    <rect x="1" y="1" width="1278" height="${h - 2}" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="46" y="50" font-size="24" font-weight="700" fill="${t.text}">~/stack</text>
    <text x="1234" y="50" font-size="18" text-anchor="end" fill="${t.muted}">${config.stack.length} tools</text>
    ${tiles}
  `;
  return wrapSvg(1280, h, body, css, textAll);
}

// Card 4: Stats (~/stats with 12 mo / total sublabels)
async function renderStats(mode) {
  const t = config.theme[mode];
  const items = [
    ['commits', ghData.stats.commits, '12 mo'],
    ['PRs', ghData.stats.prs, '12 mo'],
    ['issues', ghData.stats.issues, '12 mo'],
    ['stars', ghData.stats.stars, 'total'],
    ['repos', ghData.stats.repos, 'total']
  ];
  let bars = '', textAll = '~/stats Sample data';
  const maxLog = Math.max(...items.map(([, v]) => Math.log10(v + 1)), 1);
  items.forEach(([label, val, sub], i) => {
    const x = 64 + i * 108;
    const blocks = Math.max(1, Math.round((Math.log10(val + 1) / maxLog) * 9));
    textAll += label + val + sub;
    for (let b = 0; b < blocks; b++) {
      const y = 252 - b * 17;
      const isTop = b === blocks - 1;
      const fill = isTop ? t.levels[4] : t.levels[Math.min(3, 1 + Math.floor((b / Math.max(1, blocks - 1)) * 3))];
      bars += `<rect x="${x}" y="${y}" width="56" height="13" rx="3" fill="${fill}" class="blk" style="animation-delay:${(i * 0.1 + b * 0.045).toFixed(2)}s"/>`;
    }
    bars += `<text x="${x + 28}" y="${252 - blocks * 17 - 4}" font-size="22" font-weight="700" text-anchor="middle" fill="${t.text}">${val}</text>`;
    bars += `<text x="${x + 28}" y="292" font-size="18" text-anchor="middle" fill="${t.text}">${label}</text>`;
    bars += `<text x="${x + 28}" y="316" font-size="14" text-anchor="middle" fill="${t.muted}">${sub}</text>`;
  });
  const badge = ghData.isSample
    ? `<rect x="498" y="24" width="96" height="24" rx="8" fill="${t.levels[0]}" stroke="${t.border}"/><text x="546" y="40" font-size="12" text-anchor="middle" fill="${t.muted}">Sample data</text>`
    : '';
  const css = `
    .blk { animation: drop 11s ease-in-out infinite; }
    @keyframes drop { 0% { opacity: 0; transform: translateY(-10px); } 12%, 86% { opacity: 1; transform: translateY(0); } 96%, 100% { opacity: 0; } }
  `;
  const body = `
    <rect x="1" y="1" width="628" height="348" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="48" font-size="24" font-weight="700" fill="${t.text}">~/stats</text>
    ${badge}
    ${bars}
  `;
  return wrapSvg(630, 350, body, css, textAll);
}

// Card 5: Languages (~/languages — cohesive monochrome Gojo Blue ramp!)
async function renderLanguages(mode) {
  const t = config.theme[mode];
  const ramp = mode === 'dark'
    ? ['#74C8FF', '#2699FF', '#1B6BC4', '#153E6E', '#1A2B42', '#131F30']
    : ['#0B4F9C', '#1E88E5', '#5EAFFF', '#96C9FF', '#C2DEFC', '#E4EEF9'];

  const cells = [];
  ghData.languages.forEach((l, li) => {
    const color = ramp[Math.min(ramp.length - 1, li)];
    for (let k = 0; k < l.pct && cells.length < 100; k++) cells.push({ color });
  });
  while (cells.length < 100) cells.push({ color: t.levels[0] });

  let grid = '', legend = '', textAll = '~/languages Sample data';
  cells.forEach((c, i) => {
    const x = 36 + (i % 10) * 24, y = 80 + Math.floor(i / 10) * 24;
    grid += `<rect x="${x}" y="${y}" width="20" height="20" rx="3" fill="${c.color}" class="cell" style="animation-delay:${(i * 0.012).toFixed(3)}s"/>`;
  });
  ghData.languages.slice(0, 6).forEach((l, i) => {
    const color = ramp[Math.min(ramp.length - 1, i)];
    const y = 104 + i * 38;
    textAll += l.name + l.pct + '%';
    legend += `<rect x="306" y="${y - 16}" width="18" height="18" rx="4" fill="${color}"/>
      <text x="336" y="${y}" font-size="20" fill="${t.text}">${esc(l.name)}</text>
      <text x="588" y="${y}" font-size="20" font-weight="700" text-anchor="end" fill="${t.levels[mode === 'dark' ? 3 : 4]}">${l.pct}%</text>`;
  });
  const badge = ghData.isSample
    ? `<rect x="498" y="24" width="96" height="24" rx="8" fill="${t.levels[0]}" stroke="${t.border}"/><text x="546" y="40" font-size="12" text-anchor="middle" fill="${t.muted}">Sample data</text>`
    : '';
  const css = `
    .cell { animation: fillCell 12s ease-in-out infinite; }
    @keyframes fillCell { 0% { opacity: 0.12; } 15%, 86% { opacity: 1; } 96%, 100% { opacity: 0.12; } }
  `;
  const body = `
    <rect x="1" y="1" width="628" height="348" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="48" font-size="24" font-weight="700" fill="${t.text}">~/languages</text>
    ${badge}
    ${grid}
    ${legend}
  `;
  return wrapSvg(630, 350, body, css, textAll);
}

// Card 6: Streak (~/streak with month labels, legend, outlined longest streak, right-side vertical stats)
async function renderStreak(mode) {
  const t = config.theme[mode];
  const days = ghData.days.slice(-364);
  const firstDate = days[0]?.date || '';
  const lastDate = days[days.length - 1]?.date || '';

  let grid = '';
  let monthLabels = '';
  let lastMonth = -1;
  const gx = 38, gy = 98, cSize = 14, cStep = 17;

  days.forEach((d, i) => {
    const col = Math.floor(i / 7), row = i % 7;
    const x = gx + col * cStep, y = gy + row * cStep;
    if (row === 0 && d.date) {
      const m = parseInt(d.date.slice(5, 7), 10) - 1;
      if (m !== lastMonth) {
        monthLabels += `<text x="${x}" y="84" font-size="14" fill="${t.muted}">${MONTHS[m]}</text>`;
        lastMonth = m;
      }
    }
    const lvl = d.contributionLevel === 'FOURTH_QUARTILE' ? 4 : d.contributionLevel === 'THIRD_QUARTILE' ? 3 : d.contributionLevel === 'SECOND_QUARTILE' ? 2 : d.contributionLevel === 'FIRST_QUARTILE' ? 1 : 0;
    const inLongest = d.date >= streaks.longestStart && d.date <= streaks.longestEnd && d.contributionCount > 0;
    const strokeAttr = inLongest ? ` stroke="${mode === 'dark' ? '#E6F4FF' : '#0A1628'}" stroke-width="1.4"` : '';
    const fill = inLongest ? t.levels[4] : t.levels[lvl];
    grid += `<rect x="${x}" y="${y}" width="${cSize}" height="${cSize}" rx="3" fill="${fill}"${strokeAttr} class="${inLongest ? 'streak' : 'day'}" style="animation-delay:${(col * 0.02).toFixed(3)}s"/>`;
  });

  // Less -> more legend
  const legendSwatches = t.levels.map((col, i) =>
    `<rect x="${92 + i * 20}" y="236" width="15" height="15" rx="3" fill="${col}"/>`
  ).join('');
  const legendSvg = `
    <text x="${gx}" y="249" font-size="15" fill="${t.muted}">less</text>
    ${legendSwatches}
    <text x="200" y="249" font-size="15" fill="${t.muted}">more</text>
    <rect x="${gx}" y="272" width="16" height="16" rx="3" fill="${t.levels[4]}" stroke="${mode === 'dark' ? '#E6F4FF' : '#0A1628'}" stroke-width="1.2"/>
    <text x="${gx + 28}" y="286" font-size="17" fill="${t.muted}">longest streak: ${streaks.longest} days, ${fmtDate(streaks.longestStart)} – ${fmtDate(streaks.longestEnd)}</text>
  `;

  const rangeText = `${fmtDate(firstDate)} – ${fmtDate(lastDate)}`;
  const curSub = streaks.current > 0
    ? `${fmtShortDate(streaks.currentStart)} – ${fmtShortDate(streaks.currentEnd)}`
    : 'no active streak';
  const badge = ghData.isSample
    ? `<rect x="1146" y="24" width="96" height="24" rx="8" fill="${t.levels[0]}" stroke="${t.border}"/><text x="1194" y="40" font-size="12" text-anchor="middle" fill="${t.muted}">Sample data</text>`
    : '';

  const css = `
    .day { animation: fadeDay 13s ease-in-out infinite; }
    .streak { animation: pulseStreak 13s ease-in-out infinite; }
    @keyframes fadeDay { 0% { opacity: 0.25; } 12%, 86% { opacity: 1; } 96%, 100% { opacity: 0.25; } }
    @keyframes pulseStreak { 0%, 15% { opacity: 0.4; } 30%, 82% { opacity: 1; } 96%, 100% { opacity: 0.4; } }
  `;
  const textAll = `~/streak less more total contributions current streak longest streak no active streak days ${ghData.totalContributions} ${streaks.current} ${streaks.longest} ${rangeText} ${fmtDate(streaks.longestStart)} ${fmtDate(streaks.longestEnd)} ${curSub} ${MONTHS.join('')}`;

  const body = `
    <rect x="1" y="1" width="1278" height="324" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="${gx}" y="48" font-size="24" font-weight="700" fill="${t.text}">~/streak</text>
    ${badge}
    ${monthLabels}
    ${grid}
    ${legendSvg}
    <g transform="translate(968, 70)">
      <text x="0" y="0" font-size="36" font-weight="700" fill="${t.text}">${ghData.totalContributions}</text>
      <text x="0" y="26" font-size="17" fill="${t.muted}">total contributions</text>
      <text x="0" y="46" font-size="14" fill="${t.muted}">${esc(rangeText)}</text>
      <line x1="0" y1="62" x2="270" y2="62" stroke="${t.border}" stroke-width="1"/>
      <text x="0" y="102" font-size="36" font-weight="700" fill="${t.text}">${streaks.current}</text>
      <text x="0" y="126" font-size="17" fill="${t.muted}">current streak</text>
      <text x="0" y="146" font-size="14" fill="${t.muted}">${esc(curSub)}</text>
      <line x1="0" y1="162" x2="270" y2="162" stroke="${t.border}" stroke-width="1"/>
      <text x="0" y="200" font-size="36" font-weight="700" fill="${t.levels[mode === 'dark' ? 3 : 4]}">${streaks.longest}</text>
      <text x="0" y="224" font-size="17" fill="${t.muted}">longest streak</text>
      <text x="0" y="244" font-size="14" fill="${t.muted}">${esc(fmtDate(streaks.longestStart))} – ${esc(fmtDate(streaks.longestEnd))}</text>
    </g>
  `;
  return wrapSvg(1280, 326, body, css, textAll);
}

// Card 7: Projects heading + clickable half-width cards with mini activity grid & wrapped text
async function renderProjectsHeading(mode) {
  const t = config.theme[mode];
  const body = `
    <rect x="1" y="1" width="1278" height="66" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="42" font-size="24" font-weight="700" fill="${t.text}">$ ls -l projects/</text>
    <text x="1244" y="42" font-size="17" text-anchor="end" fill="${t.muted}">${config.projects.length} projects</text>
  `;
  return wrapSvg(1280, 68, body, '', `$ ls -l projects/ ${config.projects.length} projects`);
}

function wrapText(text, maxChars = 46, maxLines = 3) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= maxChars) line += ' ' + word;
    else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWords).join(' ');
  if (lines.length < maxLines && remaining) {
    lines.push(remaining.length > maxChars ? remaining.slice(0, maxChars - 3).trimEnd() + '...' : remaining);
  }
  return lines;
}

async function renderProject(p, mode, index = 0) {
  const t = config.theme[mode];
  // Decorative mini 6x3 blue contribution grid top-right
  let miniGrid = '';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      const seed = ((index + 1) * 29 + r * 17 + c * 11) % 5;
      const fill = t.levels[seed];
      miniGrid += `<rect x="${516 + c * 13}" y="${28 + r * 13}" width="10" height="10" rx="2" fill="${fill}"/>`;
    }
  }

  const lines = wrapText(p.description, 45, 3);
  const descSvg = `<text x="36" y="92" font-size="17" fill="${t.muted}">${lines.map((l, i) => `<tspan x="36" dy="${i === 0 ? 0 : 24}">${esc(l)}</tspan>`).join('')}</text>`;

  // Language dot inline before tag pills
  const langW = Math.max(76, p.language.length * 10 + 28);
  const langSvg = `
    <rect x="36" y="176" width="13" height="13" rx="3" fill="${t.levels[mode === 'dark' ? 3 : 4]}"/>
    <text x="58" y="188" font-size="15" fill="${t.muted}">${esc(p.language)}</text>
  `;
  let tx = 36 + langW + 14;
  const tags = p.tags.map(tag => {
    const w = Math.max(66, tag.length * 9.5 + 24);
    const svg = `<rect x="${tx}" y="168" width="${w}" height="28" rx="7" fill="${t.levels[0]}" stroke="${t.border}"/>
      <text x="${tx + w / 2}" y="187" font-size="14" text-anchor="middle" fill="${t.text}">${esc(tag)}</text>`;
    tx += w + 8;
    return svg;
  }).join('');

  const body = `
    <rect x="1" y="1" width="628" height="218" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="50" font-size="24" font-weight="700" fill="${t.levels[mode === 'dark' ? 3 : 4]}">${esc(p.name)}</text>
    ${miniGrid}
    ${descSvg}
    ${langSvg}
    ${tags}
  `;
  return wrapSvg(630, 220, body, '', p.name + p.description + p.language + p.tags.join(''));
}

// Card 8: Link button (300x72)
async function renderLink(link, mode) {
  const t = config.theme[mode];
  const body = `
    <rect x="1" y="1" width="298" height="70" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <g transform="translate(70, 24) scale(1.05)" color="${t.levels[mode === 'dark' ? 3 : 4]}">${iconPath(link.icon)}</g>
    <text x="110" y="44" font-size="21" font-weight="700" fill="${t.text}">${esc(link.name)}</text>
  `;
  return wrapSvg(300, 72, body, '', link.name);
}

// Card 9: Footer (1280x136) — full-width progress bar + 100% + Everything up-to-date
async function renderFooter(mode) {
  const t = config.theme[mode];
  const segs = 46;
  let bar = '';
  for (let i = 0; i < segs; i++) {
    const isTip = i >= segs - 4;
    const fill = isTip ? t.levels[4] : t.levels[3];
    bar += `<rect x="${36 + i * 21}" y="60" width="17" height="19" rx="3" fill="${fill}" class="seg" style="animation-delay:${(i * 0.035).toFixed(3)}s"/>`;
  }
  const css = `
    .seg { animation: load 10s ease-in-out infinite; }
    @keyframes load { 0% { opacity: 0.18; } 18%, 85% { opacity: 1; } 96%, 100% { opacity: 0.18; } }
  `;
  const body = `
    <rect x="1" y="1" width="1278" height="134" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="40" font-size="22" font-weight="700" fill="${t.levels[mode === 'dark' ? 3 : 4]}">$</text>
    <text x="58" y="40" font-size="22" font-weight="700" fill="${t.text}">git push origin main</text>
    ${bar}
    <text x="${36 + segs * 21 + 10}" y="76" font-size="17" font-weight="700" fill="${t.levels[mode === 'dark' ? 3 : 4]}">100%</text>
    <rect x="36" y="96" width="15" height="15" rx="3" fill="${t.levels[4]}"/>
    <text x="62" y="110" font-size="20" font-weight="700" fill="${t.text}">Everything up-to-date</text>
  `;
  return wrapSvg(1280, 136, body, css, '$ git push origin main 100% Everything up-to-date');
}

// Render all cards in light and dark
for (const mode of ['light', 'dark']) {
  await fs.writeFile(path.join(cardsDir, `header-${mode}.svg`), await renderHeader(mode));
  await fs.writeFile(path.join(cardsDir, `about-${mode}.svg`), await renderAbout(mode));
  await fs.writeFile(path.join(cardsDir, `stack-${mode}.svg`), await renderStack(mode));
  await fs.writeFile(path.join(cardsDir, `stats-${mode}.svg`), await renderStats(mode));
  await fs.writeFile(path.join(cardsDir, `languages-${mode}.svg`), await renderLanguages(mode));
  await fs.writeFile(path.join(cardsDir, `streak-${mode}.svg`), await renderStreak(mode));
  await fs.writeFile(path.join(cardsDir, `projects-heading-${mode}.svg`), await renderProjectsHeading(mode));
  await fs.writeFile(path.join(cardsDir, `footer-${mode}.svg`), await renderFooter(mode));
  for (let i = 0; i < config.projects.length; i++) {
    await fs.writeFile(path.join(cardsDir, `project-${i + 1}-${mode}.svg`), await renderProject(config.projects[i], mode, i));
  }
  for (let i = 0; i < config.links.length; i++) {
    const slug = config.links[i].name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    await fs.writeFile(path.join(cardsDir, `link-${slug}-${mode}.svg`), await renderLink(config.links[i], mode));
  }
}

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
  ${config.links.map(l => {
    const slug = l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return `<a href="${esc(l.url)}">${pic(`link-${slug}`, l.name, `${Math.floor(94 / config.links.length)}%`)}</a>`;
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

const previewLinks = config.links.map(l => {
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
    .row { display: flex; justify-content: space-between; gap: 2%; }
    img { width: 100%; height: auto; display: block; }
    .half { width: 49%; display: block; transition: transform 0.15s ease; }
    .btn { flex: 1; display: block; transition: transform 0.15s ease; }
    a.half:hover, a.btn:hover { transform: translateY(-2px); }
    button { margin-bottom: 16px; padding: 8px 14px; cursor: pointer; }
  </style>
</head>
<body>
  <div class="container">
    <div><button onclick="toggleTheme()">Toggle Light / Dark</button></div>
    <img data-card="header" src="profile/cards/header-light.svg" />
    <img data-card="about" src="profile/cards/about-light.svg" />
    <img data-card="stack" src="profile/cards/stack-light.svg" />
    <div class="row">
      <div class="half"><img data-card="stats" src="profile/cards/stats-light.svg" /></div>
      <div class="half"><img data-card="languages" src="profile/cards/languages-light.svg" /></div>
    </div>
    <img data-card="streak" src="profile/cards/streak-light.svg" />
    <img data-card="projects-heading" src="profile/cards/projects-heading-light.svg" />
    ${previewProjectRows.join('\n    ')}
    <div class="row">
      ${previewLinks}
    </div>
    <img data-card="footer" src="profile/cards/footer-light.svg" />
  </div>
  <script>
    let mode = 'light';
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
console.log('Rendered merged Gojo Blue SVGs into profile/cards/ and updated README.md & preview.html.');
