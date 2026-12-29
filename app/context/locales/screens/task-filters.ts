import type { SupportedLocale } from '../../locale-preferences'

const results: Record<SupportedLocale, string> = {
  en: 'Results', es: 'Resultados', de: 'Ergebnisse', fr: 'Résultats', ja: '結果',
}

export function taskFilterMessages(locale: SupportedLocale): Record<string, string> {
  return { 'controlCenter.sidebar.results': results[locale] }
}