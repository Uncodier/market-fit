import { spawnSync } from "node:child_process";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { PosSyncIssues } from "@/app/pos/components/PosSyncIssues";
import { listOutbox } from "@/app/pos/local/outbox";
import { checkoutRow } from "./sync-queue-fixture";

jest.mock("@/app/pos/local/outbox", () => ({ listOutbox: jest.fn() }));
jest.mock("@/app/pos/local/sync-engine", () => ({ subscribePosSync: () => () => {} }));
jest.mock("@/app/pos/local/checkout-recovery", () => ({ reconcilePosCheckout: jest.fn() }));
jest.mock("@/app/pos/components/report-sync-issue", () => ({ reportSyncIssue: jest.fn() }));

// Snapshot actual Radix portal markup after interaction. Run layout in a Node
// child because Playwright requires native streams, not the Jest DOM globals.
it("keeps cancellation controls reachable above the footer on a narrow dark checkout screen", async () => {
  jest.mocked(listOutbox).mockResolvedValue(Array.from({ length: 3 }, (_, i) => checkoutRow({
    id: `row-${i}`, clientMutationId: `11111111-1111-4111-8111-11111111111${i}`, lastError: "Long diagnostic ".repeat(100),
  })));
  render(<PosSyncIssues siteId="site-a" open t={key => key} onOpenChange={() => {}} onReviewOrder={() => {}} />);
  fireEvent.click(await screen.findByRole("radio", { name: "Needs attention (3)" }));
  const last = within(screen.getAllByRole("article")[2]);
  fireEvent.click(last.getByRole("button", { name: "More actions" }));
  fireEvent.click(last.getByRole("button", { name: "Cancel order and payment" }));
  fireEvent.change(last.getByLabelText("Cancellation reason"), { target: { value: "Duplicate" } });
  const probe = spawnSync(process.execPath, ["-e", `
    const fs = require('fs'), { chromium, webkit } = require('playwright');
    const cssFiles = ['app/globals.css','app/styles/dark-theme.css'];
    const markup = fs.readFileSync(0, 'utf8');
    (async () => {
      const content = [{ raw: markup, extension: 'html' }];
      const plugin = require('tailwindcss')({ ...require('./tailwind.config.js'), content });
      const { css } = await require('postcss')([plugin]).process(cssFiles.map(f => fs.readFileSync(f,'utf8')).join('\\n'), { from: undefined });
      for (const engine of [chromium, webkit]) {
        if (!fs.existsSync(engine.executablePath())) continue;
        const browser = await engine.launch();
        try {
          for (const width of [320, 390, 820]) {
            const page = await browser.newPage({ viewport: { width, height: 620 } });
            await page.route('**/*', route => route.abort());
            await page.setContent('<!doctype html><html class="dark"><style>' + css + ' *{animation:none!important}</style><body>' + markup + '</body></html>');
            const result = await page.evaluate(() => {
              const body = document.querySelector('[data-slot=dialog-body]');
              const footer = document.querySelector('[data-slot=dialog-footer]').getBoundingClientRect();
              body.scrollTop = body.scrollHeight;
              const controls = [...body.querySelectorAll('article:last-child button')].map(btn => btn.getBoundingClientRect());
              return { width: innerWidth, visible: controls.length === 2 && controls.every(box => box.width > 0 && box.height > 0 &&
                box.top >= body.getBoundingClientRect().top - 1 && box.bottom <= footer.top + 1 && box.left >= 0 && box.right <= innerWidth),
                scroll: body.scrollWidth - body.clientWidth, footer: footer.bottom <= innerHeight + 1 };
            });
            console.log(engine.name(), JSON.stringify(result));
            if (!result.visible || result.scroll > 1 || !result.footer) process.exitCode = 1;
            await page.close();
          }
        } finally { await browser.close(); }
      }
    })().catch(e => { console.error(e); process.exitCode = 1; });
  `], { input: screen.getByRole("dialog").outerHTML, encoding: "utf8", timeout: 45000 });
  if (probe.status !== 0) throw new Error(`${probe.stdout} ${probe.stderr}`);
  expect(probe.stdout).toContain('"visible":true');
}, 50000);