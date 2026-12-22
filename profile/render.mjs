// Draws every card (light and dark) into profile/cards/ and writes README.md
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as icons from 'simple-icons';

const here = fileURLToPath(new URL('./', import.meta.url));
const require = createRequire(import.meta.url);
const config = JSON.parse(await readFile(here + 'config.json'));
const fetched = existsSync(here + 'data/github.json')
  ? JSON.parse(await readFile(here + 'data/github.json')) : null;

/* ---------- colours ---------- */
const THEMES = {
  light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', sub: '#7A5E5A', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
  dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', sub: '#A98F8B', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] },
};

// Optional "accent": "#1f6feb" in config.json rebuilds the square shades from that colour
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
if (config.accent) {
  const a = config.accent;
  THEMES.light.sq = [mix(a, '#ffffff', 0.9), mix(a, '#ffffff', 0.7), mix(a, '#ffffff', 0.4), a, mix(a, '#000000', 0.35)];
  THEMES.dark.sq = [mix(a, '#000000', 0.85), mix(a, '#000000', 0.62), mix(a, '#000000', 0.35), a, mix(a, '#ffffff', 0.3)];
}

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => Math.round(v * 100) / 100;
const fmt = (v) => v.toLocaleString('en-US');
const clip = (s, max) => (s.length > max ? s.slice(0, max - 1) + '…' : s);
function wrap(s, width, lines) {
  const out = [''];
  for (const word of s.split(/\s+/)) {
    const next = (out.at(-1) + ' ' + word).trim();
    if (next.length <= width) out[out.length - 1] = next; else out.push(word);
  }
  if (out.length > lines) out[lines - 1] = clip(out[lines - 1] + '…', width);
  return out.slice(0, lines).map((l) => clip(l, width));
}
function rng(seed) {
  let s = createHash('sha1').update(seed).digest().readUInt32LE(0);
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/* ---------- animation ---------- */
const T = 12; // seconds per loop
const CSS = `
.a{animation-duration:${T}s;animation-iteration-count:infinite;animation-fill-mode:backwards;transform-box:fill-box;transform-origin:center}
.pop{animation-name:pop}.fade{animation-name:fade}.flip{animation-name:flip}.drop{animation-name:drop}.draw{animation-name:draw;transform-origin:top}
@keyframes pop{0%{opacity:0;transform:scale(.2)}4%{opacity:1;transform:scale(1.12)}6%{transform:scale(1)}88%{opacity:1;transform:scale(1)}92%,100%{opacity:0;transform:scale(.2)}}
@keyframes fade{0%{opacity:0}5%{opacity:1}88%{opacity:1}92%,100%{opacity:0}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}6%{opacity:1;transform:scaleX(1)}88%{opacity:1;transform:scaleX(1)}92%,100%{opacity:0;transform:scaleX(0)}}
@keyframes drop{0%{opacity:0;transform:translateY(-160px)}7%{opacity:1;transform:translateY(4px)}9%{transform:translateY(0)}88%{opacity:1;transform:translateY(0)}92%,100%{opacity:0;transform:translateY(0)}}
@keyframes draw{0%{transform:scaleY(0)}25%{transform:scaleY(1)}88%{transform:scaleY(1);opacity:1}92%,100%{opacity:0}}`;
const STILL = '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';

const anim = (kind, delay, inner) => `<g class="a ${kind}" style="animation-delay:${n(delay)}s">${inner}</g>`;
const rect = (x, y, w, h, fill, r = 3, extra = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}"${extra}/>`;

const fonts = {};
for (const w of [400, 700]) {
  fonts[w] = await readFile(require.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
}

async function card(theme, w, h, label, draw, { sample = false, extraCss = '' } = {}) {
  const used = { 400: new Set(), 700: new Set() };
  const text = (x, y, s, { size = 18, fill = theme.text, bold = false, anchor = 'start' } = {}) => {
    const weight = bold ? 700 : 400;
    for (const c of String(s)) used[weight].add(c);
    return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
  };
  let body = draw(text);
  if (sample) body += text(w - 20, 28, 'Sample data', { size: 13, fill: theme.sub, anchor: 'end' });
  let faces = '';
  for (const weight of [400, 700]) {
    if (!used[weight].size) continue;
    const sub = await subsetFont(fonts[weight], [...used[weight]].join(''), { targetFormat: 'woff2' });
    faces += `@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">
<style>${faces}text{font-family:JBM,monospace;white-space:pre}${CSS}${extraCss}${STILL}</style>
${rect(1, 1, w - 2, h - 2, theme.card, 16, ` stroke="${theme.border}" stroke-width="2"`)}
${body}
</svg>`;
}

/* ---------- data ---------- */
function sampleData() {
  const r = rng('sample');
  const end = new Date(Date.UTC(2026, 0, 3));
  const start = new Date(end - 370 * 864e5);
  const weeks = Array.from({ length: 53 }, (_, w) => Array.from({ length: 7 }, (_, d) => {
    const count = r() < 0.45 ? 0 : Math.ceil(r() * r() * 12);
    return { date: new Date(+start + (w * 7 + d) * 864e5).toISOString().slice(0, 10), count, level: Math.min(4, Math.ceil(count / 3)) };
  }));
  return {
    commits: 420, prs: 36, issues: 14, stars: 9, repos: 18,
    total: weeks.flat().reduce((a, d) => a + d.count, 0), weeks,
    languages: { JavaScript: 46, TypeScript: 28, CSS: 14, HTML: 8, Python: 4 },
  };
}
const data = fetched ?? sampleData();

function streaks(days) {
  let best = [], run = [];
  for (const d of days) {
    run = d.count ? [...run, d] : [];
    if (run.length > best.length) best = run;
  }
  // An empty today does not break the current streak yet
  const list = days.at(-1)?.count ? days : days.slice(0, -1);
  let i = list.length - 1;
  while (i >= 0 && list[i].count) i--;
  return { best, current: list.slice(i + 1) };
}
const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const range = (list) => (list.length ? `${day(list[0].date)} – ${day(list.at(-1).date)}` : 'no active days');

/* ---------- logos ---------- */
const bySlug = new Map(Object.values(icons).filter((i) => i?.slug).map((i) => [i.title.toLowerCase(), i]));
const ALIAS = { html: 'html5', 'jupyter notebook': 'jupyter', css: 'css', css3: 'css', nextjs: 'next.js', node: 'node.js', tailwind: 'tailwind css', vue: 'vue.js', express: 'express', postgres: 'postgresql', email: 'gmail' };
function logo(name, x, y, size, fill) {
  const key = name.toLowerCase();
  const icon = bySlug.get(ALIAS[key] ?? key);
  if (icon) return `<path transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" fill="${fill}" d="${icon.path}"/>`;
  const LINE = {
    linkedin: 'M3 3h18v18H3z M8 10v7 M8 7v.5 M12 17v-7 M12 13c0-4 5-4 5 0v4',
    sql: 'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6 M4 12c0 4 16 4 16 0',
    excel: 'M3 3h18v18H3z M3 9h18 M3 15h18 M10 3v18',
    'power bi': 'M5 21v-8h3v8z M11 21V8h3v13z M17 21V3h3v18z',
    matplotlib: 'M3 3v18h18 M6 16l4-6 4 3 6-8',
    seaborn: 'M2 9c3-4 6 4 10 0s7 4 10 0 M2 16c3-4 6 4 10 0s7 4 10 0',
    'machine learning': 'M7 7h10v10H7z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4',
  };
  const line = LINE[key] ?? 'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 4l-4 16';
  return `<path transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${line}"/>`;
}

/* ---------- photo ---------- */
const N = 40;
const photoPath = ['avatar.jpg', 'avatar.jpeg', 'avatar.png'].map((f) => here + f).find(existsSync);

async function photoGrid() {
  let img;
  if (photoPath) {
    img = sharp(photoPath).rotate().flatten({ background: '#fff' });
    if (config.avatarCrop) {
      const { left, top, size } = config.avatarCrop;
      img = sharp(await img.toBuffer()).extract({ left, top, width: size, height: size });
    }
  } else {
    // placeholder silhouette until profile/avatar.jpg exists
    img = sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#fff"/><circle cx="200" cy="150" r="90" fill="#555"/><path d="M40 400c0-100 70-150 160-150s160 50 160 150z" fill="#888"/></svg>')).flatten();
  }
  const { data: px } = await img.resize(N, N, { fit: 'cover', position: sharp.strategy.attention })
    .toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const rgb = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  // Background = pixels close to the top-corner colour and connected to the top or side edges
  const corners = [rgb(0), rgb(N - 1)];
  const bg = new Set();
  const stack = [];
  for (let i = 0; i < N; i++) stack.push(i, i * N, i * N + N - 1);
  while (stack.length) {
    const i = stack.pop();
    if (bg.has(i) || !corners.some((c) => Math.hypot(...rgb(i).map((v, k) => v - c[k])) < 45)) continue;
    bg.add(i);
    if (i % N) stack.push(i - 1);
    if (i % N < N - 1) stack.push(i + 1);
    if (i >= N) stack.push(i - N);
    if (i < N * (N - 1)) stack.push(i + N);
  }
  const lum = Array.from({ length: N * N }, (_, i) => { const [r, g, b] = rgb(i); return 0.299 * r + 0.587 * g + 0.114 * b; });
  const fg = lum.filter((_, i) => !bg.has(i)).sort((a, b) => a - b);
  const lo = fg[Math.floor(fg.length * 0.02)] ?? 0, hi = fg[Math.floor(fg.length * 0.98)] ?? 255;
  return lum.map((v, i) => (bg.has(i) ? null : Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)))));
}
const face = await photoGrid();

/* ---------- 5x7 pixel font ---------- */
const GLYPHS = {
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '11111 00100 00100 00100 00100 00100 11111',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 10101 01010', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111', ' ': '00000 00000 00000 00000 00000 00000 00000',
};

/* ---------- cards ---------- */
function header(theme, mode) {
  const name = config.name.toUpperCase().slice(0, 8);
  return card(theme, 1280, 420, `${config.name}. ${config.role}. ${config.location}`, (text) => {
    let out = '';
    const shades = [0, 1, 2, 3].map((i) => mix(theme.sq[i], theme.sq[i + 1], 0.5));
    const scale = [theme.sq[1], shades[1], theme.sq[2], shades[2], theme.sq[3], shades[3], theme.sq[4]];
    face.forEach((v, i) => {
      const x = 40 + (i % N) * 8.5, y = 40 + Math.floor(i / N) * 8.5;
      out += rect(x, y, 7.2, 7.2, theme.sq[0], 1.5);
      if (v === null) return;
      // dark mode: bright skin = bright square. light mode: dark feature = dark square
      const level = Math.round((mode === 'dark' ? v : 1 - v) * 6);
      out += anim('pop', (i % N + Math.floor(i / N)) * 0.025, rect(x, y, 7.2, 7.2, scale[level], 1.5));
    });

    const cols = name.length * 6 - 1 + 4, rows = 11;
    const cell = Math.min(20, 780 / cols);
    const x0 = 440, y0 = 70 + (220 - rows * cell) / 2;
    const on = new Set();
    [...name].forEach((ch, k) => (GLYPHS[ch] ?? GLYPHS[' ']).split(' ').forEach((row, r) =>
      [...row].forEach((bit, c) => bit === '1' && on.add(`${2 + k * 6 + c},${2 + r}`))));
    const r = rng(name);
    for (let c = 0; c < cols; c++) for (let row = 0; row < rows; row++) {
      const x = x0 + c * cell, y = y0 + row * cell, s = cell - 3;
      const noise = Math.floor(r() * 4);
      out += rect(x, y, s, s, theme.sq[0]);
      if (noise) out += `<g class="noise" opacity="0" style="animation-delay:${n(c * 0.03)}s">${rect(x, y, s, s, theme.sq[noise])}</g>`;
      if (on.has(`${c},${row}`)) out += anim('pop', 1.4 + c * 0.05, rect(x, y, s, s, theme.sq[mode === 'dark' ? (row % 3 ? 3 : 4) : (row % 3 ? 3 : 4)]));
    }
    const width = cols * cell;
    out += `<clipPath id="c"><rect x="${x0}" y="${n(y0)}" width="${n(width)}" height="${n(rows * cell)}"/></clipPath>
<linearGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<g clip-path="url(#c)"><rect class="sweep" x="${x0 - 120}" y="${n(y0)}" width="120" height="${n(rows * cell)}" fill="url(#g)" opacity="0"/></g>`;
    out += text(x0, 340, clip(config.role, 60), { size: 22, bold: true });
    out += text(x0, 374, clip(config.location, 60), { size: 18, fill: theme.sub });
    out += `<g style="--w:${n(width + 120)}px"></g>`;
    return out;
  }, {
    extraCss: `.noise{animation:noise ${T}s infinite backwards}@keyframes noise{0%,10%{opacity:1}24%,90%{opacity:0}100%{opacity:1}}
.sweep{animation:sweep ${T}s infinite backwards}@keyframes sweep{0%,35%{opacity:1;transform:translateX(0)}50%{opacity:1;transform:translateX(${n((name.length * 6 + 3) * Math.min(20, 780 / (name.length * 6 + 3)) + 120)}px)}51%,100%{opacity:0;transform:translateX(0)}}`,
  });
}

function about(theme) {
  const rows = config.about;
  const h = 100 + rows.length * 52;
  return card(theme, 1280, h, 'About: ' + rows.map((r) => `${r.message} (${r.date})`).join('; '), (text) => {
    let out = text(40, 46, '$ git log --graph', { size: 20, fill: theme.sub });
    out += `<g class="a draw" style="animation-delay:.3s">${rect(50, 86, 4, (rows.length - 1) * 52, theme.sq[2], 2)}</g>`;
    rows.forEach((row, i) => {
      const y = 92 + i * 52;
      const hash = createHash('sha1').update(row.message).digest('hex').slice(0, 7);
      const head = i === 0 ? '(HEAD -> main) ' : '';
      out += anim('pop', 0.3 + i * 0.6, rect(42, y - 10, 20, 20, theme.sq[i === 0 ? 4 : 3], 5));
      out += anim('fade', 0.4 + i * 0.6,
        text(84, y + 6, hash, { fill: theme.sq[3] }) +
        (head ? text(174, y + 6, head, { bold: true, fill: theme.sq[3] }) : '') +
        text(174 + head.length * 10.8, y + 6, clip(row.message, 70)) +
        text(1240, y + 6, row.date, { fill: theme.sub, anchor: 'end' }));
    });
    return out;
  });
}

function stack(theme) {
  const tools = config.stack.slice(0, 16);
  const h = 80 + Math.ceil(tools.length / 8) * 150;
  return card(theme, 1280, h, 'Stack: ' + tools.join(', '), (text) => {
    let out = text(40, 46, '$ ls ./stack', { size: 20, fill: theme.sub });
    tools.forEach((tool, i) => {
      const x = 40 + (i % 8) * 152, y = 74 + Math.floor(i / 8) * 150;
      out += anim('flip', 0.2 + i * 0.14,
        rect(x, y, 136, 134, theme.sq[0], 14) +
        logo(tool, x + 46, y + 26, 44, theme.sq[3]) +
        text(x + 68, y + 108, clip(tool, 16), { size: tool.length > 13 ? 13 : 15, anchor: 'middle' }));
    });
    return out;
  }, { sample: config.sample?.stack });
}

function stats(theme) {
  const items = [['Commits', data.commits], ['PRs', data.prs], ['Issues', data.issues], ['Stars', data.stars], ['Repos', data.repos]];
  const max = Math.max(1, ...items.map(([, v]) => v));
  return card(theme, 630, 420, 'Stats: ' + items.map(([k, v]) => `${v} ${k}`).join(', ') + '. Commits cover the last 12 months.', (text) => {
    let out = text(30, 44, '$ git stats', { size: 20, fill: theme.sub });
    items.forEach(([label, value], i) => {
      const x = 48 + i * 114;
      const blocks = value ? Math.max(1, Math.round((Math.log10(value + 1) / Math.log10(max + 1)) * 10)) : 0;
      out += rect(x, 360, 78, 6, theme.sq[0]);
      for (let b = 0; b < blocks; b++) {
        out += anim('drop', 0.2 + i * 0.25 + b * 0.1, rect(x, 334 - b * 25, 78, 21, theme.sq[b > 6 ? 4 : b > 2 ? 3 : 2], 4));
      }
      out += anim('fade', 0.6 + i * 0.25 + blocks * 0.1, text(x + 39, 346 - blocks * 25, fmt(value), { bold: true, size: 20, anchor: 'middle' }));
      out += text(x + 39, 394, label, { size: 15, fill: theme.sub, anchor: 'middle' });
    });
    return out;
  }, { sample: !fetched });
}

function languages(theme) {
  const all = Object.entries(data.languages).sort((a, b) => b[1] - a[1]);
  const total = all.reduce((a, [, v]) => a + v, 0);
  const top = all.slice(0, 4);
  if (all.length > 4) top.push(['Other', all.slice(4).reduce((a, [, v]) => a + v, 0)]);
  // largest remainder, so the squares always add up to exactly 100
  const parts = top.map(([name, v]) => ({ name, exact: (v / total) * 100 }));
  parts.forEach((p) => (p.sq = Math.floor(p.exact)));
  let left = total ? 100 - parts.reduce((a, p) => a + p.sq, 0) : 0;
  [...parts].sort((a, b) => (b.exact % 1) - (a.exact % 1)).forEach((p) => left-- > 0 && p.sq++);
  const colours = [theme.sq[4], theme.sq[3], theme.sq[2], theme.sq[1], theme.sub];
  const label = parts.length ? parts.map((p) => `${p.name} ${p.sq}%`).join(', ') : 'none yet';
  return card(theme, 630, 420, 'Languages: ' + label, (text) => {
    let out = text(30, 44, '$ cloc .', { size: 20, fill: theme.sub });
    const cells = parts.flatMap((p, i) => Array(p.sq).fill(colours[i]));
    for (let i = 0; i < 100; i++) {
      const x = 30 + (i % 10) * 33, y = 68 + Math.floor(i / 10) * 33;
      out += rect(x, y, 28, 28, theme.sq[0], 5);
      if (cells[i]) out += anim('pop', 0.2 + i * 0.035, rect(x, y, 28, 28, cells[i], 5));
    }
    parts.forEach((p, i) => {
      const y = 100 + i * 52;
      out += anim('fade', 0.4 + i * 0.6,
        rect(390, y - 14, 18, 18, colours[i], 4) + text(420, y, clip(p.name, 14), { size: 17 }) +
        text(420, y + 21, `${p.sq}%`, { size: 14, fill: theme.sub }));
    });
    if (!parts.length) out += text(390, 100, 'No code yet', { fill: theme.sub });
    return out;
  }, { sample: !fetched });
}

function streak(theme) {
  const days = data.weeks.flat();
  const { best, current } = streaks(days);
  const lit = new Map(best.map((d, i) => [d.date, i]));
  const step = Math.min(0.2, 5 / Math.max(1, best.length));
  return card(theme, 1280, 270, `${data.total} contributions in the last year. Current streak ${current.length} days, longest ${best.length} days.`, (text) => {
    let out = text(30, 44, '$ git streak', { size: 20, fill: theme.sub });
    data.weeks.forEach((week, w) => week.forEach((d) => {
      const x = 30 + w * 17, y = 80 + new Date(d.date + 'T00:00:00Z').getUTCDay() * 17;
      out += anim('pop', w * 0.025, rect(x, y, 14, 14, theme.sq[d.level]));
      if (lit.has(d.date)) out += anim('pop', 2 + lit.get(d.date) * step, rect(x, y, 14, 14, theme.sq[4], 3, ` stroke="${theme.text}" stroke-width="1.5"`));
    }));
    [[fmt(data.total), 'contributions', 'last 12 months'],
      [`${current.length} days`, 'current streak', range(current)],
      [`${best.length} days`, 'longest streak', range(best)]].forEach(([big, title, small], i) => {
      const y = 74 + i * 66;
      out += anim('fade', 0.8 + i * 0.5,
        text(960, y, big, { size: 24, bold: true, fill: theme.sq[3] }) +
        text(1090, y - 2, title, { size: 14 }) +
        text(960, y + 22, small, { size: 13, fill: theme.sub }));
    });
    return out;
  }, { sample: !fetched });
}

const projectsHeading = (theme) => card(theme, 1280, 80, 'Projects', (text) =>
  text(40, 48, '$ ls ./projects', { size: 20, fill: theme.sub }) +
  Array.from({ length: 12 }, (_, i) => anim('pop', 0.2 + i * 0.1, rect(1000 + i * 20, 32, 16, 16, theme.sq[1 + (i % 4)]))).join(''));

const project = (theme, p, k) => card(theme, 630, 250, `${p.name}: ${p.description}`, (text) => {
  let out = anim('fade', 0.3, text(30, 52, clip(p.name, 32), { size: 26, bold: true }));
  wrap(p.description, 52, 3).forEach((line, i) => (out += anim('fade', 0.6 + i * 0.25, text(30, 96 + i * 28, line, { size: 18, fill: theme.sub }))));
  out += anim('pop', 1.3, rect(30, 196, 16, 16, theme.sq[3])) + anim('fade', 1.3, text(56, 210, p.language, { size: 15 }));
  let x = 600;
  [...p.tags].slice(0, 3).reverse().forEach((tag, i) => {
    const w = clip(tag, 12).length * 8.4 + 22;
    x -= w;
    out += anim('pop', 1.8 - i * 0.2, rect(x, 189, w, 30, theme.sq[0], 6) + text(x + w / 2, 209, clip(tag, 12), { size: 14, anchor: 'middle' }));
    x -= 10;
  });
  for (let i = 0; i < 4; i++) out += anim('pop', 0.2 + i * 0.1 + k * 0.1, rect(518 + i * 22, 30, 17, 17, theme.sq[1 + ((i + k) % 4)]));
  return out;
});

const LINKS = { instagram: 'Instagram', github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' };
const button = (theme, key) => card(theme, 300, 88, LINKS[key], (text) =>
  anim('flip', 0.2, rect(20, 20, 48, 48, theme.sq[0], 10) + logo(key, 31, 31, 26, theme.sq[3])) +
  anim('fade', 0.5, text(86, 51, LINKS[key], { size: 20, bold: true })) +
  Array.from({ length: 3 }, (_, i) => anim('pop', 0.8 + i * 0.15, rect(244 + i * 13, 39, 10, 10, theme.sq[2 + i], 2))).join(''));

const footer = (theme) => card(theme, 1280, 170, 'git push origin main. Everything up-to-date.', (text) => {
  let out = anim('fade', 0.2, text(40, 50, '$ git push origin main', { size: 20 }));
  for (let i = 0; i < 60; i++) {
    out += rect(40 + i * 20, 76, 16, 24, theme.sq[0]);
    out += anim('pop', 1 + i * 0.05, rect(40 + i * 20, 76, 16, 24, theme.sq[i > 44 ? 4 : i > 20 ? 3 : 2]));
  }
  return out + anim('fade', 4.3, text(40, 140, 'Everything up-to-date', { size: 20, fill: theme.sub }));
});

/* ---------- build ---------- */
await mkdir(here + 'cards', { recursive: true });
const alt = {};
for (const [mode, theme] of Object.entries(THEMES)) {
  const cards = {
    header: header(theme, mode), about: about(theme), stack: stack(theme), stats: stats(theme),
    languages: languages(theme), streak: streak(theme), 'projects-heading': projectsHeading(theme),
    ...Object.fromEntries(config.projects.slice(0, 4).map((p, i) => [`project-${i + 1}`, project(theme, p, i)])),
    ...Object.fromEntries(Object.keys(LINKS).filter((k) => config.links[k]).map((k) => [`link-${k}`, button(theme, k)])),
    footer: footer(theme),
  };
  for (const [name, promise] of Object.entries(cards)) {
    const svg = await promise;
    alt[name] = svg.match(/aria-label="([^"]*)"/)[1];
    await writeFile(`${here}cards/${name}-${mode}.svg`, svg);
  }
}

const pic = (name, width, href) => {
  const p = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${alt[name]}"></picture>`;
  return href ? `<a href="${esc(href)}">${p}</a>` : p;
};
const linkFor = (k) => (k === 'email' && config.links.email ? `mailto:${config.links.email}` : config.links[k]);
const projects = config.projects.slice(0, 4).map((p, i) => pic(`project-${i + 1}`, '49%', p.link));

const readme = [
  [pic('header', '100%')], [pic('about', '100%')], [pic('stack', '100%')],
  [pic('stats', '49%'), pic('languages', '49%')], [pic('streak', '100%')],
  [pic('projects-heading', '100%')], projects.slice(0, 2), projects.slice(2),
  Object.keys(LINKS).filter((k) => config.links[k]).map((k) => pic(`link-${k}`, '23%', linkFor(k))), [pic('footer', '100%')],
].filter((row) => row.length).map((row) => `<p align="center">\n  ${row.join('\n  ')}\n</p>`).join('\n');
await writeFile(here + '../README.md', readme + '\n');

// local preview at GitHub's README width
const page = (mode, bg) => `<section style="background:${bg};padding:24px"><div style="width:846px;margin:auto">${readme
  .replace(/<source[^>]*>/g, '')
  .replace(/profile\/cards\/([\w-]+)-light\.svg/g, `cards/$1-${mode}.svg`)}</div></section>`;
await writeFile(here + 'preview.html', `<!doctype html><meta charset="utf-8"><title>Preview</title><style>body{margin:0}p{margin:0 0 8px}</style>${page('dark', '#0d1117')}${page('light', '#ffffff')}`);

console.log(`Cards drawn${fetched ? '' : ' with sample data'}${photoPath ? '' : ' (no photo yet: placeholder silhouette)'}.`);
