import { robotHeaderWindow } from '@/app/robots/robot-header-window'

const instances = Array.from({ length: 426 }, (_, i) => ({ id: `robot-${i}`, status: 'active' }))

describe('robot header read budget', () => {
  it('does not treat the initial unmeasured width as 426 visible avatars', () => {
    const window = robotHeaderWindow(instances, 'robot-425', Infinity, false)
    expect(window.summaryIds).toEqual([])
    expect(window.visible.map(instance => instance.id)).toEqual(['robot-425'])
  })

  it('includes the selected offscreen tab and exactly the three rendered overflow avatars', () => {
    const result = robotHeaderWindow(instances, 'robot-425', 6, false)
    expect(result.visible.map(({ id }) => id)).toEqual(['robot-0', 'robot-1', 'robot-2', 'robot-3', 'robot-4', 'robot-425'])
    expect(result.overflowAvatars.map(({ id }) => id)).toEqual(['robot-5', 'robot-6', 'robot-7'])
    expect(result.summaryIds).toEqual([...result.visible, ...result.overflowAvatars].map(({ id }) => id))
    expect(result.hidden).toHaveLength(420)
  })

  it('preserves the New Agent tab slot and avoids duplicate IDs on small lists', () => {
    expect(robotHeaderWindow(instances, 'new', 4, true).visible).toHaveLength(3)
    expect(robotHeaderWindow(instances.slice(0, 1), 'robot-0', 4, false).summaryIds).toEqual(['robot-0'])
    expect(robotHeaderWindow([], 'new', 1, true).summaryIds).toEqual([])
  })
})