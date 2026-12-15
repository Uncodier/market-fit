"use client"

import React, { useMemo, useState } from "react"
import { CalendarBlock, Reservation } from "@/app/types"
import { updateReservationStatus } from "../actions"
import { deleteCalendarBlock } from "../calendar-blocks-actions"
import { toast } from "sonner"
import { useLocalization } from "@/app/context/LocalizationContext"
import {
  CalendarBlockDataRow,
  ReservationDataRow,
  ReservationGroupHeader,
  ReservationsEmpty,
  ReservationsTableFrame,
} from "./reservation-table"
import { compareReservationStartTime, sortReservationGroups, sortReservations, type ReservationSortBy } from "../reservation-helpers"
import { reservationTimelineEntries } from "../calendar-block-helpers"
import { sliceReservationGroups, useReservationListPage } from "./use-reservation-list-page"

interface ReservationsListProps {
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
    const reservationGroups = sortReservationGroups(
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
        }, {} as Record<string, Reservation[]>)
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
      groups.sort((a, b) => {
        const firstA = a.reservations[0] || a.blocks[0]
        const firstB = b.reservations[0] || b.blocks[0]
        if (!firstA || !firstB) return 0
        return compareReservationStartTime(firstA, firstB, sortBy)
      })
    }

    return groups.map(({ key, title, reservations, blocks }) => ({
      key, title, rows: reservationTimelineEntries(reservations, blocks),
    }))
  }, [reservations, blocks, sortBy, t])
  const pagination = useReservationListPage(pageScope, reservations.length + blocks.length)
  const pageGroups = sliceReservationGroups(grouped, group => group.rows, pagination)

  if (reservations.length === 0 && blocks.length === 0) {
    return <ReservationsEmpty />
  }

  return (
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
              onEdit={onEditBlock}
              onDelete={handleDeleteBlock}
              deleting={updating === item.id}
            />
          ) : (
            <ReservationDataRow
              key={item.id}
              reservation={item.reservation}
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
  )
}
