export function getSlotLockKeys(date: string, time: string, duration: number): string[];
export function diffSlotLockKeys(oldKeys: string[], newKeys: string[]): {
  remove: string[];
  add: string[];
  keep: string[];
};
