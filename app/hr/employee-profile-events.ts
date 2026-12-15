import type { Scope } from './people-contract'

export const EMPLOYEE_PROFILE_CREATED = 'workforce:employee-profile-created'

declare global {
  interface WindowEventMap {
    [EMPLOYEE_PROFILE_CREATED]: CustomEvent<Scope>
  }
}

export function notifyEmployeeProfileCreated(scope: Scope) {
  window.dispatchEvent(new CustomEvent(EMPLOYEE_PROFILE_CREATED, { detail: scope }))
}