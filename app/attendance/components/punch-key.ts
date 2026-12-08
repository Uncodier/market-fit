export function punchKey(actorId: string, siteId: string, location: string, day: string) {
  return ['attendance-day-with-names', actorId, siteId, location, day]
}
