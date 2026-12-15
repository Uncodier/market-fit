import type { SupportedLocale } from "../../locale-preferences"

// Columns: English, Spanish, German, French, Japanese.
const locales = ["en", "es", "de", "fr", "ja"] as const
const rows: Record<string, readonly [string, string, string, string, string]> = {
  title: ["Calendars", "Calendarios", "Kalender", "Calendriers", "カレンダー"],
  description: ["Create shared booking pages that assign meetings to team members.", "Crea páginas de reservas compartidas que asignan reuniones a los miembros del equipo.", "Erstelle gemeinsame Buchungsseiten, die Termine an Teammitglieder vergeben.", "Créez des pages de réservation partagées qui attribuent les rendez-vous aux membres de l’équipe.", "予約をチームメンバーに割り当てる共有予約ページを作成できます。"],
  add: ["Add Calendar", "Añadir calendario", "Kalender hinzufügen", "Ajouter un calendrier", "カレンダーを追加"],
  new: ["New Calendar", "Nuevo calendario", "Neuer Kalender", "Nouveau calendrier", "新しいカレンダー"],
  name: ["Calendar Name", "Nombre del calendario", "Kalendername", "Nom du calendrier", "カレンダー名"],
  nameExample: ["Sales Demo", "Demostración de ventas", "Vertriebsdemo", "Démo commerciale", "製品デモ"],
  slug: ["URL Slug", "Identificador de la URL", "URL-Kürzel", "Identifiant dans l’URL", "URL スラッグ"],
  slugExample: ["sales-demo", "demo-de-ventas", "vertriebsdemo", "demo-commerciale", "seihin-demo"],
  duration: ["Meeting Duration (min)", "Duración de la reunión (min)", "Termindauer (Min.)", "Durée du rendez-vous (min)", "所要時間（分）"],
  buffer: ["Buffer (min)", "Margen entre reuniones (min)", "Pufferzeit (Min.)", "Marge entre les rendez-vous (min)", "予約間の余裕時間（分）"],
  location: ["Meeting Room / Location URL", "Sala de reuniones o URL", "Besprechungsraum / Standort-URL", "Salle de réunion ou URL du lieu", "会議室名または場所の URL"],
  locationExample: ["https://meet.google.com/xxx-xxxx-xxx or physical location", "https://meet.google.com/xxx-xxxx-xxx o ubicación física", "https://meet.google.com/xxx-xxxx-xxx oder Treffpunkt", "https://meet.google.com/xxx-xxxx-xxx ou lieu de rendez-vous", "https://meet.google.com/xxx-xxxx-xxx または会場名"],
  assign: ["Assign Team Members", "Asignar miembros del equipo", "Teammitglieder zuweisen", "Affecter des membres de l’équipe", "チームメンバーを割り当てる"],
  noMembers: ["No team members found. Add them in the Team tab.", "No se encontraron miembros del equipo. Añádelos en la pestaña Equipo.", "Keine Teammitglieder gefunden. Füge sie im Tab „Team“ hinzu.", "Aucun membre trouvé. Ajoutez des membres dans l’onglet Équipe.", "チームメンバーが見つかりません。「チーム」タブで追加してください。"],
  cancel: ["Cancel", "Cancelar", "Abbrechen", "Annuler", "キャンセル"],
  saving: ["Saving...", "Guardando…", "Wird gespeichert…", "Enregistrement…", "保存中…"],
  create: ["Create Calendar", "Crear calendario", "Kalender erstellen", "Créer le calendrier", "カレンダーを作成"],
  save: ["Save Calendar", "Guardar calendario", "Kalender speichern", "Enregistrer le calendrier", "カレンダーを保存"],
  empty: ["No calendars yet", "Aún no hay calendarios", "Noch keine Kalender", "Aucun calendrier pour le moment", "カレンダーはまだありません"],
  emptyDescription: ["Create your first booking page to start scheduling.", "Crea tu primera página de reservas para empezar a programar reuniones.", "Erstelle deine erste Buchungsseite, um Termine zu vereinbaren.", "Créez votre première page de réservation pour commencer à planifier des rendez-vous.", "最初の予約ページを作成して、予約の受付を始めましょう。"],
  member: ["{{count}} member", "{{count}} miembro", "{{count}} Mitglied", "{{count}} membre", "メンバー{{count}}人"],
  members: ["{{count}} members", "{{count}} miembros", "{{count}} Mitglieder", "{{count}} membres", "メンバー{{count}}人"],
  minutes: ["{{count}} min", "{{count}} min", "{{count}} Min.", "{{count}} min", "{{count}}分"],
  copyUrl: ["Copy calendar URL", "Copiar URL del calendario", "Kalender-URL kopieren", "Copier l’URL du calendrier", "カレンダーの URL をコピー"],
  remove: ["Remove Calendar", "Eliminar calendario", "Kalender entfernen", "Supprimer le calendrier", "カレンダーを削除"],
  deleteTitle: ["Delete Calendar", "Eliminar calendario", "Kalender löschen", "Supprimer le calendrier", "カレンダーの削除"],
  deleteDescription: ["Are you sure you want to delete this calendar? This action cannot be undone.", "¿Seguro que quieres eliminar este calendario? Esta acción no se puede deshacer.", "Möchtest du diesen Kalender wirklich löschen? Dies lässt sich nicht rückgängig machen.", "Voulez-vous vraiment supprimer ce calendrier ? Cette action est irréversible.", "このカレンダーを削除しますか？この操作は取り消せません。"],
  delete: ["Delete", "Eliminar", "Löschen", "Supprimer", "削除"],
  loadMembersError: ["Failed to load team members", "No se pudieron cargar los miembros del equipo", "Teammitglieder konnten nicht geladen werden", "Impossible de charger les membres de l’équipe", "チームメンバーを読み込めませんでした"],
  nameSlugRequired: ["Please provide a name and slug for the calendar", "Introduce un nombre y un identificador de URL para el calendario", "Gib einen Namen und ein URL-Kürzel für den Kalender ein", "Saisissez un nom et un identifiant d’URL pour le calendrier", "カレンダー名と URL スラッグを入力してください"],
  memberRequired: ["Please select at least one team member", "Selecciona al menos un miembro del equipo", "Wähle mindestens ein Teammitglied aus", "Sélectionnez au moins un membre de l’équipe", "チームメンバーを1人以上選択してください"],
  saved: ["Calendar saved successfully", "Calendario guardado", "Kalender gespeichert", "Calendrier enregistré", "カレンダーを保存しました"],
  saveError: ["Failed to save calendar", "No se pudo guardar el calendario", "Kalender konnte nicht gespeichert werden", "Impossible d’enregistrer le calendrier", "カレンダーを保存できませんでした"],
  deleted: ["Calendar deleted successfully", "Calendario eliminado", "Kalender gelöscht", "Calendrier supprimé", "カレンダーを削除しました"],
  deleteError: ["Failed to delete calendar", "No se pudo eliminar el calendario", "Kalender konnte nicht gelöscht werden", "Impossible de supprimer le calendrier", "カレンダーを削除できませんでした"],
  copied: ["URL copied to clipboard", "URL copiada al portapapeles", "URL in die Zwischenablage kopiert", "URL copiée dans le presse-papiers", "URL をクリップボードにコピーしました"],
  copyError: ["Failed to copy URL", "No se pudo copiar la URL", "URL konnte nicht kopiert werden", "Impossible de copier l’URL", "URL をコピーできませんでした"],
}

export function settingsCalendarMessages(locale: SupportedLocale): Record<string, string> {
  const index = locales.indexOf(locale)
  return Object.fromEntries(Object.entries(rows).map(([key, values]) => [`settings.calendars.${key}`, values[index]]))
}