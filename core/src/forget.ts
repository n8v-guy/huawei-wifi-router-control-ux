import { assertRemovable } from './remove.ts';
import { RouterError } from './errors.ts';

export function forgetAction(input: {
  inDeviceList: boolean;
  inWhitelist: boolean;
  active: boolean;
  thisMachine: boolean;
  deviceId: string | null;
}): 'delete-device' | 'drop-whitelist' {
  if (input.inDeviceList) {
    assertRemovable({
      active: input.active,
      thisMachine: input.thisMachine,
      deviceId: input.deviceId,
    });
    return 'delete-device';
  }
  if (input.inWhitelist) return 'drop-whitelist';
  throw new RouterError('That device is not in the router device list.');
}
