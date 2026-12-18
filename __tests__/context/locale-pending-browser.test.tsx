/** @jest-environment node */
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { chromium, webkit, type Browser } from 'playwright';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import tailwindConfig from '@/tailwind.config';
import { LocalePendingFrame } from '@/app/components/locale/LocalePendingFrame';
import { WorkspaceShellFallback } from '@/app/components/navigation/WorkspaceShellFallback';
import { LOCALE_PREPAINT_SCRIPT } from '@/app/context/locale-prepaint';

const frameCss = readFileSync('app/components/locale/locale-pending.css', 'utf8');
const origin = 'http://localhost:3000';
let css: string;

beforeAll(async () => {
  css = (await postcss([tailwindcss({ ...tailwindConfig, content: ['app/components/navigation/WorkspaceShellFallback.tsx'] })])
    .process('@tailwind base; @tailwind utilities;', { from: undefined })).css + frameCss;
});

describe.each([{ name: 'Chromium', engine: chromium }, { name: 'WebKit', engine: webkit }])('locale before hydration in $name', ({ engine }) => {
  let browser: Browser;
  beforeAll(async () => { browser = await engine.launch(); });
  afterAll(async () => { await browser?.close(); });

  it.each([
    { cookie: 'es', js: true, workspace: false, pending: true },
    { cookie: 'de', js: true, workspace: true, pending: true },
    { cookie: 'en', js: true, workspace: false, pending: false },
    { cookie: 'ja', js: false, workspace: false, pending: false },
  ])('cookie=$cookie JS=$js workspace=$workspace', async ({ cookie, js, workspace, pending }) => {
    const context = await browser.newContext({ javaScriptEnabled: js });
    try {
      await context.addCookies([{ name: 'makinari-locale', value: cookie, url: origin }]);
      const frame = renderToStaticMarkup(<LocalePendingFrame fallback={workspace ? <WorkspaceShellFallback /> : undefined}>
        <main><button>English SSR content</button></main>
      </LocalePendingFrame>);
      // Serve only the prehydration document; no Next runtime, backend or test account.
      await context.route(`${origin}/`, route => route.fulfill({ contentType: 'text/html', body:
        `<!doctype html><html lang="en"><head><style>:root{--muted-foreground:215 16% 47%}${css}</style>` +
        `<script>${LOCALE_PREPAINT_SCRIPT}</script></head><body>${frame}<span>Outside</span></body></html>` }));
      const page = await context.newPage();
      await page.goto(origin);
      const placeholder = page.locator('.locale-pending-frame');
      expect(await placeholder.isVisible()).toBe(pending);
      expect(await page.locator('html').getAttribute('lang')).toBe('en');
      expect(await page.locator('html[data-locale-pending]').count()).toBe(Number(pending));
      expect(await page.locator('main').isVisible()).toBe(!pending);
      expect(await page.getByRole('button').count()).toBe(Number(!pending));
      expect(await page.getByRole('status').count()).toBe(0);
      expect(await page.getByText('Outside').isVisible()).toBe(true);
      expect(await page.locator('[data-workspace-frame]').count()).toBe(Number(workspace));
      if (pending) {
        expect(await placeholder.textContent()).toBe('');
        expect(await placeholder.getAttribute('inert')).toBe('');
        if (!workspace) expect(await page.locator('.locale-public-placeholder').evaluate(el =>
          parseFloat(getComputedStyle(el, '::before').height))).toBeGreaterThan(0);
        await page.keyboard.press('Tab');
        expect(await page.locator('button:focus').count()).toBe(0);
      }
    } finally { await context.close(); }
  });
});