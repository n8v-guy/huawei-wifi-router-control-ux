import { RouterError } from './errors.ts';

export function deleteHostBody(id: string): { action: 'delete'; data: { ID: string } } {
  return { action: 'delete', data: { ID: id } };
}

export function assertRemovable(input: { active: boolean; thisMachine: boolean; deviceId: string | null }): void {
  if (input.thisMachine) {
    throw new RouterError('This machine cannot be forgotten from the device list.');
  }
  if (input.active) {
    throw new RouterError('Only offline devices can be forgotten.');
  }
  if (input.deviceId === null || input.deviceId.trim() === '') {
    throw new RouterError('The router did not give a device id for this device.');
  }
}
