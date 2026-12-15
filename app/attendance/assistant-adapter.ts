import 'server-only'
import { z } from 'zod'
import { delegatedSubject } from '@/lib/auth/delegated-user'
import { registrationCandidates } from './assistant-registration'
import { attendanceBodyLimit } from './assistant-tools'

/** Private server state from the consumer's verified session, never tool arguments. */
type Session = { userAccessToken: string; scannedSign?: string }

/** Explicitly called by a reviewed runtime registration, never installed on import. */
export async function callRegisteredAttendanceTool(surface: 'instance' | 'gear', session: Session, name: string, args: unknown) {
  const descriptor = registrationCandidates(surface).find(candidate => candidate.function.name === name)
  if (!descriptor) throw new Error('Attendance tool not enabled')
  const origin = new URL(process.env.NEXT_PUBLIC_APP_URL || '')
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Attendance origin unavailable')
  }
  if (!session.userAccessToken || !delegatedSubject(session.userAccessToken)) {
    throw new Error('Delegated attendance session required')
  }
  if (session.scannedSign !== undefined && !z.string().uuid().safeParse(session.scannedSign).success) throw new Error('Invalid scan context')
  const body = JSON.stringify(args)
  if (!body || Buffer.byteLength(body) > attendanceBodyLimit) throw new Error('Invalid attendance arguments')
  const response = await fetch(new URL(descriptor.transport.path, origin), {
    method: 'POST', redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(15_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.userAccessToken}`,
      ...(session.scannedSign ? { 'X-Attendance-Sign': session.scannedSign } : {}) }, body,
  })
  if (!response.ok) throw new Error('Attendance request unsuccessful. Check your personal clock.')
  return response.json() as Promise<unknown>
}
