"use client"

import React, { useState } from "react"
import { cn } from "@/lib/utils"
import {
  SectionCard,
  SectionCardHeader,
  SectionCardTitle,
  SectionCardDescription,
  SectionCardContent,
  SectionCardFooter,
} from "@/app/components/ui/section-card"
import { Button } from "@/app/components/ui/button"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import { Plus, PlusCircle, Trash2, Calendar as CalendarIcon, Users, Clock, Link as LinkIcon, Copy, Edit, ChevronDown, ChevronRight } from "@/app/components/ui/icons"
import { toast } from "sonner"
import { useLocalization } from "@/app/context/LocalizationContext"
import { useSite, RoundRobinCalendar } from "@/app/context/SiteContext"
import { ActionFooter } from "@/app/components/ui/card-footer"
import { Checkbox } from "@/app/components/ui/checkbox"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { siteMembersService } from "@/app/services/site-members-service"
import { assignableSiteMembers } from "@/lib/auth/assignable-site-members"
import { ConfirmDialog } from "@/app/components/ui/confirm-dialog"
import { copyToClipboard } from "@/app/utils/clipboard"

export function CalendarSection() {
  const { t } = useLocalization()
  const { currentSite, updateSettings } = useSite()
  const [isUpdating, setIsUpdating] = useState(false)
  
  const calendars = currentSite?.settings?.calendars || []
  const [teamMembers, setTeamMembers] = useState<{name: string, email: string}[]>([])

  const reportMembersError = React.useEffectEvent(() => toast.error(t("settings.calendars.loadMembersError")))

  React.useEffect(() => {
    let mounted = true;
    setTeamMembers([]);
    if (currentSite?.id) {
      siteMembersService.getMembers(currentSite.id).then(members => {
        if (!mounted) return;
        const formattedMembers = assignableSiteMembers(members).map(m => ({ email: m.email, name: m.name || m.email }));
        
        setTeamMembers(formattedMembers);
      }).catch(err => {
        console.error("Error fetching site members:", err);
        if (mounted) {
          setTeamMembers([]);
          reportMembersError();
        }
      });
    }
    return () => { mounted = false; };
  }, [currentSite?.id, currentSite?.settings?.team_members]);

  const [editingCalendar, setEditingCalendar] = useState<Partial<RoundRobinCalendar> | null>(null)
  const [calendarToDelete, setCalendarToDelete] = useState<string | null>(null)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)

  const handleAddCalendar = () => {
    setEditingCalendar({
      id: crypto.randomUUID(),
      name: "",
      slug: "",
      member_ids: [],
      duration: 30,
      buffer: 15,
      created_at: new Date().toISOString()
    })
  }

  const persistCalendars = async (updated: RoundRobinCalendar[]) => {
    if (!currentSite?.id) throw new Error("No site selected")
    await updateSettings(currentSite.id, { calendars: updated })
  }

  const handleSaveCalendar = async () => {
    if (!editingCalendar?.name || !editingCalendar?.slug) {
      toast.error(t("settings.calendars.nameSlugRequired"))
      return
    }

    if (!editingCalendar.member_ids?.length) {
      toast.error(t("settings.calendars.memberRequired"))
      return
    }

    setIsUpdating(true)
    try {
      const updatedCalendars = calendars.some(c => c.id === editingCalendar.id)
        ? calendars.map(c => c.id === editingCalendar.id ? editingCalendar as RoundRobinCalendar : c)
        : [...calendars, editingCalendar as RoundRobinCalendar]

      await persistCalendars(updatedCalendars)
      
      setEditingCalendar(null)
      toast.success(t("settings.calendars.saved"))
    } catch (error) {
      console.error(error)
      toast.error(t("settings.calendars.saveError"))
    } finally {
      setIsUpdating(false)
    }
  }

  const handleDeleteCalendar = async (id: string) => {
    setIsUpdating(true)
    try {
      const updatedCalendars = calendars.filter(c => c.id !== id)
      await persistCalendars(updatedCalendars)
      setCalendarToDelete(null)
      toast.success(t("settings.calendars.deleted"))
    } catch (error) {
      console.error(error)
      toast.error(t("settings.calendars.deleteError"))
      throw error
    } finally {
      setIsUpdating(false)
    }
  }

  const toggleMember = (email: string) => {
    if (!editingCalendar) return
    const currentMembers = editingCalendar.member_ids || []
    const newMembers = currentMembers.includes(email)
      ? currentMembers.filter(m => m !== email)
      : [...currentMembers, email]
    
    setEditingCalendar({ ...editingCalendar, member_ids: newMembers })
  }

  const handleCopyUrl = async (slug: string) => {
    const siteSlug = getSiteSlug()
    const url = typeof window !== 'undefined' 
      ? `${window.location.origin}/book/${siteSlug}/rr/${slug}` 
      : `/book/${siteSlug}/rr/${slug}`
    const copied = await copyToClipboard(url)
    if (copied) {
      toast.success(t("settings.calendars.copied"))
    } else {
      toast.error(t("settings.calendars.copyError"))
    }
  }

  const getSiteSlug = () => {
    return currentSite?.name?.toLowerCase().replace(/[^a-z0-9-]/g, '-') || currentSite?.id || "default"
  }

  return (
    <div id="calendars" className="space-y-6 font-inter">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold flex items-center gap-2">
            <CalendarIcon className="h-6 w-6 text-foreground" />
            {t("settings.calendars.title")}
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            {t("settings.calendars.description")}
          </p>
        </div>
        {!(editingCalendar && !calendars.some(c => c.id === editingCalendar.id)) && (
          <Button type="button" onClick={handleAddCalendar} size="sm" variant="outline" className="gap-2">
            <PlusCircle className="mr-2 h-4 w-4" />
            {t("settings.calendars.add")}
          </Button>
        )}
      </div>

      <div className="grid gap-4">
        {/* New Calendar Form */}
        {editingCalendar && !calendars.some(c => c.id === editingCalendar.id) && (
          <SectionCard >
            <SectionCardHeader>
              <SectionCardTitle>{t("settings.calendars.new")}</SectionCardTitle>
            </SectionCardHeader>
            <SectionCardContent className="space-y-4 border-t border-border">
              <div className="grid gap-5 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label className="text-xs font-semibold text-muted-foreground" htmlFor="rr-name-new">{t("settings.calendars.name")}</Label>
                  <Input 
                    id="rr-name-new" 
                    placeholder={t("settings.calendars.nameExample")}
                    className="bg-background h-12 text-base"
                    value={editingCalendar.name || ""}
                    onChange={(e) => setEditingCalendar({ ...editingCalendar, name: e.target.value })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label className="text-xs font-semibold text-muted-foreground" htmlFor="rr-slug-new">{t("settings.calendars.slug")}</Label>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground whitespace-nowrap">/book/.../rr/</span>
                    <Input 
                      id="rr-slug-new" 
                      placeholder={t("settings.calendars.slugExample")}
                      className="bg-background h-12 text-base"
                      value={editingCalendar.slug || ""}
                      onChange={(e) => setEditingCalendar({ ...editingCalendar, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label className="text-xs font-semibold text-muted-foreground" htmlFor="rr-duration-new">{t("settings.calendars.duration")}</Label>
                  <Input 
                    id="rr-duration-new" 
                    type="number"
                    className="bg-background h-12 text-base"
                    value={editingCalendar.duration || 30}
                    onChange={(e) => setEditingCalendar({ ...editingCalendar, duration: parseInt(e.target.value) || 30 })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label className="text-xs font-semibold text-muted-foreground" htmlFor="rr-buffer-new">{t("settings.calendars.buffer")}</Label>
                  <Input 
                    id="rr-buffer-new" 
                    type="number"
                    className="bg-background h-12 text-base"
                    value={editingCalendar.buffer || 0}
                    onChange={(e) => setEditingCalendar({ ...editingCalendar, buffer: parseInt(e.target.value) || 0 })}
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label className="text-xs font-semibold text-muted-foreground" htmlFor="rr-location-new">{t("settings.calendars.location")}</Label>
                <Input 
                  id="rr-location-new" 
                  placeholder={t("settings.calendars.locationExample")}
                  className="bg-background h-12 text-base"
                  value={editingCalendar.location || ""}
                  onChange={(e) => setEditingCalendar({ ...editingCalendar, location: e.target.value })}
                />
              </div>

              <div className="space-y-3">
                <Label className="text-xs font-semibold text-muted-foreground">{t("settings.calendars.assign")}</Label>
                <div className="grid gap-2 border border-border rounded-md p-4 bg-background max-h-60 overflow-y-auto">
                  {teamMembers.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">{t("settings.calendars.noMembers")}</p>
                  ) : (
                    teamMembers.map((member) => (
                      <div key={member.email} className="flex items-center space-x-2">
                        <Checkbox 
                          id={`member-new-${member.email}`} 
                          checked={editingCalendar.member_ids?.includes(member.email)}
                          onCheckedChange={() => toggleMember(member.email)}
                        />
                        <Label 
                          htmlFor={`member-new-${member.email}`}
                          className="text-sm font-normal cursor-pointer flex-1"
                        >
                          {member.name || member.email} <span className="text-muted-foreground">({member.email})</span>
                        </Label>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </SectionCardContent>
            
            <ActionFooter>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" onClick={() => setEditingCalendar(null)}>{t("settings.calendars.cancel")}</Button>
                <Button type="button" variant="outline" size="sm" onClick={handleSaveCalendar} disabled={isUpdating}>
                  {isUpdating ? t("settings.calendars.saving") : t("settings.calendars.create")}
                </Button>
              </div>
            </ActionFooter>
          </SectionCard>
        )}

        {calendars.length === 0 && !editingCalendar ? (
          <div className="py-6">
            <EmptyCard 
              icon={<CalendarIcon />}
              title={t("settings.calendars.empty")}
              description={t("settings.calendars.emptyDescription")}
            />
          </div>
        ) : (
          calendars.map((calendar) => {
            const count = calendar.member_ids?.length || 0
            const isEditing = editingCalendar?.id === calendar.id
            const bookingUrl = `/book/${getSiteSlug()}/rr/${calendar.slug}`
            
            return (
              <SectionCard 
                key={calendar.id}
                id={`calendar-${calendar.id}`}
              >
                {/* Summary View */}
                <SectionCardHeader className="cursor-pointer hover:bg-muted/50 transition-colors group"
                  onClick={() => isEditing ? setEditingCalendar(null) : setEditingCalendar(calendar)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 flex-1">
                      <Users className="h-5 w-5 text-muted-foreground shrink-0" />
                      <div className="flex-1 min-w-0">
                        <SectionCardTitle className="truncate">{calendar.name}</SectionCardTitle>
                        <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                          <span className="flex items-center gap-1.5 shrink-0">
                            {t(count === 1 ? "settings.calendars.member" : "settings.calendars.members", { count })}
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            {t("settings.calendars.minutes", { count: calendar.duration })}
                          </span>
                          <div className="flex items-center gap-1.5 min-w-0" onClick={(e) => e.stopPropagation()}>
                            <LinkIcon className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate hover:text-primary transition-colors cursor-pointer">{bookingUrl}</span>
                            <Button 
                              type="button"
                              aria-label={t("settings.calendars.copyUrl")}
                              variant="ghost" 
                              size="icon" 
                              className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity ml-1" 
                              onClick={() => handleCopyUrl(calendar.slug)}
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 ml-4">
                      {isEditing ? (
                        <ChevronDown className="h-5 w-5 text-muted-foreground" />
                      ) : (
                        <ChevronRight className="h-5 w-5 text-muted-foreground" />
                      )}
                    </div>
                  </div>
                </SectionCardHeader>

                {/* Edit Form (Expanded) */}
                {isEditing && (
                  <>
                    <SectionCardContent className="space-y-4 border-t border-border">
                      <div className="grid gap-5 md:grid-cols-2">
                        <div className="grid gap-2">
                          <Label className="text-xs font-semibold text-muted-foreground" htmlFor={`rr-name-${calendar.id}`}>{t("settings.calendars.name")}</Label>
                          <Input 
                            id={`rr-name-${calendar.id}`} 
                            placeholder={t("settings.calendars.nameExample")}
                            className="bg-background h-12 text-base"
                            value={editingCalendar.name || ""}
                            onChange={(e) => setEditingCalendar({ ...editingCalendar, name: e.target.value })}
                          />
                        </div>
                        <div className="grid gap-2">
                          <Label className="text-xs font-semibold text-muted-foreground" htmlFor={`rr-slug-${calendar.id}`}>{t("settings.calendars.slug")}</Label>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground whitespace-nowrap">/book/.../rr/</span>
                            <Input 
                              id={`rr-slug-${calendar.id}`} 
                              placeholder={t("settings.calendars.slugExample")}
                              className="bg-background h-12 text-base"
                              value={editingCalendar.slug || ""}
                              onChange={(e) => setEditingCalendar({ ...editingCalendar, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="grid gap-5 md:grid-cols-2">
                        <div className="grid gap-2">
                          <Label className="text-xs font-semibold text-muted-foreground" htmlFor={`rr-duration-${calendar.id}`}>{t("settings.calendars.duration")}</Label>
                          <Input 
                            id={`rr-duration-${calendar.id}`} 
                            type="number"
                            className="bg-background h-12 text-base"
                            value={editingCalendar.duration || 30}
                            onChange={(e) => setEditingCalendar({ ...editingCalendar, duration: parseInt(e.target.value) || 30 })}
                          />
                        </div>
                        <div className="grid gap-2">
                          <Label className="text-xs font-semibold text-muted-foreground" htmlFor={`rr-buffer-${calendar.id}`}>{t("settings.calendars.buffer")}</Label>
                          <Input 
                            id={`rr-buffer-${calendar.id}`} 
                            type="number"
                            className="bg-background h-12 text-base"
                            value={editingCalendar.buffer || 0}
                            onChange={(e) => setEditingCalendar({ ...editingCalendar, buffer: parseInt(e.target.value) || 0 })}
                          />
                        </div>
                      </div>

                      <div className="grid gap-2">
                        <Label className="text-xs font-semibold text-muted-foreground" htmlFor={`rr-location-${calendar.id}`}>{t("settings.calendars.location")}</Label>
                        <Input 
                          id={`rr-location-${calendar.id}`} 
                          placeholder={t("settings.calendars.locationExample")}
                          className="bg-background h-12 text-base"
                          value={editingCalendar.location || ""}
                          onChange={(e) => setEditingCalendar({ ...editingCalendar, location: e.target.value })}
                        />
                      </div>

                      <div className="space-y-3">
                        <Label className="text-xs font-semibold text-muted-foreground">{t("settings.calendars.assign")}</Label>
                        <div className="grid gap-2 border border-border rounded-md p-4 bg-background max-h-60 overflow-y-auto">
                          {teamMembers.length === 0 ? (
                            <p className="text-sm text-muted-foreground italic">{t("settings.calendars.noMembers")}</p>
                          ) : (
                            teamMembers.map((member) => (
                              <div key={member.email} className="flex items-center space-x-2">
                                <Checkbox 
                                  id={`member-${calendar.id}-${member.email}`} 
                                  checked={editingCalendar.member_ids?.includes(member.email)}
                                  onCheckedChange={() => toggleMember(member.email)}
                                />
                                <Label 
                                  htmlFor={`member-${calendar.id}-${member.email}`}
                                  className="text-sm font-normal cursor-pointer flex-1"
                                >
                                  {member.name || member.email} <span className="text-muted-foreground">({member.email})</span>
                                </Label>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </SectionCardContent>
                    
                    <ActionFooter>
                      <div className="flex items-center gap-2">
                        <Button 
                          type="button"
                          variant="outline" 
                          className="text-destructive hover:text-destructive hover:bg-destructive/10"
                          onClick={() => {
                            setCalendarToDelete(calendar.id)
                            setDeleteModalOpen(true)
                          }}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          {t("settings.calendars.remove")}
                        </Button>
                        <Button 
                          type="button"
                          variant="outline" 
                          onClick={() => handleSaveCalendar()} 
                          disabled={isUpdating}
                        >
                          {isUpdating ? t("settings.calendars.saving") : t("settings.calendars.save")}
                        </Button>
                      </div>
                    </ActionFooter>
                  </>
                )}
              </SectionCard>
            )
          })
        )}
      </div>

      <ConfirmDialog
        open={deleteModalOpen}
        onOpenChange={setDeleteModalOpen}
        title={t("settings.calendars.deleteTitle")}
        description={t("settings.calendars.deleteDescription")}
        confirmLabel={t("settings.calendars.delete")}
        cancelLabel={t("settings.calendars.cancel")}
        variant="destructive"
        onConfirm={async () => {
          if (calendarToDelete) {
            await handleDeleteCalendar(calendarToDelete)
          }
        }}
      />
    </div>
  )
}
