import { fireEvent, render, screen } from '@testing-library/react'
import NavigationPage from '@/app/navigation/page'
import { rawLocaleMessages } from '@/app/context/locale-catalog'
import { isScreenBlocked } from '@/lib/auth/screen-access'
import { navigateOrAssign } from '@/lib/navigation/stale-router'

let mockBlocks: string[] = []
jest.mock('@/lib/navigation/stale-router', () => ({ navigateOrAssign: jest.fn() }))
jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key: string) => rawLocaleMessages.es[key] ?? key }),
}))
jest.mock('@/app/context/ScreenAccessContext', () => ({
  useOptionalScreenAccess: () => ({ canAccessNavKey: (key: string) => !isScreenBlocked('collaborator', mockBlocks, key) }),
}))
jest.mock('@/app/components/navigation/use-sidebar-nav-keys', () => ({ useSidebarNavKeys: () => new Set() }))
jest.mock('@/app/components/navigation/ModuleImage', () => ({ ModuleImage: () => null }))

test('launches only Attendance and its separate settings screen, respecting their blocks', () => {
  const view = render(<NavigationPage />)
  expect(screen.queryByText('Turnos abiertos')).not.toBeInTheDocument()
  expect(screen.queryByText('Correcciones de asistencia')).not.toBeInTheDocument()
  for (const [name, route] of [
    ['Asistencia', '/attendance'],
    ['Configuración de asistencia', '/attendance/settings'],
  ]) {
    fireEvent.click(screen.getByText(name))
    expect(navigateOrAssign).toHaveBeenLastCalledWith(expect.anything(), route)
  }
  mockBlocks = ['attendanceSettings']
  view.rerender(<NavigationPage />)
  expect(screen.queryByText('Configuración de asistencia')).not.toBeInTheDocument()
  expect(screen.getByText('Asistencia')).toBeVisible()
  mockBlocks = ['attendance']
  view.rerender(<NavigationPage />)
  for (const name of ['Asistencia', 'Turnos abiertos', 'Correcciones de asistencia', 'Configuración de asistencia']) {
    expect(screen.queryByText(name)).not.toBeInTheDocument()
  }
})