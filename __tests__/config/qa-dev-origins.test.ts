/** @jest-environment node */

describe('private QA development origin', () => {
  it('allows the QA tunnel and LAN host without wildcard origins', () => {
    const config = require('../../next.config.js')
    expect(config.allowedDevOrigins).toContain('127.0.0.1')
    expect(config.allowedDevOrigins).toContain('192.168.50.14')
    expect(config.allowedDevOrigins).toContain('192.168.87.247')
    expect(config.allowedDevOrigins).not.toContain('*')
    expect(config.allowedDevOrigins.every((host: string) => !host.includes('://') && !host.includes(':'))).toBe(true)
  })
})