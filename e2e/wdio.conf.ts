/**
 * Appium end-to-end tests: WebdriverIO + Mocha driving Ghosty in Expo Go on
 * an iOS simulator. See e2e/README.md for setup.
 */

import { execFileSync } from 'node:child_process';

function bootedSimulator(): string | undefined {
  try {
    const output = execFileSync('xcrun', ['simctl', 'list', 'devices', 'booted', '-j'], { encoding: 'utf8' });
    const devices = Object.values(JSON.parse(output).devices as Record<string, Array<{ udid: string; state: string }>>);
    return devices.flat().find((device) => device.state === 'Booted')?.udid;
  } catch {
    return undefined;
  }
}

const udid = process.env.E2E_UDID || bootedSimulator();
if (!udid) {
  throw new Error('No booted iOS simulator. Boot one with Expo Go installed and Ghosty signed in (see e2e/README.md).');
}

export const config: WebdriverIO.Config = {
  runner: 'local',
  tsConfigPath: './tsconfig.json',
  specs: ['./specs/**/*.e2e.ts'],
  maxInstances: 1,
  capabilities: [
    {
      platformName: 'iOS',
      'appium:automationName': 'XCUITest',
      'appium:udid': udid,
      // Expo Go runs the dev bundle from Metro; noReset keeps the signed-in session.
      'appium:bundleId': 'host.exp.Exponent',
      'appium:noReset': true,
      'appium:newCommandTimeout': 300,
      'appium:wdaLaunchTimeout': 300_000,
      'appium:wdaConnectionTimeout': 300_000
    }
  ],
  logLevel: 'warn',
  waitforTimeout: 20_000,
  connectionRetryTimeout: 600_000,
  connectionRetryCount: 1,
  // Paths are relative to the project folder, where `npm run e2e` runs.
  services: [['appium', { args: { port: 4723 }, logPath: './e2e/logs' }]],
  framework: 'mocha',
  reporters: ['spec'],
  mochaOpts: { ui: 'bdd', timeout: 8 * 60_000 }
};
