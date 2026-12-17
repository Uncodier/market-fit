"use client"

import React, { useMemo, useState } from "react"
import { CalendarBlock, Reservation } from "@/app/types"
import { updateReservationStatus } from "../actions"
import { deleteCalendarBlock } from "../calendar-blocks-actions"
import { toast } from "sonner"
import { useLocalization } from "@/app/context/LocalizationContext"
import { format } from 'date-fns'
import {
  CalendarBlockDataRow,
  ReservationDataRow,
  ReservationGroupHeader,
  ReservationsEmpty,
  ReservationsTableFrame,
} from "./reservation-table"
import { compareReservationStartTime, sortReservationGroups, sortReservations, type ReservationSortBy } from "../reservation-helpers"
import { groupTimelineByLocalDate, reservationTimelineEntries } from "../calendar-block-helpers"
import { sliceReservationGroups, useReservationListPage } from "./use-reservation-list-page"
import { GroupingSelector } from '@/app/components/ui/grouping-selector'
import { useCollectionGrouping } from '@/app/hooks/use-collection-grouping'
import { groupCollection, type GroupingField } from '@/lib/collections/grouping'
import { reservationResourceLabel } from '@/app/visits/visit-helpers'

interface ReservationsListProps {
  nativeGroup?: 'service' | 'date'
  pageScope: string
  reservations: Reservation[]
  blocks?: CalendarBlock[]
  sortBy: ReservationSortBy
  siteId: string
  onUpdate: () => void
  onEdit: (reservation: Reservation) => void
  onEditBlock?: (block: CalendarBlock) => void
  onRegisterPayment?: (reservation: Reservation) => void
}

export function ReservationsList({
  nativeGroup = 'service',
  reservations,
  blocks = [],
  sortBy,
  siteId,
  onUpdate,
  onEdit,
  onEditBlock,
  onRegisterPayment,
  pageScope,
}: ReservationsListProps) {
  const { t } = useLocalization()
  const [updating, setUpdating] = useState<string | null>(null)
  const fields = useMemo<GroupingField<Reservation>[]>(() => [
    { value: 'status', label: t('reservations.table.status'), getValue: row => t(`reservations.status.${row.status}`) },
    { value: 'customer', label: t('reservations.table.customer'), getValue: row => row.lead?.name || row.buyer_profile?.name },
  ], [t])
  const grouping = useCollectionGrouping(reservations, fields, nativeGroup)
  const byDate = !grouping.field && nativeGroup === 'date'

  const handleStatusChange = async (id: string, status: Reservation["status"]) => {
    setUpdating(id)
    const { error } = await updateReservationStatus(siteId, id, status)
    if (error) {
      toast.error(error)
    } else {
      toast.success(t("reservations.toast.updated"))
      onUpdate()
    }
    setUpdating(null)
  }

  const handleDeleteBlock = async (block: CalendarBlock) => {
    setUpdating(block.id)
    const { error } = await deleteCalendarBlock(block.id)
    if (error) {
      toast.error(error)
    } else {
      toast.success(t("reservations.toast.blockRemoved") || "Block removed")
      onUpdate()
    }
    setUpdating(null)
  }

  const grouped = useMemo(() => {
    if (byDate) return groupTimelineByLocalDate(reservations, blocks, sortBy).map(([key, rows]) => ({
      key, title: format(new Date(rows[0].start_time), 'EEEE, MMMM d, yyyy'), rows,
    }))
    const reservationGroups = grouping.field ? groupCollection(sortReservations(reservations, sortBy), grouping.field, t('collectionGrouping.missing'))
      .map(group => ({ key: group.key, title: group.label, reservations: group.rows, blocks: [] as CalendarBlock[] })) : sortReservationGroups(
      Object.entries(
        reservations.reduce((acc, res) => {
          const type = res.resource_type || "catalog_item"
          const serviceName =
            type === "location"
              ? (res.location?.name || t("visits.resource.locationFallback"))
              : type === "employee"
                ? t("visits.resource.teamFallback")
                : (res.catalog_item?.name || t("reservations.resource.unknownService"))
          if (!acc[serviceName]) acc[serviceName] = []
          acc[serviceName].push(res)
          return acc
        }, Object.create(null) as Record<string, Reservation[]>)
      ),
      sortBy
    ).map(([title, items]) => ({
      key: `service:${title}`,
      title,
      reservations: items,
      blocks: [] as CalendarBlock[],
    }))

    const groups = [...reservationGroups]
    if (blocks.length > 0) {
      groups.push({
        key: "blocked-time",
        title: t("reservations.blocks.blockedTime") || "Blocked time",
        reservations: [],
        blocks: sortReservations(blocks, sortBy),
      })
      if (!grouping.field) groups.sort((a, b) => {
        const firstA = a.reservations[0] || a.blocks[0]
        const firstB = b.reservations[0] || b.blocks[0]
        if (!firstA || !firstB) return 0
        return compareReservationStartTime(firstA, firstB, sortBy)
      })
    }

    return groups.map(({ key, title, reservations, blocks }) => ({
      key, title, rows: reservationTimelineEntries(reservations, blocks),
    }))
  }, [reservations, blocks, sortBy, t, grouping.field, byDate])
  const pagination = useReservationListPage(JSON.stringify([pageScope, grouping.value]), reservations.length + blocks.length)
  const pageGroups = sliceReservationGroups(grouped, group => group.rows, pagination)

  if (reservations.length === 0 && blocks.length === 0) {
    return <ReservationsEmpty />
  }

  return (
    <>
    {grouping.suggestions.length > 0 && <div className="mb-2 flex justify-end">
      <GroupingSelector {...grouping} defaults={[{ value: nativeGroup, label: t(`reservations.table.${nativeGroup}`) }]} />
    </div>}
    <ReservationsTableFrame count={reservations.length} blocksCount={blocks.length} pagination={pagination}>
      {pageGroups.map(({ group, rows }) => (
        <React.Fragment key={group.key}>
          <ReservationGroupHeader
            title={group.title}
            count={group.rows.length}
          />
          {rows.map((item) => item.kind === "block" ? (
            <CalendarBlockDataRow
              key={item.id}
              block={item.block}
              showDate={!byDate}
              onEdit={onEditBlock}
              onDelete={handleDeleteBlock}
              deleting={updating === item.id}
            />
          ) : (
            <ReservationDataRow
              key={item.id}
              reservation={item.reservation}
              customerMeta={grouping.field || byDate ? reservationResourceLabel(item.reservation) : undefined}
              showDate={!byDate}
              siteId={siteId}
              updating={updating === item.id}
              onStatusChange={handleStatusChange}
              onEdit={onEdit}
              onRegisterPayment={onRegisterPayment}
            />
          ))}
        </React.Fragment>
      ))}
    </ReservationsTableFrame>
    </>
  )
}
