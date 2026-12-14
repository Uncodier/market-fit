import { useId } from 'react'
import { NativeSelect } from '@/app/components/ui/native-select'

export type PlaybackMode = 'timed' | 'speech'

export type PlaybackSettingsProps = {
  mode: PlaybackMode
  onModeChange: (mode: PlaybackMode) => void
  language: string
  onLanguageChange: (language: string) => void
  speechAvailable: boolean
  modeDisabled: boolean
}

const selectClass = 'border-white/20 bg-black text-white focus:ring-white/60'

export function PlaybackSettings({ mode, onModeChange, language, onLanguageChange, speechAvailable, modeDisabled }: PlaybackSettingsProps) {
  const id = useId()
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <label htmlFor={`${id}-mode`} className="block text-sm font-medium text-white">Playback mode</label>
        <NativeSelect id={`${id}-mode`} className={selectClass} value={mode} disabled={modeDisabled}
          aria-describedby={(!speechAvailable || mode === 'speech') ? `${id}-help` : undefined}
          onChange={e => onModeChange(e.currentTarget.value === 'speech' ? 'speech' : 'timed')}>
          <option value="timed">Timed</option>
          <option value="speech" disabled={!speechAvailable}>Speech Tracking</option>
        </NativeSelect>
      </div>
      {mode === 'speech' && <div className="space-y-2">
        <label htmlFor={`${id}-language`} className="block text-sm font-medium text-white">Speech language</label>
        <NativeSelect id={`${id}-language`} className={selectClass} value={language} onChange={e => onLanguageChange(e.currentTarget.value)}>
          <option value="">Browser language</option>
          <option value="en-US">English (US)</option>
          <option value="en-GB">English (UK)</option>
          <option value="es-MX">Spanish (Mexico)</option>
          <option value="es-CO">Spanish (Colombia)</option>
          <option value="es-ES">Spanish (Spain)</option>
          <option value="pt-BR">Portuguese (Brazil)</option>
          <option value="fr-FR">French (France)</option>
          <option value="de-DE">German (Germany)</option>
          <option value="it-IT">Italian (Italy)</option>
        </NativeSelect>
      </div>}
      {!speechAvailable ? <p id={`${id}-help`} className="text-xs text-white/70">Speech tracking is unavailable in this browser. You can still use Timed playback.</p>
        : mode === 'speech' && <p id={`${id}-help`} className="text-xs text-white/70">Start listening to follow your script. Your browser may send audio to its speech service. Listening does not start a recording.</p>}
    </div>
  )
}