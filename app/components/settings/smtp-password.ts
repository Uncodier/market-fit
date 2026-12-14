export function isStoredSmtpPassword(value: unknown) {
  return value === "STORED_SECURELY" || value === "PASSWORD_PRESENT"
}
