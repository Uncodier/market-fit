import { CANVAS_NODE } from '@/lib/canvas/node-binding'

export const IMPRENTA_MODE_OPTIONS: readonly { type: string; label: string }[] = [
  { type: "prompt", label: "Text" },
  { type: "generate-image", label: "Image" },
  { type: "generate-video", label: "Video" },
  { type: "generate-audio", label: "Audio" },
  { type: CANVAS_NODE, label: "Canvas" },
  { type: "generate-audience", label: "Audience" },
  { type: "publish", label: "Publish" },
]

const withoutCanvas = IMPRENTA_MODE_OPTIONS.filter(mode => mode.type !== CANVAS_NODE)

export function imprentaModeOptions(canvasEnabled: boolean) {
  return canvasEnabled ? IMPRENTA_MODE_OPTIONS : withoutCanvas
}
