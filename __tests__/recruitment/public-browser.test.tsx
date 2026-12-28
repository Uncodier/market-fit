/** @jest-environment node */
import { existsSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { chromium, webkit } from 'playwright'
import postcss from 'postcss'
import tailwindcss from 'tailwindcss'
import config from '@/tailwind.config'
import { EmployerListing } from '@/app/jobs/employer-listing'
import { JobsPreview } from '@/app/hr/recruitment/preview'
import { recruitmentDemo } from '@/app/hr/recruitment/demo'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'

jest.unmock('next/image')
jest.mock('@/app/context/PermissionContext',()=>({useOptionalPermissions:()=>null}))

const data=recruitmentDemo(getWorkforceDemo('demo-ecom-es-456')!,{section:'Jobs',search:'',page:1})
const employer={...data.portal!,jobs:data.jobs.map(j=>({...j,open:j.state==='Open'}))}
let css:string
beforeAll(async()=>{
  const content=['app/jobs/employer-listing.tsx','app/jobs/position-link.tsx','app/components/commerce/CommerceSearchInput.tsx','app/components/ui/button.tsx','app/components/ui/input.tsx',
    'app/components/ui/native-select.tsx','app/components/ui/textarea.tsx'].map(path=>({raw:readFileSync(path,'utf8'),extension:'tsx'}))
  css=(await postcss([tailwindcss({...config,content})]).process('@tailwind base; @tailwind components; @tailwind utilities;',{from:undefined})).css
})

for(const engine of [chromium,webkit]) {
  const check=existsSync(engine.executablePath())?it:it.skip
  check(`${engine.name()} keeps public and preview listings aligned on mobile`,async()=>{
    const browser=await engine.launch()
    try {
      const page=await browser.newPage({viewport:{width:320,height:640}})
      await page.route('**/*',route=>route.abort())
      for(const preview of [false,true]) {
        const html=renderToStaticMarkup(preview?<JobsPreview data={data}/>:<EmployerListing employer={employer}/>)
        await page.setContent(`<!doctype html><style>${css}</style><main style="padding:12px;overflow-wrap:anywhere">${html}</main>`)
        expect(await page.getByRole('heading',{level:3}).allTextContents()).toEqual(data.jobs.filter(j=>j.state==='Open').map(j=>j.title))
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320)
        if(preview) {
          expect(await page.locator('a').count()).toBe(0)
          await page.getByText('Preview application').first().click()
          expect(await page.getByRole('button',{name:'Preview only'}).first().isDisabled()).toBe(true)
        } else expect(await page.locator('a').first().getAttribute('href')).toBe(`/jobs/${employer.slug}/${employer.jobs[0].slug}`)
      }
    } finally { await browser.close() }
  },20000)
}