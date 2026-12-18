import type { SupportedLocale } from '../../locale-preferences'

const locales = ['en', 'es', 'de', 'fr', 'ja'] as const
const rows = {
  saveFirst: ['Save your changes or reload before granting access. Existing shares can still be removed.', 'Guarda los cambios o vuelve a cargar antes de compartir. Aún puedes retirar el acceso.', 'Vor einer Freigabe Änderungen speichern oder neu laden. Freigaben können weiterhin entfernt werden.', 'Enregistrez les modifications ou rechargez avant de partager. Vous pouvez toujours retirer un partage.', '共有を追加する前に、変更を保存するか再読み込みしてください。既存の共有は解除できます。'],
  viewOnly: ['View only', 'Solo lectura', 'Nur lesen', 'Lecture seule', '閲覧のみ'],
  shareRecord: ['Share record', 'Compartir registro', 'Datensatz teilen', 'Partager la fiche', 'レコードを共有'],
  description: [
    'Share a plain-text preview of the title and description under Shared with me. It does not grant editing rights. Files, links, fields and canvas are not shared.',
    'Comparte una vista previa del título y la descripción en texto plano. No se conceden permisos de edición ni se comparten archivos, enlaces, campos o el lienzo.',
    'Titel und Beschreibung als Textvorschau freigeben. Keine Bearbeitungsrechte. Dateien, Links, Felder und Canvas werden nicht freigegeben.',
    'Partager un aperçu en texte brut du titre et de la description. Aucun droit de modification. Les fichiers, liens, champs et canevas sont exclus.',
    'タイトルと説明のプレーンテキストのプレビューを共有します。編集権限は付与されず、ファイル、リンク、フィールド、キャンバスは共有されません。',
  ],
  loading: ['Loading members…', 'Cargando miembros…', 'Mitglieder werden geladen…', 'Chargement des membres…', 'メンバーを読み込み中…'],
  loadFailed: ['Could not load the member list.', 'No se pudo cargar la lista de miembros.', 'Die Mitgliederliste konnte nicht geladen werden.', 'Impossible de charger la liste des membres.', 'メンバー一覧を読み込めませんでした。'],
  changeFailed: ['Could not confirm the change. Reload the member list before trying again.', 'No se pudo confirmar el cambio. Vuelve a cargar la lista de miembros antes de intentarlo de nuevo.', 'Die Änderung konnte nicht bestätigt werden. Laden Sie vor einem erneuten Versuch die Mitgliederliste neu.', 'La modification n’a pas pu être confirmée. Rechargez la liste des membres avant de réessayer.', '変更を確認できませんでした。メンバー一覧を再読み込みしてから、もう一度お試しください。'],
  reload: ['Reload members', 'Volver a cargar los miembros', 'Mitglieder neu laden', 'Recharger la liste', '一覧を再読み込み'],
  updating: ['Updating access…', 'Actualizando el acceso…', 'Zugriff wird aktualisiert…', 'Mise à jour de l’accès…', 'アクセス権を更新中…'],
  empty: ['No eligible members.', 'No hay miembros que cumplan los requisitos.', 'Keine berechtigten Mitglieder.', 'Aucun membre éligible.', '対象となるメンバーはいません。'],
  direct: ['Shared directly', 'Compartido directamente', 'Direkt freigegeben', 'Partage direct', '個別に共有済み'],
  inherited: ['Covered by workspace or assignment rules', 'Incluido por las reglas del espacio de trabajo o de asignación', 'Durch Arbeitsbereichs- oder Zuweisungsregeln abgedeckt', 'Couvert par les règles de l’espace de travail ou d’affectation', 'ワークスペースまたは割り当てのルールの対象'],
  notShared: ['Not shared', 'Sin compartir', 'Nicht freigegeben', 'Non partagé', '未共有'],
  grant: ['Grant view access', 'Permitir la consulta', 'Lesezugriff gewähren', 'Autoriser la consultation', '閲覧権限を付与'],
  remove: ['Remove share', 'Dejar de compartir', 'Freigabe aufheben', 'Retirer le partage', '個別の共有を解除'],
} as const

export function recordAccessMessages(locale: SupportedLocale): Record<string, string> {
  return Object.fromEntries(Object.entries(rows).map(([key, values]) => [`records.access.${key}`, values[locales.indexOf(locale)]]))
}