import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const config = JSON.parse(await fs.readFile('profile/config.json', 'utf8'));
const cardsDir = path.resolve('profile/cards');
await fs.mkdir(cardsDir, { recursive: true });

// Load GitHub data or fallback to clearly marked sample data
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

// Compute streaks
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

// Font subsetting (downloads JetBrains Mono once if not cached locally)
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
  const uniqueChars = [...new Set(text + '0123456789.-:()/>+- ')].join('');
  const subset = await subsetFont(fontBuffer, uniqueChars, { targetFormat: 'woff2' });
  return subset.toString('base64');
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const shortHash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 7);

function iconPath(slug) {
  if (slug === 'linkedin') {
    return `<path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" fill="currentColor" />`;
  }
  const key = 'si' + slug.charAt(0).toUpperCase() + slug.slice(1);
  const icon = simpleIcons[key];
  if (icon) return `<path d="${icon.path}" fill="currentColor" />`;
  return `<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>`;
}

// 5x7 Pixel Font for Header Name
const PIXEL_FONT = {
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  B: ['11110','10001','10001','11110','10001','10001','11110'],
  C: ['01110','10001','10000','10000','10000','10001','01110'],
  D: ['11100','10010','10001','10001','10001','10010','11100'],
  E: ['11111','10000','10000','11110','10000','10000','11111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  O: ['01110','10001','10001','10001','10001','10001','01110'],
  S: ['01111','10000','10000','01110','00001','00001','11110'],
  ' ': ['00000','00000','00000','00000','00000','00000','00000']
};

// Build 60x60 avatar grid combining tone + edge detection so thin line art (hair/creases) stays crisp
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

    // Precompute Sobel edge strength at high resolution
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
        let sumLum = 0;
        let maxEdge = 0;
        let minLum = 255;
        let maxLum = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const xx = x * 2 + dx;
            const yy = y * 2 + dy;
            const lum = data[yy * hi + xx];
            sumLum += lum;
            if (lum < minLum) minLum = lum;
            if (lum > maxLum) maxLum = lum;
            const e = edge[yy * hi + xx];
            if (e > maxEdge) maxEdge = e;
          }
        }
        const avgLum = sumLum / 4;
        let darkness = (255 - avgLum) / 255; // 0 = white bg, 1 = pure black shirt

        // Boost crisp dark outlines on bright areas (hair spikes, ear, jawline)
        if (darkness < 0.35 && maxEdge > 0.22) {
          darkness = Math.max(darkness, Math.min(0.85, maxEdge * 0.9));
        }

        // Preserve white highlight crease lines inside the dark shirt
        if (avgLum < 80 && maxLum > 140) {
          darkness = 0.42;
        }

        // Map to shade 0..6 (keep pure white background cleanly at 0)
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

// Card 1: Header (1280x420)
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
  const nx = 446, ny = 68, pSize = 13, pGap = 4, step = pSize + pGap;
  const textCols = name.length * 6 - 1;
  const padX = 2, padY = 1;
  const gridCols = textCols + padX * 2;
  const gridRows = 7 + padY * 2;
  const gridW = gridCols * step - pGap;
  const gridH = gridRows * step - pGap;

  // Build lookup of lit cells for the username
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
        const delay = (0.15 + col * 0.035 + r * 0.015).toFixed(3);
        nameSvg += `<rect x="${px}" y="${py}" width="${pSize}" height="${pSize}" rx="3" fill="${t.levels[4]}" filter="url(#gojoGlow)" class="glow" style="animation-delay:${delay}s"/>`;
      } else {
        // Subtle deterministic background contribution texture (mostly level 0, rare dim level 1)
        const noise = (col * 31 + r * 17 + col * r * 7) % 19;
        const fill = noise === 0 ? t.levels[1] : t.levels[0];
        const op = noise === 0 ? '0.65' : '0.85';
        nameSvg += `<rect x="${px}" y="${py}" width="${pSize}" height="${pSize}" rx="3" fill="${fill}" opacity="${op}" class="bgSq"/>`;
      }
    }
  }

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
    @keyframes pop { 0% { opacity: 0.25; } 12%, 82% { opacity: 1; } 94%, 100% { opacity: 0.25; } }
    @keyframes shine { 0%, 100% { opacity: 0.72; } 45%, 60% { opacity: 1; } }
  `;
  const body = `
    ${defs}
    <rect x="1" y="1" width="1278" height="418" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    ${avatarSvg}
    ${nameSvg}
    <text x="${nx}" y="286" font-size="28" font-weight="700" fill="${t.text}">${esc(config.role)}</text>
    <text x="${nx}" y="326" font-size="20" fill="${t.muted}">${esc(config.location)}  ·  @${esc(config.username)}</text>
  `;
  return wrapSvg(1280, 420, body, css, config.role + config.location + config.username);
}

// Card 2: About (git log --graph)
async function renderAbout(mode) {
  const t = config.theme[mode];
  const entries = (ghData.recentCommits && ghData.recentCommits.length > 0)
    ? ghData.recentCommits.slice(0, 5)
    : config.about;
  const h = 80 + entries.length * 56;
  let rows = '';
  let textAll = 'git log --graph --oneline (HEAD -> main)';
  entries.forEach((item, i) => {
    const y = 92 + i * 56;
    const hash = item.hash || shortHash(item.message);
    const head = i === 0 ? ' (HEAD -> main)' : '';
    const maxMsg = i === 0 ? 64 : 80;
    const label = item.repo ? `${item.repo}: ${item.message}` : item.message;
    const msg = label.length > maxMsg ? label.slice(0, maxMsg - 3).trimEnd() + '...' : label;
    const delay = (i * 0.28).toFixed(2);
    textAll += hash + msg + item.date;
    rows += `
      <g class="row" style="animation-delay:${delay}s">
        <rect x="44" y="${y - 12}" width="12" height="12" rx="3" fill="${t.levels[4 - Math.min(3, i)]}"/>
        <text x="74" y="${y - 1}" font-size="16" fill="${t.levels[3]}">${esc(hash)}</text>
        <text x="160" y="${y - 1}" font-size="16" fill="${t.text}">${esc(msg)}<tspan fill="${t.levels[4]}">${esc(head)}</tspan></text>
        <text x="1236" y="${y - 1}" font-size="14" text-anchor="end" fill="${t.muted}">${esc(item.date)}</text>
      </g>`;
  });
  const css = `
    .row { animation: slideIn 11s ease-in-out infinite; }
    .line { stroke-dasharray: 500; animation: drawLine 11s ease-in-out infinite; }
    @keyframes slideIn { 0% { opacity: 0; transform: translateX(-8px); } 12%, 84% { opacity: 1; transform: translateX(0); } 96%, 100% { opacity: 0; } }
    @keyframes drawLine { 0% { stroke-dashoffset: 500; } 20%, 85% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: 500; } }
  `;
  const body = `
    <rect x="1" y="1" width="1278" height="${h - 2}" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="44" font-size="16" font-weight="700" fill="${t.muted}">$ git log --graph --oneline</text>
    <line x1="50" y1="80" x2="50" y2="${h - 46}" stroke="${t.levels[2]}" stroke-width="3" class="line"/>
    ${rows}
  `;
  return wrapSvg(1280, h, body, css, textAll);
}

// Card 3: Stack (8 tiles per row)
async function renderStack(mode) {
  const t = config.theme[mode];
  const cols = 8, tile = 136, gap = 14, ox = 46, oy = 72;
  const rowsCount = Math.ceil(config.stack.length / cols);
  const h = oy + rowsCount * (tile + gap) + 24;
  let tiles = '', textAll = 'Stack';
  config.stack.forEach((s, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const x = ox + c * (tile + gap), y = oy + r * (tile + gap);
    const delay = (i * 0.08).toFixed(2);
    textAll += s.name;
    tiles += `
      <g class="tile" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="12" fill="${t.levels[0]}" stroke="${t.border}"/>
        <g transform="translate(${x + 52}, ${y + 28}) scale(1.35)" color="${t.levels[4]}">${iconPath(s.icon)}</g>
        <text x="${x + tile / 2}" y="${y + 106}" font-size="15" text-anchor="middle" fill="${t.text}">${esc(s.name)}</text>
      </g>`;
  });
  const css = `
    .tile { transform-box: fill-box; transform-origin: center; animation: flipIn 12s ease-in-out infinite; }
    @keyframes flipIn { 0% { opacity: 0; transform: scaleY(0.2); } 10%, 84% { opacity: 1; transform: scaleY(1); } 96%, 100% { opacity: 0; } }
  `;
  const body = `
    <rect x="1" y="1" width="1278" height="${h - 2}" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="46" y="44" font-size="16" font-weight="700" fill="${t.muted}">Stack</text>
    ${tiles}
  `;
  return wrapSvg(1280, h, body, css, textAll);
}

// Card 4: Stats (half width 630)
async function renderStats(mode) {
  const t = config.theme[mode];
  const items = [
    ['Commits', ghData.stats.commits],
    ['PRs', ghData.stats.prs],
    ['Issues', ghData.stats.issues],
    ['Stars', ghData.stats.stars],
    ['Repos', ghData.stats.repos]
  ];
  let bars = '', textAll = 'GitHub Stats Sample data';
  const maxLog = Math.max(...items.map(([, v]) => Math.log10(v + 1)), 1);
  items.forEach(([label, val], i) => {
    const x = 64 + i * 108;
    const blocks = Math.max(1, Math.round((Math.log10(val + 1) / maxLog) * 10));
    textAll += label + val;
    for (let b = 0; b < blocks; b++) {
      const y = 264 - b * 18;
      const fill = t.levels[Math.min(4, 1 + Math.floor((b / 10) * 4))];
      bars += `<rect x="${x}" y="${y}" width="56" height="14" rx="3" fill="${fill}" class="blk" style="animation-delay:${(i * 0.1 + b * 0.05).toFixed(2)}s"/>`;
    }
    bars += `<text x="${x + 28}" y="${264 - blocks * 18}" font-size="16" font-weight="700" text-anchor="middle" fill="${t.text}">${val}</text>`;
    bars += `<text x="${x + 28}" y="302" font-size="14" text-anchor="middle" fill="${t.muted}">${label}</text>`;
  });
  const badge = ghData.isSample ? `<text x="594" y="42" font-size="12" text-anchor="end" fill="${t.muted}">Sample data</text>` : '';
  const css = `
    .blk { animation: drop 11s ease-in-out infinite; }
    @keyframes drop { 0% { opacity: 0; transform: translateY(-12px); } 12%, 85% { opacity: 1; transform: translateY(0); } 96%, 100% { opacity: 0; } }
  `;
  const body = `
    <rect x="1" y="1" width="628" height="338" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="44" font-size="16" font-weight="700" fill="${t.muted}">Stats (log scale)</text>
    ${badge}
    ${bars}
  `;
  return wrapSvg(630, 340, body, css, textAll + 'Stats (log scale)');
}

// Card 5: Languages (half width 630, 10x10 grid)
async function renderLanguages(mode) {
  const t = config.theme[mode];
  const cells = [];
  ghData.languages.forEach((l, li) => {
    for (let k = 0; k < l.pct && cells.length < 100; k++) cells.push({ color: l.color || t.levels[(li % 4) + 1] });
  });
  while (cells.length < 100) cells.push({ color: t.levels[0] });
  let grid = '', legend = '', textAll = 'Languages Sample data';
  cells.forEach((c, i) => {
    const x = 36 + (i % 10) * 23, y = 78 + Math.floor(i / 10) * 23;
    grid += `<rect x="${x}" y="${y}" width="19" height="19" rx="3" fill="${c.color}" class="cell" style="animation-delay:${(i * 0.015).toFixed(3)}s"/>`;
  });
  ghData.languages.forEach((l, i) => {
    const y = 104 + i * 38;
    textAll += l.name + l.pct + '%';
    legend += `<rect x="300" y="${y - 12}" width="14" height="14" rx="3" fill="${l.color}"/>
      <text x="326" y="${y}" font-size="16" fill="${t.text}">${esc(l.name)}</text>
      <text x="580" y="${y}" font-size="16" text-anchor="end" fill="${t.muted}">${l.pct}%</text>`;
  });
  const badge = ghData.isSample ? `<text x="594" y="42" font-size="12" text-anchor="end" fill="${t.muted}">Sample data</text>` : '';
  const css = `
    .cell { animation: fillCell 12s ease-in-out infinite; }
    @keyframes fillCell { 0% { opacity: 0.1; } 15%, 84% { opacity: 1; } 96%, 100% { opacity: 0.1; } }
  `;
  const body = `
    <rect x="1" y="1" width="628" height="338" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="44" font-size="16" font-weight="700" fill="${t.muted}">Languages (1 square = 1%)</text>
    ${badge}
    ${grid}
    ${legend}
  `;
  return wrapSvg(630, 340, body, css, textAll + '(1 square = 1%)');
}

// Card 6: Streak (full width 1280)
async function renderStreak(mode) {
  const t = config.theme[mode];
  let grid = '';
  const days = ghData.days.slice(-364);
  days.forEach((d, i) => {
    const col = Math.floor(i / 7), row = i % 7;
    const x = 36 + col * 16, y = 76 + row * 16;
    const lvl = d.contributionLevel === 'FOURTH_QUARTILE' ? 4 : d.contributionLevel === 'THIRD_QUARTILE' ? 3 : d.contributionLevel === 'SECOND_QUARTILE' ? 2 : d.contributionLevel === 'FIRST_QUARTILE' ? 1 : 0;
    const inLongest = d.date >= streaks.longestStart && d.date <= streaks.longestEnd && d.contributionCount > 0;
    grid += `<rect x="${x}" y="${y}" width="13" height="13" rx="2" fill="${t.levels[lvl]}" class="${inLongest ? 'streak' : 'day'}" style="animation-delay:${(col * 0.025).toFixed(3)}s"/>`;
  });
  const badge = ghData.isSample ? `<text x="1244" y="44" font-size="12" text-anchor="end" fill="${t.muted}">Sample data</text>` : '';
  const css = `
    .day { animation: fadeDay 13s ease-in-out infinite; }
    .streak { animation: pulseStreak 13s ease-in-out infinite; }
    @keyframes fadeDay { 0% { opacity: 0.2; } 12%, 86% { opacity: 1; } 96%, 100% { opacity: 0.2; } }
    @keyframes pulseStreak { 0%, 15% { opacity: 0.25; } 30%, 82% { opacity: 1; } 96%, 100% { opacity: 0.25; } }
  `;
  const textAll = `Contributions Streak Total Current Longest ${ghData.totalContributions} ${streaks.current} ${streaks.longest} ${streaks.longestStart} ${streaks.longestEnd}`;
  const body = `
    <rect x="1" y="1" width="1278" height="228" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="44" font-size="16" font-weight="700" fill="${t.muted}">Contribution Streak</text>
    ${badge}
    ${grid}
    <g transform="translate(910, 86)">
      <text x="0" y="0" font-size="14" fill="${t.muted}">Total</text>
      <text x="0" y="28" font-size="26" font-weight="700" fill="${t.text}">${ghData.totalContributions}</text>
      <text x="120" y="0" font-size="14" fill="${t.muted}">Current</text>
      <text x="120" y="28" font-size="26" font-weight="700" fill="${t.levels[4]}">${streaks.current}d</text>
      <text x="235" y="0" font-size="14" fill="${t.muted}">Longest</text>
      <text x="235" y="28" font-size="26" font-weight="700" fill="${t.levels[3]}">${streaks.longest}d</text>
      <text x="0" y="72" font-size="12" fill="${t.muted}">Longest: ${streaks.longestStart} to ${streaks.longestEnd}</text>
    </g>
  `;
  return wrapSvg(1280, 230, body, css, textAll);
}

// Card 7: Projects heading + 4 half-width cards
async function renderProjectsHeading(mode) {
  const t = config.theme[mode];
  const body = `
    <rect x="1" y="1" width="1278" height="58" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="36" font-size="18" font-weight="700" fill="${t.text}">$ ls -l projects/</text>
  `;
  return wrapSvg(1280, 60, body, '', '$ ls -l projects/');
}

function wrapText(text, maxChars = 60, maxLines = 3) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line) {
      line = word;
    } else if ((line + ' ' + word).length <= maxChars) {
      line += ' ' + word;
    } else {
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

async function renderProject(p, mode) {
  const t = config.theme[mode];
  const tags = p.tags.map((tag, i) => {
    const tx = 36 + i * 112;
    return `<rect x="${tx}" y="146" width="100" height="26" rx="6" fill="${t.levels[0]}" stroke="${t.border}"/>
      <text x="${tx + 50}" y="164" font-size="12" text-anchor="middle" fill="${t.levels[4]}">${esc(tag)}</text>`;
  }).join('');
  const lines = wrapText(p.description, 58, 3);
  const descSvg = `<text x="36" y="84" font-size="14" fill="${t.text}">${lines.map((l, i) => `<tspan x="36" dy="${i === 0 ? 0 : 21}">${esc(l)}</tspan>`).join('')}</text>`;
  const body = `
    <rect x="1" y="1" width="628" height="198" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="48" font-size="20" font-weight="700" fill="${t.levels[4]}">${esc(p.name)}</text>
    ${descSvg}
    <circle cx="590" cy="42" r="7" fill="${p.languageColor}"/>
    <text x="574" y="47" font-size="13" text-anchor="end" fill="${t.muted}">${esc(p.language)}</text>
    ${tags}
  `;
  return wrapSvg(630, 200, body, '', p.name + p.description + p.language + p.tags.join(''));
}

// Card 8: Link button (300x68)
async function renderLink(link, mode) {
  const t = config.theme[mode];
  const body = `
    <rect x="1" y="1" width="298" height="66" rx="12" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <g transform="translate(86, 22) scale(1)" color="${t.levels[4]}">${iconPath(link.icon)}</g>
    <text x="122" y="40" font-size="18" font-weight="700" fill="${t.text}">${esc(link.name)}</text>
  `;
  return wrapSvg(300, 68, body, '', link.name);
}

// Card 9: Footer (1280x96)
async function renderFooter(mode) {
  const t = config.theme[mode];
  let bar = '';
  for (let i = 0; i < 40; i++) {
    bar += `<rect x="${36 + i * 24}" y="52" width="18" height="18" rx="3" fill="${t.levels[Math.min(4, 1 + Math.floor((i / 40) * 4))]}" class="seg" style="animation-delay:${(i * 0.05).toFixed(2)}s"/>`;
  }
  const css = `
    .seg { animation: load 10s ease-in-out infinite; }
    @keyframes load { 0% { opacity: 0.15; } 20%, 82% { opacity: 1; } 96%, 100% { opacity: 0.15; } }
  `;
  const body = `
    <rect x="1" y="1" width="1278" height="94" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
    <text x="36" y="34" font-size="15" font-weight="700" fill="${t.text}">$ git push origin main</text>
    <text x="1244" y="34" font-size="14" text-anchor="end" fill="${t.levels[4]}">Everything up-to-date</text>
    ${bar}
  `;
  return wrapSvg(1280, 96, body, css, '$ git push origin main Everything up-to-date');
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
    await fs.writeFile(path.join(cardsDir, `project-${i + 1}-${mode}.svg`), await renderProject(config.projects[i], mode));
  }
  for (let i = 0; i < config.links.length; i++) {
    await fs.writeFile(path.join(cardsDir, `link-${i + 1}-${mode}.svg`), await renderLink(config.links[i], mode));
  }
}

// Helper for README <picture>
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
  ${config.links.map((l, i) => `<a href="${esc(l.url)}">${pic(`link-${i + 1}`, l.name, '23%')}</a>`).join('\n  ')}
</p>

${pic('footer', 'Git Push Footer', '100%')}
`;

await fs.writeFile('README.md', readme);

// Keep preview.html synced with clickable project cards & link buttons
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

const previewLinks = config.links.map((l, i) =>
  `<a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer"><img data-card="link-${i + 1}" src="profile/cards/link-${i + 1}-light.svg" alt="${esc(l.name)}" /></a>`
).join('\n      ');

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
    .btn { width: 23%; display: block; transition: transform 0.15s ease; }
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
console.log('Rendered all light/dark SVGs into profile/cards/ and updated README.md & preview.html.');
