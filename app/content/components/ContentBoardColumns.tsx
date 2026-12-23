import type { ReactNode } from "react"

export function ContentBoardColumns({ trends, children }: { trends: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(6,minmax(20rem,1fr))] items-start gap-4">
      <div className="min-w-0">{trends}</div>
      <div className="col-span-5 min-w-0">{children}</div>
    </div>
  )
}