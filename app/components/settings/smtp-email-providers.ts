export const EMAIL_PROVIDERS = [
  {
    name: "Gmail",
    incomingServer: "imap.gmail.com",
    incomingPort: "993",
    outgoingServer: "smtp.gmail.com",
    outgoingPort: "587",
    passwordHint: "Use an App Password instead of your regular password. Go to Google Account Settings > Security > 2-Step Verification > App passwords to generate one.",
    advancedHint: "Gmail requires 'Less secure app access' or App Passwords for IMAP/SMTP access.",
    helpUrl: "https://myaccount.google.com/apppasswords",
    helpText: "Generate App Password"
  },
  {
    name: "Outlook/Hotmail",
    incomingServer: "outlook.office365.com",
    incomingPort: "993",
    outgoingServer: "smtp.office365.com",
    outgoingPort: "587",
    passwordHint: "Use your Microsoft account password. If you have 2FA enabled, you may need to create an app password.",
    advancedHint: "Ensure IMAP is enabled in your Outlook settings.",
    helpUrl: "https://account.microsoft.com/security/",
    helpText: "Security Settings"
  },
  {
    name: "Yahoo",
    incomingServer: "imap.mail.yahoo.com",
    incomingPort: "993",
    outgoingServer: "smtp.mail.yahoo.com",
    outgoingPort: "587",
    passwordHint: "Generate an app password in Yahoo Account Security settings. Do not use your regular Yahoo password.",
    advancedHint: "Yahoo requires app-specific passwords for third-party email clients.",
    helpUrl: "https://login.yahoo.com/account/security",
    helpText: "Generate App Password"
  },
  {
    name: "Zoho",
    incomingServer: "imap.zoho.com",
    incomingPort: "993",
    outgoingServer: "smtp.zoho.com",
    outgoingPort: "587",
    passwordHint: "Use your Zoho password. For enhanced security, consider using application-specific passwords.",
    advancedHint: "Enable IMAP access in Zoho Mail settings first.",
    helpUrl: "https://accounts.zoho.com/home#security/",
    helpText: "Security Settings"
  },
  {
    name: "AOL",
    incomingServer: "imap.aol.com",
    incomingPort: "993",
    outgoingServer: "smtp.aol.com",
    outgoingPort: "587",
    passwordHint: "Generate an app password from AOL Account Security page. Regular passwords won't work.",
    advancedHint: "AOL requires app passwords for third-party access.",
    helpUrl: "https://login.aol.com/account/security",
    helpText: "Generate App Password"
  },
  {
    name: "iCloud",
    incomingServer: "imap.mail.me.com",
    incomingPort: "993",
    outgoingServer: "smtp.mail.me.com",
    outgoingPort: "587",
    passwordHint: "Create an app-specific password at appleid.apple.com. Your iCloud password won't work directly.",
    advancedHint: "Apple requires app-specific passwords when 2FA is enabled.",
    helpUrl: "https://appleid.apple.com/account/manage",
    helpText: "Generate App Password"
  },
  {
    name: "ProtonMail",
    incomingServer: "imap.protonmail.ch",
    incomingPort: "993",
    outgoingServer: "smtp.protonmail.ch",
    outgoingPort: "587",
    passwordHint: "ProtonMail requires the Bridge application for IMAP/SMTP access. Install ProtonMail Bridge first.",
    advancedHint: "Download ProtonMail Bridge from protonmail.com/bridge to enable IMAP/SMTP.",
    helpUrl: "https://protonmail.com/bridge",
    helpText: "Download Bridge"
  },
  {
    name: "Custom",
    incomingServer: "",
    incomingPort: "",
    outgoingServer: "",
    outgoingPort: "",
    passwordHint: "Use the password provided by your email service provider.",
    advancedHint: "Contact your email administrator for the correct server settings.",
    helpUrl: "",
    helpText: ""
  }
]
