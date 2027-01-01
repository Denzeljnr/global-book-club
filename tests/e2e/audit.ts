import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

// Every page at phone, tablet and desktop width: no sideways scrolling, no small tap targets,
// no console errors and no automatically detectable accessibility failures.
const WIDTHS = [360, 768, 1280];
export const SHOTS = path.join(process.cwd(), 'test-results', 'pages');

/** Checks what is on screen now at every width. */
export async function check(page: Page, name: string, problems: string[], { fullPage = true } = {}) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150);
    const found = await page.evaluate(() => {
      const issues: string[] = [];
      const extra = document.documentElement.scrollWidth - window.innerWidth;
      if (extra > 1) {
        // Name what sticks out, so the fault can be found.
        const culprit = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).at(-1);
        issues.push(`scrolls sideways by ${extra}px: ${culprit?.outerHTML.slice(0, 120)}`);
      }
      for (const el of document.querySelectorAll('button, select, textarea, input:not([type=hidden]), a.btn, a.linkish, summary, nav a, [role=option]')) {
        // A checkbox or radio is tapped through its label.
        const target = el.matches('[type=checkbox], [type=radio]') ? (el.closest('label') ?? el) : el;
        const box = target.getBoundingClientRect();
        if (!box.width || !box.height || el.closest('.sr-only') || el.classList.contains('sr-only')) continue;
        if (box.height < 43.5 || box.width < 43.5) {
          issues.push(`small target ${Math.round(box.width)}x${Math.round(box.height)}: ${el.outerHTML.slice(0, 80)}`);
        }
      }
      return issues;
    });
    problems.push(...found.map((issue) => `${name} @${width}: ${issue}`));
    await page.screenshot({ path: path.join(SHOTS, `${name}-${width}.png`), fullPage });
  }
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  for (const v of results.violations) problems.push(`${name} axe ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(' | ')}`);
}

export async function audit(page: Page, name: string, url: string, problems: string[]) {
  await page.goto(url);
  await page.waitForLoadState('load');
  await page.waitForTimeout(700);
  await check(page, name, problems);
}
