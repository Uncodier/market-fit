export const OPEN_SCREEN_ASSISTANT = 'workspace:open-screen-assistant'

/** An authorized page host claims the request; local card panels never claim it. */
export function openScreenAssistant(trigger: HTMLElement) {
  return !window.dispatchEvent(new CustomEvent(OPEN_SCREEN_ASSISTANT, { cancelable: true, detail: trigger }))
}
