import { workspaceViewportHeight } from '@/app/hooks/workspace-viewport-height'

// A 4px document overflow must not grow on each wheel/ResizeObserver cycle.
test('page scroll changes the client rect, not the space allocated to the studio', () => {
  const before = window.scrollY
  try {
    window.scrollY = 0
    const initial = workspaceViewportHeight(64)
    for (const y of [4, 8, 32, 64, -4, 0]) {
      window.scrollY = y
      expect(workspaceViewportHeight(64-y)).toBe(initial)
    }
  } finally { window.scrollY = before }
})

test('keyboard and dock reduce usable height; pinch magnifies without refitting the editor', () => {
  const previous = Object.getOwnPropertyDescriptor(window, 'visualViewport')
  const viewport = { scale: 1, height: 420, offsetTop: 12 }
  Object.defineProperty(window,'visualViewport',{configurable:true,value:viewport})
  try {
    expect(workspaceViewportHeight(64)).toBe(368)
    expect(workspaceViewportHeight(64, { top: 400, height: 44 } as DOMRect)).toBe(336)
    viewport.scale = 2
    expect(workspaceViewportHeight(64)).toBe(window.innerHeight-64)
  } finally {
    if (previous) Object.defineProperty(window,'visualViewport',previous)
    else Reflect.deleteProperty(window,'visualViewport')
  }
})
