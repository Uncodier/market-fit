/** @jest-environment node */
import { existsSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { chromium, type Browser } from "playwright";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import config from "@/tailwind.config";
import { LayoutViewSelector, ViewSelector } from "@/app/components/view-selector";
import { CalendarIcon, LayoutGrid, TableRows } from "@/app/components/ui/icons";
import { SortDropdown } from "@/app/components/ui/sort-dropdown";
import { Tabs } from "@/app/components/ui/tabs";
import { PosCategoryTabs } from "@/app/pos/components/PosCategoryTabs";
import type { CatalogItem } from "@/app/types";

const suite = existsSync(chromium.executablePath()) ? describe : describe.skip;

suite("Segmented control styles", () => {
  let browser: Browser;
  let css: string;

  beforeAll(async () => {
    const content = [
      "app/components/ui/inline-option-selector.tsx",
      "app/components/ui/button.tsx",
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

  it.each([320, 1024].flatMap(width => ["view", "sort"].map(kind => ({ width, kind }))))(
    "reflows the adjacent toolbar action when the $kind selector expands at $width px", async ({ width, kind }) => {
    const options = [
      { value: "list", label: "List view", icon: TableRows },
      { value: "grid", label: "Grid view", icon: LayoutGrid },
      { value: "calendar", label: "Calendar view", icon: CalendarIcon },
    ];
    const markup = renderToStaticMarkup(
      <div role="toolbar" style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8 }}>
        <button>Filter</button>
        {kind === "view" ? <LayoutViewSelector currentView="list" onViewChange={() => {}} options={options} />
          : <SortDropdown sortBy="newest" setSortBy={() => {}} />}
      </div>,
    );
    const page = await browser.newPage({ viewport: { width, height: 600 } });
    try {
      await page.setContent(`<!doctype html><style>${css}</style>${markup}`);
      const selector = page.locator(`[data-inline-selector="${kind}"]`);
      expect(await selector.count()).toBe(1);
      expect(await selector.getAttribute("data-expanded")).toBe("false");
      const measure = () => selector.evaluate((root) => {
        const { width, height, right } = root.getBoundingClientRect();
        const neighbor = root.previousElementSibling!.getBoundingClientRect();
        return { width, height, right, neighborLeft: neighbor.left, rowHeight: root.parentElement!.getBoundingClientRect().height };
      });
      // Static markup has no React handlers. Exercise the component's CSS state
      // contract and wait for actual browser transitions, not a fixed timeout.
      const setExpanded = (expanded: boolean) => selector.evaluate(async (root, value) => {
        root.setAttribute("data-expanded", String(value));
        await Promise.all(root.getAnimations().map(animation => animation.finished));
      }, expanded);

      const closed = await measure();
      const triggerWidth = await page.getByRole("button", { name: kind === "view" ? "List view" : "Sort by", exact: true })
        .evaluate(button => button.getBoundingClientRect().width);
      expect(triggerWidth).toBeGreaterThan(0);
      expect(closed.width).toBeCloseTo(triggerWidth);
      await setExpanded(true);
      const open = await measure();
      expect(open.width).toBeCloseTo(triggerWidth * options.length);
      expect(closed.neighborLeft - open.neighborLeft).toBeCloseTo(open.width - closed.width);
      expect(open.right).toBeCloseTo(closed.right);
      expect(open.height).toBeCloseTo(closed.height);
      expect(open.rowHeight).toBeCloseTo(closed.rowHeight);
      await setExpanded(false);
      expect(await measure()).toEqual(closed);
    } finally {
      await page.close();
    }
  });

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
      const views = page.getByRole("button", { name: "Table view" });
      const background = (element: Element) => getComputedStyle(element).backgroundColor;
      const panelBackground = await page.locator("main").evaluate(background);
      for (const control of [views, pos]) {
        const surface = await control.evaluate(background);
        expect(surface).not.toBe(panelBackground);
        expect(surface).not.toBe("rgba(0, 0, 0, 0)");
      }
      expect(await views.getAttribute("aria-expanded")).toBe("false");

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