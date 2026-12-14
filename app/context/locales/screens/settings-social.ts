import type { SupportedLocale } from "../../locale-preferences"

const locales = ["en", "es", "de", "fr", "ja"] as const
const rows: Record<string, readonly [string, string, string, string, string]> = {
  newNetwork: ["New Network", "Nueva red", "Neues Netzwerk", "Nouveau réseau", "新しいネットワーク"],
  intro: ["Connect your social media profiles to your site", "Conecta tus perfiles de redes sociales a tu sitio", "Verbinde deine Social-Media-Profile mit deiner Website", "Connectez vos profils de réseaux sociaux à votre site", "SNSプロフィールをサイトに接続します"],
  add: ["Add Social Network", "Añadir red social", "Soziales Netzwerk hinzufügen", "Ajouter un réseau social", "SNSを追加"],
  empty: ["No social networks connected", "No hay redes sociales conectadas", "Keine sozialen Netzwerke verbunden", "Aucun réseau social connecté", "接続済みのSNSはありません"],
  emptyHint: ["Connect your social media accounts to display them on your website and track performance.", "Conecta tus cuentas de redes sociales para mostrarlas en tu sitio web y medir su rendimiento.", "Verbinde deine Social-Media-Konten, um sie auf deiner Website anzuzeigen und ihre Leistung zu verfolgen.", "Connectez vos comptes de réseaux sociaux pour les afficher sur votre site et suivre leurs performances.", "SNSアカウントを接続すると、サイトに表示して成果を確認できます。"],
  remove: ["Remove Network", "Quitar red", "Netzwerk entfernen", "Retirer le réseau", "ネットワークを削除"],
  deleteTitle: ["Delete Social Network", "Eliminar red social", "Soziales Netzwerk löschen", "Supprimer le réseau social", "SNSを削除"],
  deleteHint: ["This will remove the social network from your site. This action cannot be undone.", "Se eliminará la red social de tu sitio. Esta acción no se puede deshacer.", "Das soziale Netzwerk wird von deiner Website entfernt. Dies lässt sich nicht rückgängig machen.", "Le réseau social sera retiré de votre site. Cette action est irréversible.", "サイトからこのSNSを削除します。この操作は元に戻せません。"],
  delete: ["Delete", "Eliminar", "Löschen", "Supprimer", "削除"],
  save: ["Save", "Guardar", "Speichern", "Enregistrer", "保存"],
  saving: ["Saving...", "Guardando…", "Wird gespeichert…", "Enregistrement…", "保存中…"],
  platform: ["Platform", "Plataforma", "Plattform", "Plateforme", "プラットフォーム"],
  selectPlatform: ["Select Platform", "Seleccionar plataforma", "Plattform auswählen", "Sélectionner une plateforme", "プラットフォームを選択"],
  account: ["{{platform}} Account", "Cuenta de {{platform}}", "{{platform}}-Konto", "Compte {{platform}}", "{{platform}}アカウント"],
  connected: ["Connected", "Conectada", "Verbunden", "Connecté", "接続済み"],
  reconnect: ["Reconnect", "Volver a conectar", "Erneut verbinden", "Reconnecter", "再接続"],
  actionRequired: ["Action Required", "Acción necesaria", "Aktion erforderlich", "Action requise", "対応が必要です"],
  connectionLost: ["Connection lost - reconnect to continue", "Se ha perdido la conexión. Vuelve a conectarte para continuar.", "Verbindung unterbrochen. Stelle die Verbindung wieder her, um fortzufahren.", "Connexion perdue. Reconnectez-vous pour continuer.", "接続が切れました。続行するには再接続してください。"],
  authenticate: ["Authenticate to connect this account", "Autentícate para conectar esta cuenta", "Authentifiziere dich, um dieses Konto zu verbinden", "Authentifiez-vous pour connecter ce compte", "このアカウントを接続するには認証してください"],
  connect: ["Connect Account", "Conectar cuenta", "Konto verbinden", "Connecter le compte", "アカウントを接続"],
  upgrade: ["Upgrade to connect", "Mejora tu plan para conectar la cuenta", "Tarif wechseln, um das Konto zu verbinden", "Passez à une offre supérieure pour connecter le compte", "接続するにはプランをアップグレードしてください"],
  countryCode: ["Country Code", "Prefijo internacional", "Ländervorwahl", "Indicatif du pays", "国番号"],
  selectCountryCode: ["Select Country Code", "Seleccionar prefijo internacional", "Ländervorwahl auswählen", "Sélectionner un indicatif", "国番号を選択"],
  phone: ["Phone Number", "Número de teléfono", "Telefonnummer", "Numéro de téléphone", "電話番号"],
  username: ["Username", "Nombre de usuario", "Benutzername", "Nom d’utilisateur", "ユーザー名"],
  usernameExample: ["@username", "@usuario", "@benutzername", "@utilisateur", "@ユーザー名"],
  inviteLink: ["Invite Link", "Enlace de invitación", "Einladungslink", "Lien d’invitation", "招待リンク"],
  inviteCode: ["Invite Code", "Código de invitación", "Einladungscode", "Code d’invitation", "招待コード"],
  inviteExample: ["discord-invite-code", "código-de-invitación", "Discord-Einladungscode", "code-d’invitation", "Discord招待コード"],
  serverUrl: ["Server URL", "URL del servidor", "Server-URL", "URL du serveur", "サーバーURL"],
  authError: ["Failed to get authentication URL", "No se pudo obtener la URL de autenticación", "Die Authentifizierungs-URL konnte nicht abgerufen werden", "Impossible d’obtenir l’URL d’authentification", "認証URLを取得できませんでした"],
  connectError: ["Failed to connect account", "No se pudo conectar la cuenta", "Das Konto konnte nicht verbunden werden", "Impossible de connecter le compte", "アカウントを接続できませんでした"],
  disconnectError: ["Failed to disconnect social account", "No se pudo desconectar la cuenta de la red social", "Das Social-Media-Konto konnte nicht getrennt werden", "Impossible de déconnecter le compte du réseau social", "SNSアカウントの接続を解除できませんでした"],
  blueskySuccess: ["Bluesky connected successfully", "Bluesky se ha conectado correctamente", "Bluesky wurde erfolgreich verbunden", "Bluesky a bien été connecté", "Blueskyに接続しました"],
  blueskyTitle: ["Connect Bluesky Account", "Conectar cuenta de Bluesky", "Bluesky-Konto verbinden", "Connecter le compte Bluesky", "Blueskyアカウントを接続"],
  blueskyHint: ["Enter your handle and an app password from Bluesky settings. Do not use your regular password.", "Introduce tu identificador y una contraseña de aplicación de los ajustes de Bluesky. No uses tu contraseña habitual.", "Gib deinen Handle und ein App-Passwort aus den Bluesky-Einstellungen ein. Verwende nicht dein normales Passwort.", "Saisissez votre identifiant et un mot de passe d’application créé dans les paramètres de Bluesky. N’utilisez pas votre mot de passe habituel.", "ハンドルと、Blueskyの設定で作成したアプリパスワードを入力してください。通常のパスワードは使用しないでください。"],
  blueskySettings: ["Bluesky settings", "Ajustes de Bluesky", "Bluesky-Einstellungen", "Paramètres de Bluesky", "Blueskyの設定"],
  handle: ["Handle", "Identificador", "Handle", "Identifiant", "ハンドル"],
  handleExample: ["e.g. yourbrand.bsky.social", "p. ej., tumarca.bsky.social", "z. B. deinemarke.bsky.social", "p. ex. votremarque.bsky.social", "例：yourbrand.bsky.social"],
  appPassword: ["App Password", "Contraseña de aplicación", "App-Passwort", "Mot de passe d’application", "アプリパスワード"],
  credentialsRequired: ["Handle and app password are required", "Se requieren el identificador y la contraseña de aplicación", "Handle und App-Passwort sind erforderlich", "L’identifiant et le mot de passe d’application sont requis", "ハンドルとアプリパスワードが必要です"],
  blueskyError: ["Failed to connect Bluesky account", "No se pudo conectar la cuenta de Bluesky", "Das Bluesky-Konto konnte nicht verbunden werden", "Impossible de connecter le compte Bluesky", "Blueskyアカウントを接続できませんでした"],
  blueskyRetry: ["Failed to connect Bluesky account. Please try again.", "No se pudo conectar la cuenta de Bluesky. Inténtalo de nuevo.", "Das Bluesky-Konto konnte nicht verbunden werden. Bitte versuche es erneut.", "Impossible de connecter le compte Bluesky. Veuillez réessayer.", "Blueskyアカウントを接続できませんでした。もう一度お試しください。"],
  connecting: ["Connecting...", "Conectando…", "Verbindung wird hergestellt…", "Connexion en cours…", "接続中…"],
  reconnectAccount: ["Reconnect Account", "Volver a conectar la cuenta", "Konto erneut verbinden", "Reconnecter le compte", "アカウントを再接続"],
}

export function settingsSocialMessages(locale: SupportedLocale): Record<string, string> {
  const index = locales.indexOf(locale)
  return {
    ...Object.fromEntries(Object.entries(rows).map(([key, values]) => [`settings.social.${key}`, values[index]])),
    "settings.nav.socialNetworks": ["Social Networks", "Redes sociales", "Soziale Netzwerke", "Réseaux sociaux", "SNS"][index],
  }
}
