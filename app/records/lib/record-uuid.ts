export const recordUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Opaque historical identifiers are not necessarily case-insensitive. */
export function canonicalRecordId(id: string): string {
  return recordUuid.test(id) ? id.toLowerCase() : id
}