import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRef } from 'react'
import { render, screen } from '@testing-library/react'
import { FloatingComposer } from '@/app/components/simple-messages-view/components/FloatingComposer'

const viewSource = readFileSync(
  join(process.cwd(), 'app/components/simple-messages-view/workspace-messages.tsx'),
  'utf8',
)

describe('new agent empty state', () => {
  it('does not render a greeting or subtitle above the composer', () => {
    expect(viewSource).not.toContain('EmptyStateWelcome')
    expect(viewSource).not.toContain('Start with a goal, question, or task.')
    expect(viewSource).toContain('<MessageInput')
    expect(viewSource).toContain('<EmptyStatePrompts')
  })

  it('centers standalone suggestions below the header but anchors the active composer to the bottom', () => {
    const ref = createRef<HTMLDivElement>()
    const surface = (centered: boolean, hasTopHeaderSpace: boolean) =>
      <FloatingComposer centered={centered} hasTopHeaderSpace={hasTopHeaderSpace} contentRef={ref}>Input</FloatingComposer>
    const view = render(surface(true, true))
    const dock = screen.getByText('Input').parentElement
    expect(dock).toHaveClass('justify-center', 'top-[calc(var(--topbar-height)+var(--workspace-header-height))]')
    view.rerender(surface(true, false)); expect(dock).toHaveClass('top-0', 'pb-12')
    view.rerender(surface(false, false)); expect(dock).toHaveClass('top-auto', 'justify-end', 'pb-[15px]')
  })
})
