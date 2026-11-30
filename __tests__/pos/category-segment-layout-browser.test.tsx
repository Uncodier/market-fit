/** @jest-environment node */
import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium, type Browser } from "playwright";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import config from "@/tailwind.config";
import { ViewSelector } from "@/app/components/view-selector";
import { Tabs } from "@/app/components/ui/tabs";
import { PosCategoryTabs } from "@/app/pos/components/PosCategoryTabs";
import type { CatalogItem } from "@/app/types";

const suite = existsSync(chromium.executablePath()) ? describe : describe.skip;

suite("Segmented control styles", () => {
  let browser: Browser;
  let css: string;

  beforeAll(async () => {
    const content = [
      "app/components/view-selector.tsx",
      "app/components/ui/toggle-group.tsx",
      "app/components/ui/tabs.tsx",
      "app/components/ui/responsive-tabs-list.tsx",
      "app/pos/components/PosCategoryTabs.tsx",
    ];
    const globals = readFileSync("app/globals.css", "utf8");
    const darkTheme = readFileSync("app/styles/dark-theme.css", "utf8");
    css = (await postcss([tailwindcss({ ...config, content })])
      .process(`${globals}\n${darkTheme}`, { from: undefined })).css;
    browser = await chromium.launch();
  });

  afterAll(async () => { await browser?.close(); });

  it.each([320, 390, 1024])("fills the category row and gives both controls a dark surface at %s px", async (width) => {
    const product: CatalogItem = {
      id: "item", site_id: "site", category_id: "coffee", kind: "product", name: "Coffee",
      track_inventory: false, availability_mode: "always", availability_status: "available",
      status: "active", sort_order: 0, is_pos_available: true, is_recurring: false,
      is_reservation: false, created_at: "", updated_at: "",
    };
    const markup = renderToStaticMarkup(
      <main style={{ padding: 16, backgroundColor: "hsl(var(--card))" }}>
        <ViewSelector currentView="table" onViewChange={() => {}} showCalendar showGraph />
        <Tabs value="all">
          <PosCategoryTabs activeCategory="all" availableItems={[product]}
            categories={[{ id: "coffee", name: "Coffee" }]} unavailableItems={[]}
            onCategoryChange={() => {}} t={() => ""} />
        </Tabs>
      </main>,
    );
    const page = await browser.newPage({ viewport: { width, height: 600 } });
    try {
      await page.setContent(`<!doctype html><html class="dark"><head><style>${css}</style></head><body>${markup}</body></html>`);
      const pos = page.getByRole("tablist");
      const views = page.getByRole("group").filter({ has: page.getByRole("radio") });
      const background = (element: Element) => getComputedStyle(element).backgroundColor;
      const panelBackground = await page.locator("main").evaluate(background);
      for (const control of [views, pos]) {
        const surface = await control.evaluate(background);
        expect(surface).not.toBe(panelBackground);
        expect(surface).not.toBe("rgba(0, 0, 0, 0)");
      }
      expect(await views.getByRole("radio", { checked: true }).evaluate(background))
        .not.toBe(await views.evaluate(background));

      const dimensions = await pos.evaluate((list) => {
        const bounds = list.getBoundingClientRect();
        const lastTab = list.querySelector("[role=tab]:last-child")!.getBoundingClientRect();
        return { width: bounds.width, available: list.parentElement!.clientWidth, rightGap: bounds.right - lastTab.right };
      });
      expect(dimensions.width).toBe(dimensions.available);
      if (width < 768) expect(dimensions.rightGap).toBeLessThanOrEqual(5);
    } finally {
      await page.close();
    }
  });
});