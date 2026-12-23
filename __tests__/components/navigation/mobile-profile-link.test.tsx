import { render, screen } from "@testing-library/react"
import { usePathname } from "next/navigation"
import { TopBar } from "@/app/components/navigation/TopBar"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: null }) }))
jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: (key: string) => key === "layout.sidebar.profile" ? "Profile" : key }),
}))
jest.mock("@/lib/supabase/client", () => ({ createClient: jest.fn() }))
jest.mock("@/app/components/navigation/TopBarTitle", () => ({ TopBarTitle: () => null }))
jest.mock("@/app/components/navigation/PosTopBarActions", () => ({ PosTopBarActions: () => null }))
jest.mock("@/app/components/navigation/PosTopBarSync", () => ({ PosTopBarSync: () => null }))
jest.mock("next/dynamic", () => ({ __esModule: true, default: () => () => null }))

test("does not show a profile or menu shortcut in the mobile top bar", () => {
  jest.mocked(usePathname).mockReturnValue("/robots")
  render(<TopBar title="AI Workspace" isCollapsed />)
  expect(screen.queryByRole("link", { name: "Profile" })).not.toBeInTheDocument()
  expect(screen.queryByRole("button")).not.toBeInTheDocument()
})

test("reserves the Run button width before the mobile workflow actions mount", () => {
  jest.mocked(usePathname).mockReturnValue("/robots")
  const view = render(<TopBar title="Workflows" viewMode="workflow" isCollapsed />)
  expect(view.container.querySelector('.max-md\\:min-w-12')).toBeInTheDocument()
  view.rerender(<TopBar title="Agents" viewMode="agent" isCollapsed />)
  expect(view.container.querySelector('.max-md\\:min-w-12')).toBeNull()
})