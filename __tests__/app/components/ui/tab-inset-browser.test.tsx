/** @jest-environment node */
import { readFileSync } from "node:fs"
import { chromium } from "playwright"
import postcss from "postcss"
import { renderToStaticMarkup } from "react-dom/server"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { ResponsiveTabsList } from "@/app/components/ui/responsive-tabs-list"
import { Tabs, TabsList, TabsTrigger } from "@/app/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/app/components/ui/toggle-group"

const tabs = [{ value: "first", label: "First" }, { value: "last", label: "Last" }]
const tabTriggers = () => tabs.map(({ value, label }) => <TabsTrigger key={value} value={value}>{label}</TabsTrigger>)

it("matches the horizontal and vertical insets of the edge chips across tab layouts", async () => {
  const markup = renderToStaticMarkup(<main className="flex flex-col items-start gap-2">
    <Tabs defaultValue="first">
      <TabsList aria-label="Default tabs">{tabTriggers()}</TabsList>
      <TabsList aria-label="Compact tabs" className="h-8 rounded-full p-0.5 items-center">{tabTriggers()}</TabsList>
      <TabsList aria-label="Grid tabs" className="grid h-9 grid-cols-2">{tabTriggers()}</TabsList>
      <TabsList aria-label="Breakpoint tabs" className="h-auto p-0 md:h-8 md:p-0.5">{tabTriggers()}</TabsList>
      <ResponsiveTabsList aria-label="Responsive tabs" tabs={[
        tabs[0], { ...tabs[1], trailingAction: { label: "Close last", icon: <span>×</span>, onSelect: () => {} } },
      ]} activeTab="first" onTabChange={() => {}} className="h-8 p-0.5 rounded-full" triggerClassName="text-xs py-1" />
    </Tabs>
    <ToggleGroup type="single" defaultValue="first" size="sm" aria-label="Toggle group">
      {tabs.map(({ value, label }) => <ToggleGroupItem key={value} value={value}>{label}</ToggleGroupItem>)}
    </ToggleGroup>
  </main>)
  const { css } = await postcss([tailwindcss({ ...config, content: [{ raw: markup, extension: "html" }] })])
    .process(readFileSync("app/globals.css", "utf8"), { from: undefined })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent(`<!doctype html><style>${css}</style>${markup}`)
    for (const width of [390, 1024]) {
      await page.setViewportSize({ width, height: 600 })
      for (const [name, height, inset] of [
        ["Default tabs", 40, 4], ["Compact tabs", 32, 2], ["Grid tabs", 36, 4],
        ["Breakpoint tabs", width < 768 ? 30 : 32, width < 768 ? 0 : 2],
        ["Responsive tabs", 32, 2], ["Toggle group", 36, 4],
      ] as const) {
        const track = page.getByRole(name === "Toggle group" ? "group" : "tablist", { name, exact: true })
        const geometry = await track.evaluate((element) => {
          const outer = element.getBoundingClientRect()
          const chips = Array.from(element.querySelectorAll('[role="tab"], [data-state="on"], [data-state="off"]'))
            .map(chip => chip.getBoundingClientRect())
          return {
            height: outer.height, left: chips[0].left - outer.left, right: outer.right - chips[chips.length - 1].right,
            tops: chips.map(chip => chip.top - outer.top), bottoms: chips.map(chip => outer.bottom - chip.bottom),
          }
        })
        expect({ name, width, ...geometry }).toEqual({ name, width, height, left: inset, right: inset,
          tops: [inset, inset], bottoms: [inset, inset] })
      }
    }
  } finally {
    await browser.close()
  }
})