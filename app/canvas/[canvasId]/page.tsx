import { notFound } from 'next/navigation'
import { uuidSchema, versionSchema } from '@/lib/canvas/contracts'
import { CanvasLibraryGate } from '@/app/components/canvas/CanvasLibraryGate'
import { CanvasEditorScreen } from '../CanvasEditorScreen'
import { CanvasDemoEditorBoundary } from '../demo/CanvasDemoEditorBoundary'

export default async function CanvasDetail({ params, searchParams }: {
  params: Promise<{ canvasId: string }>; searchParams: Promise<{ version?: string | string[] }>
}) {
  const [{ canvasId }, { version }] = await Promise.all([params, searchParams])
  if (!uuidSchema.safeParse(canvasId).success || (version !== undefined &&
    (typeof version !== 'string' || !/^[1-9]\d{0,9}$/.test(version) || !versionSchema.safeParse(Number(version)).success))) notFound()
  const target = { canvasId, version: version ? Number(version) : undefined }
  return <CanvasDemoEditorBoundary key={`${canvasId}:${version ?? 'head'}`} {...target}>
    <CanvasLibraryGate><CanvasEditorScreen {...target} /></CanvasLibraryGate>
  </CanvasDemoEditorBoundary>
}