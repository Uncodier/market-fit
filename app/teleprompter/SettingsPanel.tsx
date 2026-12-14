import type { Dispatch, SetStateAction } from "react"
import { Button } from "@/app/components/ui/button"
import { Card, CardContent } from "@/app/components/ui/card"
import { Slider } from "@/app/components/ui/slider"
import { PlaybackSettings, type PlaybackSettingsProps } from "./PlaybackSettings"

export interface TeleprompterSettings {
  fontSize: number
  scrollSpeed: number
  backgroundColor: string
  textColor: string
  lineHeight: number
  padding: number
}

export const defaultSettings: TeleprompterSettings = {
  fontSize: 32,
  scrollSpeed: 50,
  backgroundColor: '#000000',
  textColor: '#ffffff',
  lineHeight: 1.6,
  padding: 40
}

// Preset configurations
const presets = {
  presentation: { fontSize: 36, scrollSpeed: 40, lineHeight: 1.8, padding: 60 },
  practice: { fontSize: 28, scrollSpeed: 60, lineHeight: 1.5, padding: 40 },
  recording: { fontSize: 32, scrollSpeed: 45, lineHeight: 1.7, padding: 50 },
  interview: { fontSize: 30, scrollSpeed: 35, lineHeight: 1.6, padding: 45 }
}

export function SettingsPanel({ settings, setSettings, minutes, seconds, wordCount, playback, onClose }: {
  settings: TeleprompterSettings
  setSettings: Dispatch<SetStateAction<TeleprompterSettings>>
  minutes: number
  seconds: number
  wordCount: number
  playback: PlaybackSettingsProps
  onClose: () => void
}) {
  const applyPreset = (presetName: keyof typeof presets) => {
    const preset = presets[presetName]
    setSettings(prev => ({
      ...prev,
      ...preset
    }))
  }
  return (
    <div className="absolute top-20 right-4 w-80 max-w-[90vw] max-h-[75vh] overflow-y-auto pointer-events-auto">
      <Card className="bg-black/50 backdrop-blur-sm border-white/20">
        <CardContent className="p-6 space-y-6">
          <h3 className="text-lg font-semibold text-white">Teleprompter Settings</h3>
          <PlaybackSettings {...playback} />

          {/* Reading Time Info */}
          {playback.mode === 'timed' && <div className="bg-white/10 rounded-lg p-4 space-y-2">
            <h4 className="text-sm font-medium text-white">Reading Time</h4>
            <div className="text-white/80 text-sm space-y-1">
              <div>📝 {wordCount} words</div>
              <div>⏱️ ~{minutes}m {seconds}s</div>
              <div className="text-xs text-white/60">
                Based on {settings.scrollSpeed}% speed
              </div>
            </div>
          </div>}

          {/* Quick Presets */}
          <div className="space-y-3">
            <h4 className="text-sm font-medium text-white">Quick Presets</h4>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyPreset('presentation')}
                className="bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70 text-xs"
              >
                🎯 Presentation
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyPreset('recording')}
                className="bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70 text-xs"
              >
                🎬 Recording
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyPreset('practice')}
                className="bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70 text-xs"
              >
                🔄 Practice
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyPreset('interview')}
                className="bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70 text-xs"
              >
                🎤 Interview
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-white mb-2 block">
                Font Size: {settings.fontSize}px
              </label>
              <Slider
                value={[settings.fontSize]}
                onValueChange={([value]) => setSettings(prev => ({ ...prev, fontSize: value }))}
                min={12}
                max={72}
                step={2}
                className="w-full"
              />
              <div className="flex justify-between text-xs text-white/60 mt-1">
                <span>12px</span>
                <span>72px</span>
              </div>
            </div>

            {playback.mode === 'timed' && <div>
              <label className="text-sm font-medium text-white mb-2 block">
                Scroll Speed: {settings.scrollSpeed}%
              </label>
              <Slider
                value={[settings.scrollSpeed]}
                onValueChange={([value]) => setSettings(prev => ({ ...prev, scrollSpeed: value }))}
                min={5}
                max={300}
                step={5}
                className="w-full"
              />
              <div className="flex justify-between text-xs text-white/60 mt-1">
                <span>Very Slow</span>
                <span>Very Fast</span>
              </div>
            </div>}

            <div>
              <label className="text-sm font-medium text-white mb-2 block">
                Line Height: {settings.lineHeight}
              </label>
              <Slider
                value={[settings.lineHeight]}
                onValueChange={([value]) => setSettings(prev => ({ ...prev, lineHeight: value }))}
                min={1.0}
                max={3.0}
                step={0.1}
                className="w-full"
              />
              <div className="flex justify-between text-xs text-white/60 mt-1">
                <span>Tight</span>
                <span>Loose</span>
              </div>
            </div>

            <div>
              <label className="text-sm font-medium text-white mb-2 block">
                Padding: {settings.padding}px
              </label>
              <Slider
                value={[settings.padding]}
                onValueChange={([value]) => setSettings(prev => ({ ...prev, padding: value }))}
                min={10}
                max={150}
                step={10}
                className="w-full"
              />
              <div className="flex justify-between text-xs text-white/60 mt-1">
                <span>Narrow</span>
                <span>Wide</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-white mb-2 block">
                  Background
                </label>
                <input
                  type="color"
                  value={settings.backgroundColor}
                  onChange={(e) => setSettings(prev => ({ ...prev, backgroundColor: e.target.value }))}
                  className="w-full h-10 rounded border border-white/20"
                />
              </div>

              <div>
                <label className="text-sm font-medium text-white mb-2 block">
                  Text Color
                </label>
                <input
                  type="color"
                  value={settings.textColor}
                  onChange={(e) => setSettings(prev => ({ ...prev, textColor: e.target.value }))}
                  className="w-full h-10 rounded border border-white/20"
                />
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSettings(defaultSettings)}
              className="flex-1 bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70"
            >
              Reset
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={onClose}
              className="flex-1 bg-black/50 text-white ring-1 ring-white/25 hover:bg-black/70"
            >
              Close
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
