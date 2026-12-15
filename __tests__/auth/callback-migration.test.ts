/** @jest-environment node */
import { cookies } from 'next/headers'
import { GET } from '@/app/api/auth/callback/route'
import { createUserSupabase } from '@/lib/auth/site-member-request'
import { resolveAuthenticatedSignInRedirect, resolvePostAuthRedirect } from '@/lib/auth/post-auth-redirect'

jest.mock('next/headers', () => ({ cookies: jest.fn() }))
jest.mock('@/lib/auth/site-member-request', () => ({ createUserSupabase: jest.fn() }))
const saved = { ...process.env }
afterEach(() => { process.env = { ...saved }; jest.restoreAllMocks() })

it.each([
  'code=first&invitationType=team_invitation&siteName=R%26D&role=viewer&code=second',
  'invitationType=team_invitation&siteName=R%26D&code=first&role=viewer&code=second',
])('preserves invitation fields, not exchange codes, in the retry destination', async query => {
  jest.mocked(cookies).mockResolvedValue({ getAll: () => [] } as unknown as Awaited<ReturnType<typeof cookies>>)
  const exchange = jest.fn().mockResolvedValue({ error: { message: 'PKCE code verifier not found in storage.' } })
  jest.mocked(createUserSupabase).mockResolvedValue({ auth: { exchangeCodeForSession: exchange } } as unknown as Awaited<ReturnType<typeof createUserSupabase>>)
  jest.spyOn(console,'log').mockImplementation(()=>{});jest.spyOn(console,'error').mockImplementation(()=>{})
  const origin = 'https://app.makinari.com'
  const siteId = '11111111-1111-4111-8111-111111111111'
  const result = await GET(new Request(`${origin}/api/auth/callback?${query}&siteId=${siteId}`))
  const signIn = new URL(result.headers.get('location')!)
  expect(signIn.pathname).toBe('/auth')
  const returnTo = signIn.searchParams.get('returnTo')
  for (const resolve of [resolvePostAuthRedirect, resolveAuthenticatedSignInRedirect]) {
    const destination = new URL(resolve(returnTo, 'app.makinari.com'), origin)
    expect(destination.origin + destination.pathname).toBe(`${origin}/auth/team-invitation`)
    expect(Object.fromEntries(destination.searchParams)).toEqual({
      invitationType: 'team_invitation', siteId, siteName: 'R&D', role: 'viewer',
    })
  }
})

it.each(['app.makinari.com','app.uncodie.com'])('recovers invitation PKCE cookies on %s without relying on a hosted URL', async host => {
  process.env = { ...saved, NODE_ENV:'production', NEXT_PUBLIC_SUPABASE_URL:'https://db.makinari.com',
    NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN:'https://former-project.supabase.co' }
  const names = ['sb-db-auth-token.3','sb-former-project-auth-token-code-verifier','sb-foreign-auth-token','other']
  jest.mocked(cookies).mockResolvedValue({ getAll: () => names.map(name=>({name,value:'present'})) } as Awaited<ReturnType<typeof cookies>>)
  const exchange = jest.fn().mockResolvedValue({ error: { message: 'code verifier missing' } })
  jest.mocked(createUserSupabase).mockResolvedValue({ auth: { exchangeCodeForSession:exchange } } as unknown as Awaited<ReturnType<typeof createUserSupabase>>)
  jest.spyOn(console,'log').mockImplementation(()=>{});jest.spyOn(console,'error').mockImplementation(()=>{})
  const response = await GET(new Request(`https://${host}/api/auth/callback?code=test-code&invitationType=team_invitation`))
  expect(exchange).toHaveBeenCalledWith('test-code')
  expect(new URL(response.headers.get('location')!).pathname).toBe('/auth')
  const expired = response.headers.getSetCookie()
  for (const name of names.slice(0,2)) {
    const fields = expired.filter(value=>value.startsWith(`${name}=`))
    expect(fields.some(value=>!value.toLowerCase().includes('domain='))).toBe(true)
    expect(fields.some(value=>value.includes('Domain=uncodie.com'))).toBe(host.endsWith('.uncodie.com'))
  }
  for (const name of names.slice(2)) expect(expired.some(value=>value.startsWith(`${name}=`))).toBe(false)
})