function minuteOfDay(time) {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) throw new TypeError('Time must use HH:mm format.');
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new RangeError('Time is outside the day.');
  return hour * 60 + minute;
}

export function getSlotLockKeys(date, time, duration) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new TypeError('Date must use YYYY-MM-DD format.');
  if (!Number.isInteger(duration) || duration < 1 || duration > 480) {
    throw new RangeError('Duration must be between 1 and 480 minutes.');
  }
  const start = minuteOfDay(time);
  if (start + duration > 1440) throw new RangeError('A booking cannot cross midnight.');
  return Array.from({ length: duration }, (_, index) =>
    `${date}_${String(start + index).padStart(4, '0')}`,
  );
}

export function diffSlotLockKeys(oldKeys, newKeys) {
  const oldSet = new Set(oldKeys);
  const newSet = new Set(newKeys);
  return {
    remove: oldKeys.filter((key) => !newSet.has(key)),
    add: newKeys.filter((key) => !oldSet.has(key)),
    keep: oldKeys.filter((key) => newSet.has(key)),
  };
}
