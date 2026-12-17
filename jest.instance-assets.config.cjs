// Offline regression suite: no Next configuration, credentials or live endpoints.
module.exports = {
  ...require('./jest.robot-runner.config.cjs'),
  testMatch: [
    '<rootDir>/__tests__/robots/batch-asset-counts-postgres.test.ts',
    '<rootDir>/__tests__/robots/dashboard-summaries-postgres.test.ts',
    '<rootDir>/__tests__/robots/tab-previews-postgrest.test.ts',
    '<rootDir>/__tests__/robots/assistant-respawn-index.test.ts',
    '<rootDir>/__tests__/robots/instance-member-access-postgres.test.ts',
    '<rootDir>/__tests__/components/robots/dashboard-rows.test.tsx',
    '<rootDir>/__tests__/components/robots/instance-browser-modal.test.tsx',
    '<rootDir>/__tests__/app/robots/header-summary-requests.test.tsx',
    '<rootDir>/__tests__/app/robots/robot-header-window.test.ts',
    '<rootDir>/__tests__/app/robots/mobile-instance-list.test.tsx',
    '<rootDir>/__tests__/components/robots/instance-browser-pagination.test.tsx',
    '<rootDir>/__tests__/components/ui/mobile-primary-buttons.test.tsx',
    '<rootDir>/__tests__/components/robots/instance-browser-data.test.tsx',
    '<rootDir>/__tests__/components/robots/instance-browser-model.test.ts',
    '<rootDir>/__tests__/components/robots/instance-asset-summaries.test.tsx',
    '<rootDir>/__tests__/components/robots/instance-asset-demo.test.ts',
    '<rootDir>/__tests__/app/robots/instance-creation-lifecycle.test.tsx',
  ],
}