import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import { AttendanceTopBarAction } from '@/app/components/navigation/AttendanceTopBarAction'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { useSite } from '@/app/context/SiteContext'

jest.mock('@/app/context/SiteContext',()=>({useSite:jest.fn()}))
jest.mock('@/app/context/ScreenAccessContext',()=>({useScreenAccess:jest.fn()}))

it('puts the localized, accessible review action in the header only for the authorized active workspace',()=>{
  jest.mocked(useSite).mockReturnValue({currentSite:{id:'site'},requestScope:{siteId:'site'}} as never)
  jest.mocked(useScreenAccess).mockReturnValue({isReady:true,isSiteAdmin:true,canAccessNavKey:()=>true} as never)
  const ui=<LocalizationProvider preferredLocale="es"><AttendanceTopBarAction/></LocalizationProvider>
  const view=render(ui)
  expect(screen.getByRole('link',{name:'Revisar y exportar horas'})).toHaveAttribute('href','/attendance/timesheets')
  jest.mocked(useSite).mockReturnValue({currentSite:{id:'site'},requestScope:{siteId:'other'}} as never)
  view.rerender(<LocalizationProvider preferredLocale="es"><AttendanceTopBarAction/></LocalizationProvider>); expect(screen.queryByRole('link')).toBeNull()
})