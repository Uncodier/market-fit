import { z } from 'zod'

export const paperSize = z.enum(['A4', 'Letter', 'Legal'])
export type PaperSize = z.infer<typeof paperSize>

// PDF points, also used to scale the paper preview without stretching it.
export const paper = {
  A4: { width:595.28, height:841.89, label:'A4 · 210 × 297 mm' },
  Letter: { width:612, height:792, label:'Letter · 8.5 × 11 in' },
  Legal: { width:612, height:1008, label:'Legal · 8.5 × 14 in' },
}