import type { SupportedLocale } from '../../locale-preferences'

const locales = ['en', 'es', 'de', 'fr', 'ja'] as const
const rows = {
  sharedWithMe: ['Shared with me', 'Compartidos conmigo', 'Mit mir geteilt', 'Partagés avec moi', '自分と共有'],
  viewOnly: ['View only', 'Solo lectura', 'Nur lesen', 'Lecture seule', '閲覧のみ'],
  shareRecord: ['Share record', 'Compartir registro', 'Datensatz teilen', 'Partager la fiche', 'レコードを共有'],
  shareCategory: ['Share category', 'Compartir categoría', 'Kategorie teilen', 'Partager la catégorie', 'カテゴリーを共有'],
  categoryDescription: [
    'Members can see read-only text previews of this category and its subcategories, including their notes and records. This also covers subcategories and records added here later. Attachments are not shared.',
    'Los miembros pueden ver vistas previas de texto de solo lectura de esta categoría y sus subcategorías, incluidas sus notas y registros. También se incluyen las subcategorías y los registros que se añadan más adelante. Los archivos adjuntos no se comparten.',
    'Mitglieder können Textvorschauen dieser Kategorie und ihrer Unterkategorien mit den zugehörigen Notizen und Datensätzen lesen. Das gilt auch für später hinzugefügte Unterkategorien und Datensätze. Anhänge werden nicht geteilt.',
    'Les membres peuvent consulter des aperçus en lecture seule de cette catégorie et de ses sous-catégories, y compris leurs notes et leurs fiches. Le partage couvre aussi les sous-catégories et les fiches ajoutées par la suite. Les pièces jointes ne sont pas partagées.',
    'このカテゴリーとその配下のサブカテゴリー、および各カテゴリーのノートとレコードが、閲覧専用のテキストプレビューで共有されます。後から追加されるサブカテゴリーとレコードも対象です。添付ファイルは共有されません。',
  ],
  categoryInherited: ['Shared through a parent category', 'Compartido a través de una categoría superior', 'Über eine übergeordnete Kategorie freigegeben', 'Partagé via une catégorie parente', '上位カテゴリーを通じて共有済み'],
  removeDirect: ['Remove direct share', 'Retirar el acceso directo', 'Direkte Freigabe aufheben', 'Retirer le partage direct', '個別の共有を解除'],
  saveFirst: ['Save your changes or reload before granting access. Existing shares can still be removed.', 'Guarda los cambios o vuelve a cargar antes de compartir. Aún puedes retirar el acceso.', 'Vor einer Freigabe Änderungen speichern oder neu laden. Freigaben können weiterhin entfernt werden.', 'Enregistrez les modifications ou rechargez avant de partager. Vous pouvez toujours retirer un partage.', '共有を追加する前に、変更を保存するか再読み込みしてください。既存の共有は解除できます。'],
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
  empty: [
    'No recipients available. Check that team members are active and have access to Records.',
    'No hay destinatarios disponibles. Comprueba que los miembros del equipo estén activos y tengan acceso a Records.',
    'Keine Empfänger verfügbar. Prüfe, ob die Teammitglieder aktiv sind und Zugriff auf Records haben.',
    'Aucun destinataire disponible. Vérifiez que les membres de l’équipe sont actifs et ont accès à Records.',
    '共有できる相手がいません。チームメンバーがアクティブで、Records にアクセスできることを確認してください。',
  ],
  direct: ['Shared directly', 'Compartido directamente', 'Direkt freigegeben', 'Partage direct', '個別に共有済み'],
  inherited: ['Covered by workspace or assignment rules', 'Incluido por las reglas del espacio de trabajo o de asignación', 'Durch Arbeitsbereichs- oder Zuweisungsregeln abgedeckt', 'Couvert par les règles de l’espace de travail ou d’affectation', 'ワークスペースまたは割り当てのルールの対象'],
  notShared: ['Not shared', 'Sin compartir', 'Nicht freigegeben', 'Non partagé', '未共有'],
  grant: ['Grant view access', 'Permitir la consulta', 'Lesezugriff gewähren', 'Autoriser la consultation', '閲覧権限を付与'],
  remove: ['Remove share', 'Dejar de compartir', 'Freigabe aufheben', 'Retirer le partage', '個別の共有を解除'],
  documents: ['Documents', 'Documentos', 'Dokumente', 'Documents', 'ドキュメント'],
  categories: ['Categories', 'Categorías', 'Kategorien', 'Catégories', 'カテゴリー'],
  previewLoading: ['Checking shared previews…', 'Comprobando las vistas previas…', 'Freigaben werden geprüft…', 'Vérification des aperçus…', '共有プレビューを確認中…'],
  previewUnavailable: ['Shared previews unavailable.', 'Las vistas previas no están disponibles.', 'Freigaben nicht verfügbar.', 'Aperçus partagés indisponibles.', '共有プレビューは利用できません。'],
  checkAgain: ['Check again', 'Volver a comprobar', 'Erneut prüfen', 'Vérifier à nouveau', '再確認'],
  previewEmpty: ['No shared previews on this page.', 'No hay vistas previas compartidas en esta página.', 'Keine Freigaben auf dieser Seite.', 'Aucun aperçu partagé sur cette page.', 'このページに共有プレビューはありません。'],
  untitledDocument: ['Shared document', 'Documento compartido', 'Geteiltes Dokument', 'Document partagé', '共有ドキュメント'],
  untitledCategory: ['Shared category', 'Categoría compartida', 'Geteilte Kategorie', 'Catégorie partagée', '共有カテゴリー'],
  noPreviewText: ['No plain-text preview available.', 'No hay una vista previa de texto disponible.', 'Keine Textvorschau verfügbar.', 'Aucun aperçu texte disponible.', 'テキストプレビューはありません。'],
  firstPage: ['First page', 'Primera página', 'Erste Seite', 'Première page', '最初のページ'],
  nextPage: ['Next page', 'Página siguiente', 'Nächste Seite', 'Page suivante', '次のページ'],
  backToRecords: ['Back to Records', 'Volver a Records', 'Zurück zu Records', 'Retour à Records', 'Records に戻る'],
  previewsOnly: ['Read-only text previews. Files, links, fields and canvas are not included.', 'Vistas previas de texto de solo lectura. No incluyen archivos, enlaces, campos ni lienzos.', 'Schreibgeschützte Textvorschauen ohne Dateien, Links, Felder oder Canvas.', 'Aperçus texte en lecture seule, sans fichiers, liens, champs ni canevas.', '読み取り専用のテキストプレビューです。ファイル、リンク、フィールド、キャンバスは含まれません。'],
} as const

export function recordAccessMessages(locale: SupportedLocale): Record<string, string> {
  return Object.fromEntries(Object.entries(rows).map(([key, values]) => [`records.access.${key}`, values[locales.indexOf(locale)]]))
}