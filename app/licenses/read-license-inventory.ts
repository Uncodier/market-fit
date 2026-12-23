import { fetchRead } from '@/lib/http/fetch-read'
import { accountInventory } from './license-model'

export async function readLicenseInventory(actorId: string, signal: AbortSignal) {
  const response = await fetchRead('/api/licenses', { cache: 'no-store', credentials: 'same-origin', signal })
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? 'Access could not be verified. Sign in to your verified purchaser account.' : 'Unable to load licenses. Try refreshing the list.')
  const result = accountInventory.parse(await response.json())
  if (result.actorId !== actorId) throw new Error('Your account changed. Reload this page to continue.')
  return result
}