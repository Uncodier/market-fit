"use client"

import { useFormContext } from "react-hook-form"
import { useState, useEffect } from "react"
import { toast } from "sonner"
import { useSite } from "../../context/SiteContext"
import { secureTokensService } from "../../services/secure-tokens-service"
import type { SiteFormValues } from "./form-schema"
import { EMAIL_PROVIDERS } from "./smtp-email-providers"
import { isStoredSmtpPassword } from "./smtp-password"
import { prepareSmtpSettings } from "./save-email-credentials"
import type { SmtpEmailSectionProps } from "./SmtpEmailSection"

export function useSmtpEmailSection({ siteId, onSave }: SmtpEmailSectionProps) {
  const form = useFormContext<SiteFormValues>()
  const { currentSite, updateSettings } = useSite()
  const [isConnecting, setIsConnecting] = useState(false)
  const [savingCard, setSavingCard] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [showAdvancedSettings, setShowAdvancedSettings] = useState(false)
  const [selectedProvider, setSelectedProvider] = useState("Gmail")
  const [isTestingConnection, setIsTestingConnection] = useState(false)

  const handleSave = async (cardId: string) => {
    if (!onSave) return
    setSavingCard(cardId)
    try {
      await onSave(form.getValues())
    } finally {
      setSavingCard(null)
    }
  }

  const emailStatus = form.watch("channels.email.status") || "not_configured"
  const emailEnabled = form.watch("channels.email.enabled") || false

  const address = form.watch("channels.email.email")
  const passwordInput = form.watch("channels.email.password")
  const canStore = Boolean(address && passwordInput?.trim() && !isStoredSmtpPassword(passwordInput))

  // Persisted settings from older clients may claim sync even when storage failed.
  const candidate = emailStatus === "synced" && isStoredSmtpPassword(passwordInput) && siteId && address
    ? JSON.stringify([siteId, address]) : null
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const hasEmailToken = candidate !== null && candidate === confirmed
  useEffect(() => {
    if (!candidate || !siteId || !address) return
    let active = true
    const reconcile = (exists: boolean) => {
      if (!active) return
      if (exists) setConfirmed(candidate)
      else {
        setConfirmed(null)
        form.setValue("channels.email.status", "password_required")
        form.setValue("channels.email.password", "")
      }
    }
    void secureTokensService.hasEmailCredentials(siteId, address).then(reconcile, () => reconcile(false))
    return () => { active = false }
  }, [candidate, siteId, address, form])

  const detectProviderFromEmail = (email: string) => {
    if (!email) return null
    
    const domain = email.split('@')[1]?.toLowerCase()
    if (!domain) return null
    
    if (domain === 'gmail.com') return 'Gmail'
    if (domain === 'hotmail.com' || domain === 'outlook.com' || domain.includes('live.com')) return 'Outlook/Hotmail'
    if (domain === 'yahoo.com' || domain.includes('yahoo.')) return 'Yahoo'
    if (domain === 'zoho.com') return 'Zoho'
    if (domain === 'aol.com') return 'AOL'
    if (domain === 'icloud.com' || domain === 'me.com' || domain === 'mac.com') return 'iCloud'
    if (domain === 'protonmail.com' || domain === 'protonmail.ch' || domain === 'pm.me') return 'ProtonMail'
    
    return null
  }

  useEffect(() => {
    const subscription = form.watch((value, { name }) => {
      if (name === 'channels.email.email') {
        const email = value.channels?.email?.email || ''
        if (isStoredSmtpPassword(value.channels?.email?.password)) {
          form.setValue("channels.email.password", "")
          form.setValue("channels.email.status", "password_required")
        }
        const provider = detectProviderFromEmail(email)
        if (provider) {
          setSelectedProvider(provider)
          const providerConfig = EMAIL_PROVIDERS.find(p => p.name === provider)
          if (providerConfig) {
            form.setValue('channels.email.incomingServer', providerConfig.incomingServer)
            form.setValue('channels.email.incomingPort', providerConfig.incomingPort)
            form.setValue('channels.email.outgoingServer', providerConfig.outgoingServer)
            form.setValue('channels.email.outgoingPort', providerConfig.outgoingPort)
          }
        }
      }
    })
    
    return () => subscription.unsubscribe()
  }, [form])

  const handleProviderChange = (provider: string) => {
    setSelectedProvider(provider)
    const providerConfig = EMAIL_PROVIDERS.find(p => p.name === provider)
    if (providerConfig) {
      form.setValue('channels.email.incomingServer', providerConfig.incomingServer)
      form.setValue('channels.email.incomingPort', providerConfig.incomingPort)
      form.setValue('channels.email.outgoingServer', providerConfig.outgoingServer)
      form.setValue('channels.email.outgoingPort', providerConfig.outgoingPort)
    }
    
    if (provider === 'Custom') {
      form.setValue('channels.email.incomingServer', '')
      form.setValue('channels.email.incomingPort', '')
      form.setValue('channels.email.outgoingServer', '')
      form.setValue('channels.email.outgoingPort', '')
    }
  }

  useEffect(() => {
    const existingServer = form.getValues('channels.email.incomingServer')
    
    if (!existingServer) {
      const gmailConfig = EMAIL_PROVIDERS.find(p => p.name === "Gmail")
      if (gmailConfig) {
        form.setValue('channels.email.incomingServer', gmailConfig.incomingServer)
        form.setValue('channels.email.incomingPort', gmailConfig.incomingPort)
        form.setValue('channels.email.outgoingServer', gmailConfig.outgoingServer)
        form.setValue('channels.email.outgoingPort', gmailConfig.outgoingPort)
      }
    }
  }, [form])

  const handleSaveEmailCredentials = async () => {
    if (!currentSite || !siteId || currentSite.id !== siteId) {
      toast.error("Site ID is required to save credentials")
      return
    }
    
    const email = form.getValues("channels.email.email")
    const password = form.getValues("channels.email.password")
    const incomingServer = form.getValues("channels.email.incomingServer")
    const incomingPort = form.getValues("channels.email.incomingPort")
    const outgoingServer = form.getValues("channels.email.outgoingServer")
    const outgoingPort = form.getValues("channels.email.outgoingPort")
    
    if (!email) {
      toast.error("Email address is required")
      return
    }
    
    if (!password?.trim() || isStoredSmtpPassword(password)) {
      toast.error("Password is required")
      return
    }
    
    if (selectedProvider === 'Custom') {
      if (!incomingServer) {
        toast.error("Incoming mail server is required")
        return
      }
      
      if (!incomingPort) {
        toast.error("Incoming port is required")
        return
      }
      
      if (!outgoingServer) {
        toast.error("Outgoing mail server is required")
        return
      }
      
      if (!outgoingPort) {
        toast.error("Outgoing port is required")
        return
      }
    } else {
      const providerConfig = EMAIL_PROVIDERS.find(p => p.name === selectedProvider)
      if (providerConfig) {
        form.setValue('channels.email.incomingServer', providerConfig.incomingServer)
        form.setValue('channels.email.incomingPort', providerConfig.incomingPort)
        form.setValue('channels.email.outgoingServer', providerConfig.outgoingServer)
        form.setValue('channels.email.outgoingPort', providerConfig.outgoingPort)
      }
    }
    
    try {
      setIsConnecting(true)
      form.setValue("channels.email.status", "pending_sync")
      form.setValue("channels.email.enabled", true)
      
      const emailConfig = await prepareSmtpSettings(currentSite, form.getValues("channels.email"))
      const configWithProvider = { ...emailConfig, provider: selectedProvider }
      await updateSettings(siteId, {
        channels: { email: configWithProvider },
      })
      setConfirmed(JSON.stringify([siteId, email]))
      form.setValue("channels.email.password", "STORED_SECURELY")
      form.setValue("channels.email.status", "synced")
      toast.success("Email credentials saved securely")
    } catch {
      form.setValue("channels.email.status", "password_required")
      toast.error("Could not save SMTP credentials and settings. Please retry.")
    } finally {
      setIsConnecting(false)
    }
  }

  const handleRemoveEmailCredentials = async (email: string) => {
    if (!siteId || !currentSite || currentSite.id !== siteId) return
    
    try {
      setIsConnecting(true)
      
      const success = await secureTokensService.deleteToken(
        siteId,
        'email',
        email || 'default'
      )
      
      if (success) {
        setConfirmed(null)
        form.setValue("channels.email.status", "password_required")
        form.setValue("channels.email.password", "", { shouldDirty: true })
        const config = await prepareSmtpSettings(currentSite, form.getValues("channels.email"))
        await updateSettings(siteId, { channels: { email: config } })
        toast.success("Email credentials removed")
      } else {
        toast.error("Failed to remove email credentials. Please ensure you're logged in.")
      }
    } catch (error) {
      console.error("Error removing email credentials:", error)
      toast.error("An error occurred while removing email credentials")
    } finally {
      setIsConnecting(false)
    }
  }

  const checkSavedCredentials = async () => {
    if (!siteId || !address) return
    setIsTestingConnection(true)
    try {
      if (await secureTokensService.hasEmailCredentials(siteId, address)) {
        toast.success("Saved SMTP credentials found")
      } else {
        form.setValue("channels.email.status", "password_required")
        form.setValue("channels.email.password", "")
        toast.error("Could not confirm saved SMTP credentials. Enter the password again.")
      }
    } finally {
      setIsTestingConnection(false)
    }
  }

  return {
    form, emailEnabled, hasEmailToken, showPassword, setShowPassword, showAdvancedSettings,
    setShowAdvancedSettings, selectedProvider, handleProviderChange, isConnecting, savingCard,
    isTestingConnection, checkSavedCredentials, handleRemoveEmailCredentials, handleSaveEmailCredentials,
    canStore, handleSave
  }
}
