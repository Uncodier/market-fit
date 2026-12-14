/** @jest-environment node */
import { existsSync, readFileSync } from "node:fs"
import { createRef } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { enUS } from "date-fns/locale"
import { chromium, webkit, type Browser, type Locator, type Page } from "playwright"
import postcss from "postcss"
import tailwindcss from "tailwindcss"
import config from "@/tailwind.config"
import { BookingSchedule as PersonalBookingSchedule } from "@/app/book/[siteSlug]/[userSlug]/[eventSlug]/booking-schedule"
import { BookingSchedule as TeamBookingSchedule } from "@/app/book/[siteSlug]/rr/[eventSlug]/booking-schedule"
import { PrivateTypography } from "@/app/components/PrivateTypography"
import { ReservationSlotPickerPage } from "@/app/components/commerce/booking/ReservationSlotPickerPage"
import { SiteOnboarding } from "@/app/components/onboarding/site-onboarding"
import { CalendarSection } from "@/app/components/settings/CalendarSection"
import { LocalizationProvider } from "@/app/context/LocalizationContext"

jest.mock("@/app/components/skills/mcp-agent-skill-setup", () => ({ McpAgentSkillSetup: () => null }))
jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: null }) }))
jest.mock("@/app/services/site-members-service", () => ({ siteMembersService: {} }))

const currentMonth = new Date(2030, 0, 1)
const selectedDate = new Date(2030, 0, 15)
const noop = () => {}
const schedule = {
  t: () => "No availability",
  calendarRef: createRef<HTMLDivElement>(),
  timeRef: createRef<HTMLDivElement>(),
  dateLocale: enUS,
  currentMonth,
  selectedDate,
  calendarDays: [selectedDate],
  monthAvailability: { "2030-01-15": true },
  availableSlots: [] as string[],
  selectedSlot: null,
  isLoadingSlots: false,
  activeStep: "time" as const,
  setCurrentMonth: noop,
  setSelectedDate: noop,
  setSelectedSlot: noop,
  setActiveStep: noop,
}

const markup = {
  project: renderToStaticMarkup(
    <PrivateTypography pathname="/create-site">
      <SiteOnboarding hasExistingSites onComplete={noop} onNavigate={noop} />
    </PrivateTypography>,
  ),
  settings: renderToStaticMarkup(<LocalizationProvider preferredLocale="en"><CalendarSection /></LocalizationProvider>),
  personalBooking: renderToStaticMarkup(
    <PrivateTypography pathname="/book/site/host/meeting">
      <h1>Meeting</h1>
      <PersonalBookingSchedule {...schedule} />
    </PrivateTypography>,
  ),
  teamBooking: renderToStaticMarkup(
    <PrivateTypography pathname="/book/site/rr/meeting">
      <h1>Meeting</h1>
      <TeamBookingSchedule {...schedule} />
    </PrivateTypography>,
  ),
  catalogBooking: renderToStaticMarkup(
    <>
      <h1>Meeting</h1>
      <ReservationSlotPickerPage
        {...schedule}
        locale="en"
        slotsForSelectedDate={[]}
        hideDetailsStep
        onSelect={noop}
        handleConfirm={noop}
        name="" setName={noop}
        email="" setEmail={noop}
        guestsString="" setGuestsString={noop}
        notes="" setNotes={noop}
        timeDisplay="venue"
      />
    </>,
  ),
}

let css: string
beforeAll(async () => {
  const content = [{ raw: `<body class="font-sans">${Object.values(markup).join("")}</body>`, extension: "html" }]
  const globalCss = readFileSync("app/globals.css", "utf8")
  const privateCss = readFileSync("app/styles/private-typography.css", "utf8")
  css = (await postcss([tailwindcss({ ...config, content })]).process(globalCss, { from: undefined })).css + privateCss
})

async function firstFont(locator: Locator) {
  return locator.evaluate(element => getComputedStyle(element).fontFamily.split(",")[0].replace(/["']/g, ""))
}

for (const engine of [chromium, webkit]) {
  const suite = existsSync(engine.executablePath()) ? describe : describe.skip
  suite(`${engine.name()} calendar and project typography`, () => {
    let browser: Browser
    let page: Page

    beforeAll(async () => { browser = await engine.launch() })
    afterAll(async () => { await browser?.close() })
    beforeEach(async () => { page = await browser.newPage({ viewport: { width: 1440, height: 900 } }) })
    afterEach(async () => { await page?.close() })

    async function show(content: string) {
      await page.setContent(`<!doctype html><html lang="en" class="museo-ready" style="--font-inter: Inter">
        <head><style>${css}</style></head><body class="font-sans">${content}</body></html>`)
    }

    it("keeps project setup headings in Inter even without the workspace layout", async () => {
      await show(markup.project)
      for (const name of ["Create New Project", "Basic Information", "Create your project using your favorite agent"]) {
        expect(await firstFont(page.getByRole("heading", { name, exact: true }))).toBe("Inter")
      }
    })

    it("keeps Calendar settings headings in Inter when rendered on their own", async () => {
      await show(markup.settings)
      for (const name of ["Calendars", "No calendars yet"]) {
        expect(await firstFont(page.getByRole("heading", { name, exact: true }))).toBe("Inter")
      }
    })

    it.each(["personalBooking", "teamBooking", "catalogBooking"] as const)("uses Inter for %s dates without changing the public title", async (key) => {
      await show(markup[key])
      expect(await firstFont(page.getByRole("heading", { name: "January 2030" }))).toBe("Inter")
      expect(await firstFont(page.getByRole("heading", { name: "Tuesday, January 15" }))).toBe("Inter")
      expect(await firstFont(page.getByRole("heading", { name: "Meeting" }))).toBe("MuseoModerno")
    })
  })
}