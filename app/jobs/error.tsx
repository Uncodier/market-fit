'use client'

import { Button } from '@/app/components/ui/button'

export default function JobsError({ retry }: { retry: () => void }) {
  return <div role="alert" className="space-y-4 text-center">
    <h1 className="text-2xl font-semibold">Jobs are temporarily unavailable</h1>
    <Button variant="outline" onClick={() => retry()}>Try again</Button>
  </div>
}