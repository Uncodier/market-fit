import { render, screen, within } from '@testing-library/react'
import { markdownComponents } from '@/app/components/simple-messages-view/utils/markdownComponents'

it('renders native table semantics in a keyboard-focusable scroll region', () => {
  const { table: Table, thead: Head, tbody: Body, tr: Row, th: Header, td: Cell } = markdownComponents
  render(
    <Table>
      <Head><Row><Header style={{ textAlign: 'center' }}>Prioridad</Header><Header>Escena</Header></Row></Head>
      <Body><Row><Cell style={{ textAlign: 'center' }}><strong>Alta</strong></Cell><Cell>Apertura</Cell></Row></Body>
    </Table>
  )

  const scrollRegion = screen.getByRole('region', { name: 'Message table' })
  expect(scrollRegion).toHaveAttribute('tabindex', '0')
  const table = within(scrollRegion).getByRole('table')
  const header = within(table).getByRole('columnheader', { name: 'Prioridad' })
  expect(header).toHaveAttribute('scope', 'col')
  expect(header).toHaveStyle({ textAlign: 'center' })
  expect(within(table).getByRole('cell', { name: 'Alta' })).toHaveStyle({ textAlign: 'center' })
})