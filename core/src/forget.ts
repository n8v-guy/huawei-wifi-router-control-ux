import { assertRemovable } from './remove.ts';
import { RouterError } from './errors.ts';

export function forgetAction(input: {
  inHostList: boolean;
  inWhitelist: boolean;
  active: boolean;
  thisMachine: boolean;
  hostId: string;
}): 'delete-host' | 'drop-whitelist' {
  if (input.inHostList) {
    assertRemovable({
      active: input.active,
      thisMachine: input.thisMachine,
      hostId: input.hostId,
    });
    return 'delete-host';
  }
  if (input.inWhitelist) return 'drop-whitelist';
  throw new RouterError('That device is not in the router device list.');
}
