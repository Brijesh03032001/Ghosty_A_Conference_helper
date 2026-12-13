import { byId, openGhosty, restartGhosty } from '../helpers';

describe('Launch', () => {
  it('opens signed in on the Capture tab', async () => {
    await openGhosty();
    await expect(byId('tab-Capture')).toExist();
    await expect(byId('open-scan')).toExist();
  });

  it('opens again after a force-quit', async () => {
    await restartGhosty();
    await expect(byId('open-scan')).toExist();
  });
});
