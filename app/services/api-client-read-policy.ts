// Only interactive GETs without another retry owner. Shared polling paths (e.g.
// the owned phone-number inventory) must opt in at the interactive caller instead.
export function isReplaySafeApiRead(endpoint: string): boolean {
  const path = endpoint.split('?')[0]
  return path === '/api/finder/icp' ||
    /^\/api\/finder\/autocomplete\/(industries|organizations|organization_keywords|locations|person_skills|web_technologies)$/.test(path) ||
    path === '/api/integrations/zavu/phone-numbers/available' ||
    path === '/api/integrations/zavu/phone-numbers/requirements' ||
    /^\/api\/integrations\/zavu\/senders\/[a-z0-9_-]+$/i.test(path) ||
    /^\/api\/integrations\/agentmail\/domains\/[a-z0-9._-]+\/zone-file$/i.test(path)
}