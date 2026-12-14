import { render, screen } from "@testing-library/react"
import { FormProvider, useForm } from "react-hook-form"
import { SocialAccountCard } from "@/app/components/settings/SocialAccountCard"
import type { SiteFormValues } from "@/app/components/settings/form-schema"
import { LocalizationProvider } from "@/app/context/LocalizationContext"
import { rawLocaleMessages } from "@/app/context/locale-catalog"
import type { SupportedLocale } from "@/app/context/locale-preferences"

function Card({ platform = "" }) {
  const social = { platform, url: "", isActive: Boolean(platform) }
  const form = useForm<SiteFormValues>({ defaultValues: { social_media: [social] } })
  return <FormProvider {...form}>
    <SocialAccountCard form={form} social={social} index={0} canConnectAccount imageError={false}
      isSaving={false} onConnect={jest.fn()} onConnected={jest.fn()} onImageError={jest.fn()}
      onOpenAccountLimit={jest.fn()} onRequestDelete={jest.fn()} onSave={jest.fn()} />
  </FormProvider>
}

it.each<[SupportedLocale, string]>([
  ["en", "New Network"], ["es", "Nueva red"], ["de", "Neues Netzwerk"],
  ["fr", "Nouveau réseau"], ["ja", "新しいネットワーク"],
])("renders the new network title in %s without changing its anchor", (locale, title) => {
  render(<LocalizationProvider preferredLocale={locale}><Card /></LocalizationProvider>)
  expect(screen.getByRole("heading", { name: title }).closest("#social-network-0")).not.toBeNull()
  const keys = Object.keys(rawLocaleMessages.en).filter(key => key.startsWith("settings.social."))
  for (const key of keys) expect(rawLocaleMessages[locale][key]).toBeTruthy()
})

it("preserves the platform name and localizes the account label and actions", () => {
  render(<LocalizationProvider preferredLocale="fr"><Card platform="facebook" /></LocalizationProvider>)
  expect(screen.getByRole("heading", { name: "Facebook" })).toBeInTheDocument()
  expect(screen.getByText("Compte Facebook")).toBeInTheDocument()
  expect(screen.getByRole("button", { name: "Reconnecter" })).toBeInTheDocument()
})