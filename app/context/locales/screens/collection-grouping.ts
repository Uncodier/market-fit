import type { SupportedLocale } from '../../locale-preferences'

const locales = ['en', 'es', 'de', 'fr', 'ja'] as const
const rows = {
  label: ['Group by', 'Agrupar por', 'Gruppieren nach', 'Grouper par', 'グループ化'],
  missing: ['Not set', 'Sin definir', 'Nicht festgelegt', 'Non défini', '未設定'],
  none: ['No grouping', 'Sin agrupar', 'Keine Gruppierung', 'Aucun regroupement', 'グループ化なし'],
  yes: ['Yes', 'Sí', 'Ja', 'Oui', 'はい'],
  no: ['No', 'No', 'Nein', 'Non', 'いいえ'],
  showMore: ['Show more', 'Mostrar más', 'Mehr anzeigen', 'Afficher plus', 'さらに表示'],
  person: ['Person and company', 'Persona y empresa', 'Person und Unternehmen', 'Personne et entreprise', '人物と会社'],
  moveCard: ['Move card', 'Mover ficha', 'Karte verschieben', 'Déplacer la fiche', 'カードを移動'],
  moveFailed: ['The card could not be moved.', 'No se pudo mover la ficha.', 'Die Karte konnte nicht verschoben werden.', 'Impossible de déplacer la fiche.', 'カードを移動できませんでした。'],
} as const

export function collectionGroupingMessages(locale: SupportedLocale): Record<string, string> {
  return Object.fromEntries(Object.entries(rows).map(([key, values]) => [`collectionGrouping.${key}`, values[locales.indexOf(locale)]]))
}