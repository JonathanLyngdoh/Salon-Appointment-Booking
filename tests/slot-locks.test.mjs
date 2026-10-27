import test from 'node:test';
import assert from 'node:assert/strict';
import { diffSlotLockKeys, getSlotLockKeys } from '../src/lib/slot-locks.mjs';

const keys = (time, duration = 60) => getSlotLockKeys('2026-10-12', time, duration);

test('booking creation reserves every occupied minute', () => {
  const locks = keys('09:00', 60);
  assert.equal(locks.length, 60);
  assert.equal(locks[0], '2026-10-12_0540');
  assert.equal(locks.at(-1), '2026-10-12_0599');
});

test('five-hour booking reserves 300 consecutive minutes', () => {
  const locks = keys('09:00', 300);
  assert.equal(locks.length, 300);
  assert.equal(locks[0], '2026-10-12_0540');
  assert.equal(locks.at(-1), '2026-10-12_0839');
  assert.equal(new Set(locks).size, 300);
});

test('overlapping appointments share lock keys while adjacent appointments do not', () => {
  const first = new Set(keys('09:00'));
  const overlapping = keys('09:30');
  const adjacent = keys('10:00');
  assert.equal(overlapping.some((key) => first.has(key)), true);
  assert.equal(adjacent.some((key) => first.has(key)), false);
});

test('rescheduling retains shared locks, releases old locks, and claims new locks', () => {
  const change = diffSlotLockKeys(keys('09:00'), keys('09:30'));
  assert.equal(change.keep.length, 30);
  assert.equal(change.remove.length, 30);
  assert.equal(change.add.length, 30);
  assert.equal(change.remove[0], '2026-10-12_0540');
  assert.equal(change.add.at(-1), '2026-10-12_0629');
});

test('cancellation has a complete set of occupied locks to release', () => {
  const occupied = keys('14:00', 45);
  const change = diffSlotLockKeys(occupied, []);
  assert.deepEqual(change.remove, occupied);
  assert.deepEqual(change.add, []);
  assert.deepEqual(change.keep, []);
});

test('invalid intervals cannot produce lock documents', () => {
  assert.throws(() => getSlotLockKeys('2026-10-12', '23:30', 60), /cross midnight/);
  assert.throws(() => getSlotLockKeys('2026-10-12', '9:00', 30), /HH:mm/);
  assert.throws(() => getSlotLockKeys('2026-10-12', '09:00', 0), /Duration/);
});
