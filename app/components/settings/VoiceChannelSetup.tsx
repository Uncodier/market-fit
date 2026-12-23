import { useState, useEffect } from "react"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { toast } from "sonner"
import { apiClient } from "@/app/services/api-client-service"
import { SectionCardContent } from "@/app/components/ui/section-card"
import { SupportChannelActions } from "./support-channel-footer"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/components/ui/select"
import { RadioGroup, RadioGroupItem } from "@/app/components/ui/radio-group"
import { Skeleton } from "@/app/components/ui/skeleton"
import { SettingsSelectionLoading } from "./settings-loading"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/app/components/ui/tabs"
import { Badge } from "@/app/components/ui/badge"
import { Alert, AlertTitle, AlertDescription } from "@/app/components/ui/alert"
import { AlertTriangle } from "@/app/components/ui/icons"
import {
  buildAvailablePhoneNumbersQuery,
  canAssignPhoneNumber,
  createPhoneConnectionMetadata,
  formatPhoneNumber,
  formatPhoneCapabilities,
  getRequirementSummary,
  getVoiceConnectionSuccessMessage,
  getVoiceConnectionStatus,
  unwrapPurchasedPhoneNumber,
  unwrapZavuItems,
  type ZavuPhoneNumber,
  type ZavuPhoneNumberType,
  type ZavuRegulatoryRequirement,
} from "./zavu-phone-number-utils"
import { ChannelSetupStepper } from "./ChannelSetupStepper"
import { buildPhoneSetupSteps } from "./channel-setup-steps"
import { VoiceAgentSettingsFields } from "./VoiceAgentSettingsFields"
import {
  readVoiceAgentSettings,
  type VoiceAgentSettingsValue,
} from "./voice-agent-settings"
import { useZavuVoiceOptions } from "./use-zavu-voice-options"
import { useCanManageVoiceChannel } from "./use-can-manage-voice-channel"

export function VoiceChannelSetup({ 
  siteId, 
  channel, 
  newAccountOnly = false,
  onConnected 
}: { 
  siteId: string, 
  channel: any, 
  newAccountOnly?: boolean,
  onConnected: (payload: any) => void | Promise<void>
}) {
  const [tab, setTab] = useState<"existing" | "new">("existing")
  
  // New Number State
  const [countryCode, setCountryCode] = useState("US")
  const [numberType, setNumberType] = useState<ZavuPhoneNumberType>("local")
  const [numberContains, setNumberContains] = useState("")
  const [isSearching, setIsSearching] = useState(false)
  const [searchResults, setSearchResults] = useState<ZavuPhoneNumber[]>([])
  
  // Existing Number State
  const [ownedNumbers, setOwnedNumbers] = useState<ZavuPhoneNumber[]>([])
  const [isLoadingOwned, setIsLoadingOwned] = useState(true)
  const [requirements, setRequirements] = useState<ZavuRegulatoryRequirement[]>([])

  const [selectedNumber, setSelectedNumber] = useState("")
  const [isConnecting, setIsConnecting] = useState(false)
  const [voiceSettings, setVoiceSettings] = useState<VoiceAgentSettingsValue>(
    () => readVoiceAgentSettings(channel)
  )
  const [voiceSettingsTouched, setVoiceSettingsTouched] = useState(false)
  const voiceOptions = useZavuVoiceOptions(newAccountOnly ? "" : siteId)
  const canManageVoice = useCanManageVoiceChannel()
  const eligibleOwnedNumbers = ownedNumbers.filter((number) => canAssignPhoneNumber(number, "voice", newAccountOnly))
  const setupSteps = buildPhoneSetupSteps(channel)

  useEffect(() => {
    if (voiceSettingsTouched || !voiceOptions.preferences) return
    setVoiceSettings({
      language: voiceOptions.preferences.language,
      ttsVoiceId: voiceOptions.preferences.ttsVoiceId || "",
    })
  }, [
    voiceOptions.preferences?.language,
    voiceOptions.preferences?.ttsVoiceId,
    voiceSettingsTouched,
  ])

  useEffect(() => {
    const fetchOwnedNumbers = async () => {
      try {
        const response = await apiClient.get(
          `/api/integrations/zavu/phone-numbers?siteId=${encodeURIComponent(siteId)}`
        )
        if (response.success && response.data) {
          const numbers = unwrapZavuItems<ZavuPhoneNumber>(response.data)
          setOwnedNumbers(numbers)
          if (numbers.length === 0) {
            setTab("new")
          }
        }
      } catch (error) {
        console.error("Failed to fetch owned numbers", error)
      } finally {
        setIsLoadingOwned(false)
      }
    }
    
    fetchOwnedNumbers()
  }, [siteId])

  const handleSearch = async () => {
    setIsSearching(true)
    setSearchResults([])
    setSelectedNumber("")
    
    try {
      const query = new URLSearchParams(buildAvailablePhoneNumbersQuery({
        countryCode,
        type: numberType,
        contains: numberContains,
        capabilities: ["voice"],
      }))
      query.set("siteId", siteId)
        
      const response = await apiClient.get(
        `/api/integrations/zavu/phone-numbers/available?${query.toString()}`
      )
      
      if (!response.success) {
        throw new Error(response.error?.message || "Failed to search phone numbers")
      }
      
      const numbers = unwrapZavuItems<ZavuPhoneNumber>(response.data)
        .filter((number) => canAssignPhoneNumber(number, "voice", newAccountOnly))
      if (numbers.length === 0) {
        toast.info("No phone numbers found for the selected criteria")
        return
      }
      
      setSearchResults(numbers)
    } catch (error: any) {
      toast.error(error.message || "An error occurred while searching")
    } finally {
      setIsSearching(false)
    }
  }

  const handleConnect = async () => {
    if (!selectedNumber) {
      toast.error("Please select a phone number")
      return
    }

    setIsConnecting(true)
    setRequirements([])
    let purchasedNumber: ZavuPhoneNumber | undefined
    try {
      const selected =
        [...ownedNumbers, ...searchResults].find((number) => number.phoneNumber === selectedNumber) ||
        { phoneNumber: selectedNumber }

      if (tab === "new") {
        const reqUrl = `/api/integrations/zavu/phone-numbers/requirements?siteId=${encodeURIComponent(siteId)}&phoneNumber=${encodeURIComponent(selectedNumber)}`
        const reqsResponse = await apiClient.get(reqUrl)
        if (!reqsResponse.success) {
          throw new Error(reqsResponse.error?.message || "Could not verify regulatory requirements")
        }
        const regulatoryRequirements = unwrapZavuItems<ZavuRegulatoryRequirement>(reqsResponse.data)
        setRequirements(regulatoryRequirements)

        const purchaseResponse = await apiClient.post("/api/integrations/zavu/phone-numbers", {
          siteId,
          phoneNumber: selectedNumber,
          name: channel.name,
          type: numberType,
        })
        
        if (!purchaseResponse.success) {
          throw new Error(purchaseResponse.error?.message || "Failed to purchase phone number")
        }
        purchasedNumber = unwrapPurchasedPhoneNumber(purchaseResponse.data)
      }

      const response = await apiClient.post("/api/integrations/zavu/voice", {
        siteId,
        channelId: channel.id,
        name: channel.name,
        phoneNumber: selectedNumber,
        active: true,
        ...(!newAccountOnly && voiceSettingsTouched
          ? {
              language: voiceSettings.language,
              ttsVoiceId: voiceSettings.ttsVoiceId || null,
            }
          : {}),
      })

      if (!response.success) {
        throw new Error(response.error?.message || "Failed to connect Voice channel")
      }

      const payload = createPhoneConnectionMetadata({
        channel: "voice",
        selected,
        purchased: purchasedNumber,
        responseData: response.data,
      })
      if (!payload.senderId) {
        throw new Error("Zavu did not return a sender ID for the Voice channel")
      }
      const status = getVoiceConnectionStatus(payload)
      await onConnected({
        ...payload,
        status,
      })
      toast.success(getVoiceConnectionSuccessMessage(status))
    } catch (error: any) {
      const message = error.message || "An error occurred"
      toast.error(
        purchasedNumber
          ? `${message}. The number was purchased and remains available under Existing Number; retry activation there.`
          : message
      )
    } finally {
      setIsConnecting(false)
    }
  }

  return (
    <>
      <SectionCardContent className="space-y-4 pt-0">
        <ChannelSetupStepper steps={setupSteps} className="pb-2" />
        <div className="space-y-2">
          <h4 className="text-sm font-medium">Connect Voice/Audio Agent</h4>
          <p className="text-xs text-muted-foreground">
            Activate the autonomous Voice agent. Select an existing number or search for a new one.
          </p>
        </div>

        {!newAccountOnly && <div className="rounded-lg border border-black/5 bg-muted/20 p-4 dark:border-white/5">
          <VoiceAgentSettingsFields
            value={voiceSettings}
            onChange={(value) => {
              setVoiceSettings(value)
              setVoiceSettingsTouched(true)
            }}
            options={voiceOptions}
            onRetry={() => {
              void voiceOptions.mutate()
            }}
            disabled={isConnecting || !canManageVoice}
          />
          {!canManageVoice && (
            <p className="mt-2 text-xs text-muted-foreground">
              Only site owners and administrators can change Voice settings.
            </p>
          )}
        </div>}

        <Tabs value={tab} onValueChange={(v) => { setTab(v as any); setSelectedNumber(""); }}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="existing">Use Existing Number</TabsTrigger>
            <TabsTrigger value="new">Buy New Number</TabsTrigger>
          </TabsList>
          
          <TabsContent value="existing" className="mt-4 space-y-4">
            {isLoadingOwned ? (
              <SettingsSelectionLoading label="Loading Voice phone numbers" variant="phone" />
            ) : eligibleOwnedNumbers.length === 0 ? (
              <div className="text-center py-6 bg-muted/30 rounded-md">
                <p className="text-sm text-muted-foreground">You don't have any phone numbers yet.</p>
                <Button variant="link" onClick={() => setTab("new")} className="mt-2 h-auto p-0">
                  Search for a new number
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <Label className="text-xs font-medium">Select one of your numbers</Label>
                <RadioGroup value={selectedNumber} onValueChange={setSelectedNumber}>
                  {eligibleOwnedNumbers.map((result, idx) => (
                    <div key={idx} className="flex items-center space-x-2 border rounded-md p-3 hover:bg-muted/50 cursor-pointer" onClick={() => setSelectedNumber(result.phoneNumber)}>
                      <RadioGroupItem value={result.phoneNumber} id={`owned-${idx}`} />
                      <div className="flex flex-1 items-center justify-between">
                        <div className="grid">
                          <Label htmlFor={`owned-${idx}`} className="text-sm font-medium cursor-pointer">
                            {result.name || formatPhoneNumber(result.phoneNumber)}
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            {result.capabilities ? "" : formatPhoneNumber(result.phoneNumber)}
                          </p>
                        </div>
                        {result.capabilities && (
                          <div className="flex gap-1">
                            {formatPhoneCapabilities(result.capabilities).map((cap) => (
                              <Badge key={cap} variant="secondary" className="capitalize">
                                {cap}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </RadioGroup>
              </div>
            )}
          </TabsContent>

          <TabsContent value="new" className="mt-4 space-y-4">
            {countryCode === "US" || countryCode === "CA" ? (
              <Alert className="bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800 [&>svg]:text-amber-600 dark:[&>svg]:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>No Regulatory Documents Required</AlertTitle>
                <AlertDescription className="mt-2 text-amber-800 dark:text-amber-300">
                  Zavu sells US and Canadian numbers without phone-number regulatory requirements.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert className="bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800 [&>svg]:text-amber-600 dark:[&>svg]:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Regulatory Requirements</AlertTitle>
                <AlertDescription className="mt-2 text-amber-800 dark:text-amber-300">
                  Requirements vary by country and number type. Zavu checks the selected number before purchase and only requests documents when required.
                </AlertDescription>
              </Alert>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label className="text-xs">Country</Label>
                <Select value={countryCode} onValueChange={setCountryCode}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select country" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="US">United States (US)</SelectItem>
                    <SelectItem value="GB">United Kingdom (GB)</SelectItem>
                    <SelectItem value="CA">Canada (CA)</SelectItem>
                    <SelectItem value="AU">Australia (AU)</SelectItem>
                    <SelectItem value="MX">Mexico (MX)</SelectItem>
                    <SelectItem value="BR">Brazil (BR)</SelectItem>
                    <SelectItem value="CL">Chile (CL)</SelectItem>
                    <SelectItem value="CO">Colombia (CO)</SelectItem>
                    <SelectItem value="PE">Peru (PE)</SelectItem>
                    <SelectItem value="AR">Argentina (AR)</SelectItem>
                    <SelectItem value="ES">Spain (ES)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-xs">Number Type</Label>
                <Select value={numberType} onValueChange={(value) => setNumberType(value as ZavuPhoneNumberType)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="local">Local</SelectItem>
                    <SelectItem value="national">National</SelectItem>
                    <SelectItem value="mobile">Mobile</SelectItem>
                    <SelectItem value="tollFree">Toll-free</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              
              <div className="space-y-2">
                <Label className="text-xs">Number Contains (Optional)</Label>
                <Input 
                  type="text" 
                  placeholder="e.g. 415" 
                  value={numberContains}
                  onChange={(e) => setNumberContains(e.target.value)}
                />
              </div>
            </div>
            
            <Button 
              type="button" 
              variant="secondary"
              onClick={handleSearch} 
              disabled={isSearching}
              className="w-full"
            >
              {isSearching ? "Searching..." : "Search Numbers"}
            </Button>

            {isSearching ? (
              <div className="space-y-3 mt-4 pt-4 border-t">
                <Skeleton className="h-4 w-48 mb-2" />
                <div className="space-y-3">
                  <Skeleton className="h-[74px] w-full rounded-md" />
                  <Skeleton className="h-[74px] w-full rounded-md" />
                  <Skeleton className="h-[74px] w-full rounded-md" />
                </div>
              </div>
            ) : searchResults.length > 0 && (
              <div className="space-y-3 mt-4 pt-4 border-t">
                <Label className="text-xs font-medium">Select a Phone Number to Buy</Label>
                <RadioGroup value={selectedNumber} onValueChange={setSelectedNumber}>
                  {searchResults.map((result, idx) => (
                    <div key={idx} className="flex items-center space-x-2 border rounded-md p-3 hover:bg-muted/50 cursor-pointer" onClick={() => setSelectedNumber(result.phoneNumber)}>
                      <RadioGroupItem value={result.phoneNumber} id={`phone-${idx}`} />
                      <div className="flex flex-1 items-center justify-between">
                        <div className="grid">
                          <Label htmlFor={`phone-${idx}`} className="text-sm font-medium cursor-pointer">
                            {formatPhoneNumber(result.phoneNumber)}
                          </Label>
                          {(result.locality || result.region) && (
                            <p className="text-xs text-muted-foreground">
                              {[result.locality, result.region].filter(Boolean).join(", ")}
                            </p>
                          )}
                          {result.pricing && (
                            <p className="text-xs text-muted-foreground">
                              {result.pricing.isFreeEligible
                                ? "Eligible for included number"
                                : `$${result.pricing.monthlyPrice ?? 0}/month`}
                              {(result.pricing.upfrontPrice ?? 0) > 0
                                ? ` + $${result.pricing.upfrontPrice} upfront`
                                : ""}
                            </p>
                          )}
                        </div>
                        {result.capabilities && (
                          <div className="flex gap-1">
                            {formatPhoneCapabilities(result.capabilities).map((cap) => (
                              <Badge key={cap} variant="secondary" className="capitalize">
                                {cap}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </RadioGroup>
              </div>
            )}

            {getRequirementSummary(requirements).length > 0 && (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Regulatory review required</AlertTitle>
                <AlertDescription>
                  Required information: {getRequirementSummary(requirements).join(", ")}. Previously submitted
                  information will be reused when valid; otherwise Zavu will reject the purchase without charging.
                </AlertDescription>
              </Alert>
            )}
          </TabsContent>
        </Tabs>
      </SectionCardContent>

      <SupportChannelActions>
        <Button 
          type="button" 
          onClick={handleConnect} 
          disabled={isConnecting || !selectedNumber || !canManageVoice}
        >
          {isConnecting 
            ? (tab === "new" ? "Purchasing & Activating..." : "Activating Voice Agent...") 
            : (tab === "new" ? "Buy Number & Activate" : "Activate Voice Agent")}
        </Button>
      </SupportChannelActions>
    </>
  )
}
