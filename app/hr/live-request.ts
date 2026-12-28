import { cookies } from 'next/headers'

export async function peopleDemoSite() {
  return (await cookies()).get('market_fit_demo_site_id')?.value
}

// A demo cookie may outlive a site switch. Never send even a valid UUID to
// the live client from that session, including on direct action/download calls.
export async function hasPeopleDemoCookie() {
  return Boolean(await peopleDemoSite())
}