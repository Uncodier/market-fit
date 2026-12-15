import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Locally generated H.264/AAC, 48×80 at 24 fps: one second red, one blue, with a silent audio track.
export const portraitClip = readFileSync(join(__dirname, 'fixtures', 'portrait-av.mp4'))