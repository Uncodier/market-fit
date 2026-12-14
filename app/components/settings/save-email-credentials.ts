import { secureTokensService } from "../../services/secure-tokens-service"
import type { SiteFormValues } from "./form-schema"
import type { Site } from "../../context/SiteContext"
import { isStoredSmtpPassword } from "./smtp-password"

type EmailForm = NonNullable<SiteFormValues["channels"]>["email"]

/** Construct settings metadata only after the matching credential is confirmed. */
export async function prepareSmtpSettings(site: Site, fields?: EmailForm) {
  const previous = site.settings?.channels?.email
  const email = fields?.email ?? previous?.email ?? ""
  const enabled = fields?.enabled ?? previous?.enabled ?? false
  const password = fields?.password
  let stored = false

  if (password?.trim() && !isStoredSmtpPassword(password)) {
    if (!email || !site.id) throw new Error("An email address and site are required to save SMTP credentials.")
    stored = await secureTokensService.storeEmailCredentials(site.id, email, password).catch(() => false)
    if (!stored) throw new Error("SMTP credentials could not be stored.")
  } else if (email && email === previous?.email && isStoredSmtpPassword(previous.password)
      && (password === undefined || isStoredSmtpPassword(password))) {
    stored = await secureTokensService.hasEmailCredentials(site.id, email).catch(() => false)
    if (!stored) throw new Error("SMTP credentials could not be confirmed. Enter the password again.")
  }

  return {
    enabled, email,
    password: stored ? "PASSWORD_PRESENT" : "",
    aliases: fields?.aliases ?? previous?.aliases ?? "",
    incomingServer: fields?.incomingServer ?? previous?.incomingServer ?? "",
    incomingPort: fields?.incomingPort ?? previous?.incomingPort ?? "",
    outgoingServer: fields?.outgoingServer ?? previous?.outgoingServer ?? "",
    outgoingPort: fields?.outgoingPort ?? previous?.outgoingPort ?? "",
    status: !enabled ? "not_configured" as const : stored ? "synced" as const : "password_required" as const,
  }
}
