import { useState } from "react"

const PAGE_SIZE = 50

export interface ReservationListPage {
  page: number
  totalPages: number
  totalRows: number
  firstRow: number
  lastRow: number
  onPageChange: (page: number) => void
}

export function useReservationListPage(scope: string, totalRows: number): ReservationListPage {
  const [selection, setSelection] = useState({ scope, page: 1 })
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE))
  const page = selection.scope === scope ? Math.min(selection.page, totalPages) : 1
  if (selection.scope !== scope || selection.page !== page) setSelection({ scope, page })

  return {
    page, totalPages, totalRows,
    firstRow: (page - 1) * PAGE_SIZE,
    lastRow: Math.min(page * PAGE_SIZE, totalRows),
    onPageChange: (nextPage) => setSelection({ scope, page: nextPage }),
  }
}

export function sliceReservationGroups<T, Row>(
  groups: T[],
  getRows: (group: T) => Row[],
  { firstRow, lastRow }: ReservationListPage,
): { group: T; rows: Row[] }[] {
  let offset = 0
  return groups.flatMap((group) => {
    const rows = getRows(group)
    const start = offset
    offset += rows.length
    if (offset <= firstRow || start >= lastRow) return []
    return [{ group, rows: rows.slice(Math.max(0, firstRow - start), lastRow - start) }]
  })
}