import { Suspense } from "react"
import { JournalEntriesClient } from "../components/JournalEntriesClient"

import { JournalEntriesTableSkeleton } from "../components/JournalEntriesTable"

export default function JournalEntriesPage() {
  return (
    <Suspense fallback={<div className="min-w-0 p-4 md:px-8"><JournalEntriesTableSkeleton /></div>}>
      <JournalEntriesClient />
    </Suspense>
  )
}
