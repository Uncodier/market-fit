"use client"

import { type SiteFormValues } from "./form-schema"
import { FormField, FormItem, FormLabel, FormControl, FormMessage, FormDescription } from "../ui/form"
import { Input } from "../ui/input"
import { Switch } from "../ui/switch"
import {
  SectionCard,
  SectionCardHeader,
  SectionCardTitle,
  SectionCardContent,
} from "@/app/components/ui/section-card"
import { ActionFooter } from "../ui/card-footer"
import { Button } from "../ui/button"
import { KeyRound, ShieldCheck, ExternalLink, ChevronDown, ChevronUp, Mail, Globe } from "../ui/icons"
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from "../ui/select"

import { useSmtpEmailSection } from "./use-smtp-email-section"
import { EMAIL_PROVIDERS } from "./smtp-email-providers"

export interface SmtpEmailSectionProps {
  active: boolean
  siteId?: string
  onSave?: (data: SiteFormValues) => void
}

export function SmtpEmailSection({ active, siteId, onSave }: SmtpEmailSectionProps) {
  const {
    form, emailEnabled, hasEmailToken, showPassword, setShowPassword, showAdvancedSettings,
    setShowAdvancedSettings, selectedProvider, handleProviderChange, isConnecting, savingCard,
    isTestingConnection, checkSavedCredentials, handleRemoveEmailCredentials, handleSaveEmailCredentials,
    canStore, handleSave
  } = useSmtpEmailSection({ active, siteId, onSave })

  if (!active) return null

  return (
    <SectionCard id="email-channel">
      <SectionCardHeader>
        <SectionCardTitle className="flex items-center gap-2">
          <Mail className="h-5 w-5" />
          BYOK SMTP Email
        </SectionCardTitle>
        <p className="text-sm text-muted-foreground mt-1">
          Configure email settings to send and receive messages
        </p>
      </SectionCardHeader>
      <SectionCardContent className="space-y-4">
        <FormField
          control={form.control}
          name="channels.email.enabled"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>Enable Email Channel</FormLabel>
                <FormDescription>
                  Activate email functionality for sending and receiving messages
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={(checked) => {
                    field.onChange(checked)
                    if (checked) {
                      const currentStatus = form.getValues("channels.email.status")
                      if (currentStatus === "not_configured") {
                        form.setValue("channels.email.status", "password_required")
                      }
                    } else {
                      form.setValue("channels.email.status", "not_configured")
                    }
                  }}
                />
              </FormControl>
            </FormItem>
          )}
        />

        {emailEnabled && (
          <div className="space-y-4">
            <FormField
              control={form.control}
              name="channels.email.email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Email Address</FormLabel>
                  <FormControl>
                    <Input placeholder="youremail@example.com" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            
            <FormField
              control={form.control}
              name="channels.email.aliases"
              render={({ field }) => {
                const currentEmail = form.getValues("channels.email.email")
                let placeholder = "noreply@example.com, support@example.com, hello@example.com"
                
                if (currentEmail) {
                  const domain = currentEmail.split('@')[1]
                  if (domain) {
                    placeholder = `noreply@${domain}, support@${domain}, hello@${domain}`
                  }
                }
                
                return (
                  <FormItem>
                    <FormLabel>Respond Only Upcoming Messages from Aliases</FormLabel>
                    <FormControl>
                      <Input placeholder={placeholder} {...field} />
                    </FormControl>
                    <FormDescription>
                      The system will only respond to incoming emails addressed to these aliases. Leave empty to respond to all emails received.
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )
              }}
            />
            
            <FormItem>
              <FormLabel>Email Provider</FormLabel>
              <Select value={selectedProvider} onValueChange={handleProviderChange}>
                <SelectTrigger className="flex h-11 w-full rounded-md border border-input bg-background px-2.5 py-2 text-sm placeholder:text-muted-foreground">
                  <SelectValue placeholder="Select provider" />
                </SelectTrigger>
                <SelectContent>
                  {EMAIL_PROVIDERS.map(provider => (
                    <SelectItem key={provider.name} value={provider.name}>
                      {provider.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormDescription>
                Select your email provider to auto-fill server settings
              </FormDescription>
            </FormItem>

            {!hasEmailToken ? (
              <FormField
                control={form.control}
                name="channels.email.password"
                render={({ field }) => {
                  const currentProvider = EMAIL_PROVIDERS.find(p => p.name === selectedProvider)
                  return (
                    <FormItem>
                      <FormLabel>Password</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            type={showPassword ? "text" : "password"}
                            placeholder="••••••••••••"
                            {...field}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="absolute right-2 top-1/2 -translate-y-1/2 h-7 px-2"
                            onClick={() => setShowPassword(!showPassword)}
                          >
                            {showPassword ? "Hide" : "Show"}
                          </Button>
                        </div>
                      </FormControl>
                      <FormDescription>
                        Your password is encrypted and stored securely
                      </FormDescription>
                      {currentProvider && (!field.value || field.value === 'STORED_SECURELY') && (
                        <div className="mt-2 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-md border border-blue-200 dark:border-blue-900">
                          <p className="text-xs text-blue-700 dark:text-blue-300 mb-2">
                            <strong>Important:</strong> {currentProvider.passwordHint}
                          </p>
                          {currentProvider.helpUrl && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => window.open(currentProvider.helpUrl, '_blank')}
                            >
                              <ExternalLink className="h-3 w-3 mr-1" />
                              {currentProvider.helpText}
                            </Button>
                          )}
                        </div>
                      )}
                      <FormMessage />
                    </FormItem>
                  )
                }}
              />
            ) : (
              <div className="flex items-center space-x-2 p-4 bg-green-50 dark:bg-green-900/20 rounded-md border border-green-200 dark:border-green-900">
                <ShieldCheck className="h-5 w-5 text-green-600" />
                <div className="flex-1">
                  <p className="text-sm font-medium">Email password stored securely</p>
                  <p className="text-xs text-muted-foreground">Your credentials are encrypted and stored in a secure vault</p>
                </div>
                <Button 
                  type="button"
                  variant="outline" 
                  size="sm"
                  className="text-red-600 hover:text-red-700"
                  onClick={() => handleRemoveEmailCredentials(form.getValues('channels.email.email') || 'default')}
                  disabled={isConnecting}
                >
                  Remove
                </Button>
              </div>
            )}

            <div className="pt-4 border-t dark:border-white/5 border-black/5">
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-base font-medium">Advanced Settings (Optional)</h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAdvancedSettings(!showAdvancedSettings)}
                  className="h-8 px-2 text-sm"
                >
                  {showAdvancedSettings ? (
                    <>
                      <ChevronUp className="h-4 w-4 mr-1" />
                      Hide
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-4 w-4 mr-1" />
                      Show
                    </>
                  )}
                </Button>
              </div>
              
              {showAdvancedSettings && (
                <>
                  {(() => {
                    const currentProvider = EMAIL_PROVIDERS.find(p => p.name === selectedProvider)
                    return currentProvider && currentProvider.advancedHint ? (
                      <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-900/20 rounded-md border border-amber-200 dark:border-amber-900">
                        <p className="text-xs text-amber-700 dark:text-amber-300 mb-2">
                          <strong>Note:</strong> {currentProvider.advancedHint}
                        </p>
                        {currentProvider.helpUrl && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => window.open(currentProvider.helpUrl, '_blank')}
                          >
                            <ExternalLink className="h-3 w-3 mr-1" />
                            {currentProvider.helpText}
                          </Button>
                        )}
                      </div>
                    ) : null
                  })()}
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                    <FormField
                      control={form.control}
                      name="channels.email.incomingServer"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Incoming Mail Server</FormLabel>
                          <FormControl>
                            <Input placeholder="imap.example.com" {...field} disabled={selectedProvider !== 'Custom'} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="channels.email.incomingPort"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Incoming Port</FormLabel>
                          <FormControl>
                            <Input placeholder="993" {...field} disabled={selectedProvider !== 'Custom'} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="channels.email.outgoingServer"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Outgoing Mail Server</FormLabel>
                          <FormControl>
                            <Input placeholder="smtp.example.com" {...field} disabled={selectedProvider !== 'Custom'} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="channels.email.outgoingPort"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Outgoing Port</FormLabel>
                          <FormControl>
                            <Input placeholder="587" {...field} disabled={selectedProvider !== 'Custom'} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </SectionCardContent>
      {emailEnabled && (
        <ActionFooter>
          <Button 
            type="button"
            variant="outline"
            onClick={() => {
              form.setValue("channels.email", {
                enabled: true,
                email: form.getValues("channels.email.email"),
                password: form.getValues("channels.email.password"),
                incomingServer: "",
                incomingPort: "",
                outgoingServer: "",
                outgoingPort: "",
                status: form.getValues("channels.email.status") || "not_configured"
              })
            }}
          >
            Reset Advanced Settings
          </Button>
          
          {hasEmailToken && (
            <Button
              type="button"
              variant="outline"
              onClick={checkSavedCredentials}
              disabled={isTestingConnection}
            >
              <Globe className="w-4 h-4 mr-2" />
              {isTestingConnection ? "Checking..." : "Check Saved Credentials"}
            </Button>
          )}
          
          {!hasEmailToken && (
            <Button
              type="button"
              variant="default"
              onClick={handleSaveEmailCredentials}
              disabled={isConnecting || !canStore}
            >
              <KeyRound className="w-4 h-4 mr-2" />
              {isConnecting ? "Saving..." : "Save Credentials Securely"}
            </Button>
          )}
          {onSave && (
            <Button
              type="button"
              variant="outline"
              onClick={() => handleSave('email-channel')}
              disabled={isConnecting || savingCard === 'email-channel' || !form.formState.isDirty}
            >
              {savingCard === 'email-channel' ? "Saving..." : "Save"}
            </Button>
          )}
        </ActionFooter>
      )}
    </SectionCard>
  )
}
