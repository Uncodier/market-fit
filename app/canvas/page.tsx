import type { Metadata } from 'next'
import { CanvasCollection } from './CanvasCollection'
import { CanvasLibraryGate } from '@/app/components/canvas/CanvasLibraryGate'
import { CanvasDemoBoundary } from './demo/CanvasDemoBoundary'

export const metadata: Metadata = { title: 'Canvas', description: 'Arrange visual layers, files and animation on a timeline.' }

export default function CanvasPage() {
  return <CanvasDemoBoundary><CanvasLibraryGate><CanvasCollection /></CanvasLibraryGate></CanvasDemoBoundary>
}