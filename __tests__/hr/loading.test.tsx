import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import HrLoading from '@/app/hr/loading'
import ChartLoading from '@/app/organization-chart/loading'
import DossierLoading from '@/app/hr/dossier/[employeeId]/loading'

it.each([['HR',HrLoading],['chart',ChartLoading],['private dossier',DossierLoading]] as const)('renders a noninteractive, data-free %s navigation fallback',(_,Loading)=>{
  const {container}=render(<Loading/>)
  expect(screen.getByRole('status')).toHaveAccessibleName(/Loading/)
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy','true')
  expect(container.querySelector('button,input,a,select,textarea')).toBeNull()
  expect(screen.getByRole('status').querySelector('[aria-hidden=true]')).not.toBeNull()
})
