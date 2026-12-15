import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import { Tabs, TabsList, TabsTrigger } from '@/app/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/app/components/ui/toggle-group'

function Controls({ className }: { className?: string }) {
  return <>
    <Tabs defaultValue="active">
      <TabsList aria-label="Status" className={className}>
        <TabsTrigger value="active">Active</TabsTrigger>
      </TabsList>
    </Tabs>
    <ToggleGroup type="single" defaultValue="chart" aria-label="View" className={className}>
      <ToggleGroupItem value="chart">Chart</ToggleGroupItem>
    </ToggleGroup>
  </>
}

it('uses one track token and a background-colored selection in both themes', () => {
  render(<Controls />)

  for (const element of [screen.getByRole('tablist'), screen.getByRole('group')]) {
    expect([...element.classList].filter(name => /(^|:)bg-/.test(name))).toEqual(['bg-secondary'])
  }
  expect(screen.getByRole('tab', { selected: true })).toHaveClass('data-[state=active]:bg-background')
  expect(screen.getByRole('radio', { checked: true })).toHaveClass('data-[state=on]:bg-background')
})

it('does not force a dark track background over an explicit surface', () => {
  render(<Controls className="bg-transparent md:bg-muted/30" />)

  for (const element of [screen.getByRole('tablist'), screen.getByRole('group')]) {
    expect([...element.classList].filter(name => /(^|:)bg-/.test(name)))
      .toEqual(['bg-transparent', 'md:bg-muted/30'])
  }
})