// Draws the app icons and the site's link preview (committed, so run only when the design changes).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'public', 'icons');
await mkdir(out, { recursive: true });

// Three books on a plank, the last one leaning.
const mark = (pad: number, radius: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="${radius}" fill="#17372a"/>
<g transform="translate(256 256) scale(${1 - pad}) translate(-256 -256)">
<rect x="92" y="112" width="86" height="284" rx="8" fill="#f3efe4"/>
<rect x="188" y="148" width="78" height="248" rx="8" fill="#d9b877"/>
<rect x="308" y="132" width="76" height="270" rx="8" fill="#a96f45" transform="rotate(-14 384 402)"/>
<path d="M92 152h86M92 356h86M188 188h78M188 356h78" stroke="#17372a" stroke-width="10"/>
<rect x="64" y="396" width="384" height="30" rx="6" fill="#6b4730"/>
</g></svg>`;

await writeFile(path.join(root, 'src', 'app', 'icon.svg'), mark(0, 96));

const spines = [
  ['#1f4d3a', 250, 'Frankenstein'], ['#6b4430', 286, 'Persuasion'], ['#243b63', 266, 'The Moonstone'], ['#7a1f2b', 296, 'Dracula'],
  ['#25565b', 258, 'Walden'], ['#4d3259', 276, 'The Time Machine'], ['#6d470d', 244, 'Hamlet'],
] as const;
const preview = `<body style="margin:0;width:1200px;height:630px;background:#101d17;color:#ede4cf;font-family:Georgia,serif;display:flex;flex-direction:column;justify-content:flex-end;align-items:center">
<h1 style="font-size:68px;margin:0 0 8px">Global Book Club</h1>
<p style="font-size:32px;margin:0 0 44px;color:#d9b877">One book a month, read in good company</p>
<div style="display:flex;gap:8px;align-items:flex-end;border-bottom:26px solid #6b4730;padding:0 40px">
${spines
  .map(
    ([colour, height, title]) =>
      `<div style="width:74px;height:${height}px;background:${colour};border-radius:6px 6px 2px 2px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;font-size:26px;font-weight:bold;box-shadow:inset -12px 0 16px -8px #000c;border-top:10px double #d9b877">${title}</div>`,
  )
  .join('')}
</div><div style="height:38px"></div></body>`;

const browser = await chromium.launch();
const page = await browser.newPage();
const shoot = async (html: string, width: number, height: number, file: string) => {
  await page.setViewportSize({ width, height });
  await page.setContent(html);
  await page.screenshot({ path: file, omitBackground: true });
};
const icon = (size: number, pad: number, radius: number) =>
  `<body style="margin:0">${mark(pad, radius).replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body>`;
for (const size of [192, 512]) await shoot(icon(size, 0, 96), size, size, path.join(out, `icon-${size}.png`));
await shoot(icon(512, 0.2, 0), 512, 512, path.join(out, 'maskable-512.png'));
await shoot(icon(180, 0.08, 0), 180, 180, path.join(root, 'src', 'app', 'apple-icon.png'));
await shoot(preview, 1200, 630, path.join(root, 'public', 'og.png'));
await browser.close();
console.log('art written');
