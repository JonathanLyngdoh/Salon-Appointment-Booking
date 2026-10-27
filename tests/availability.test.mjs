import test from 'node:test';
import assert from 'node:assert/strict';
import { getAvailableSlots } from '../src/lib/availability.mjs';

const schedule = {
  enabled: true,
  slotDurationMinutes: 60,
  periods: [{ start: '09:00', end: '11:00' }, { start: '14:00', end: '18:00' }],
};
const service = { duration: 60 };
const options = { service, date: '2026-10-12', schedule, today: '2026-10-10', currentTime: '12:00' };

test('generates full-duration starts through both operating periods', () => {
  assert.deepEqual(getAvailableSlots(options), [
    { start: '09:00', end: '10:00' },
    { start: '10:00', end: '11:00' },
    { start: '14:00', end: '15:00' },
    { start: '15:00', end: '16:00' },
    { start: '16:00', end: '17:00' },
    { start: '17:00', end: '18:00' },
  ]);
});

test('does not generate an appointment that runs past a period close', () => {
  assert.deepEqual(getAvailableSlots({ ...options, service: { duration: 90 } }).slice(0, 1), [
    { start: '09:00', end: '10:30' },
  ]);
  assert.equal(getAvailableSlots({ ...options, service: { duration: 90 } }).some((slot) => slot.start === '10:00'), false);
});

test('five-hour service fits only in a continuous five-hour period and overlaps correctly', () => {
  const fiveHourSchedule = { enabled: true, slotDurationMinutes: 60, periods: [{ start: '09:00', end: '14:00' }, { start: '15:00', end: '18:00' }] };
  const fiveHourOptions = { ...options, schedule: fiveHourSchedule, service: { duration: 300 } };
  assert.deepEqual(getAvailableSlots(fiveHourOptions), [{ start: '09:00', end: '14:00' }]);
  assert.deepEqual(getAvailableSlots({ ...fiveHourOptions, bookings: [{ id: 'other-day', date: '2026-10-13', time: '09:00', duration: 60, bookingStatus: 'confirmed' }] }), [{ start: '09:00', end: '14:00' }]);
  assert.deepEqual(getAvailableSlots({ ...fiveHourOptions, bookings: [{ id: 'same-day', date: options.date, time: '11:00', duration: 60, bookingStatus: 'confirmed' }] }), []);
  assert.deepEqual(getAvailableSlots({ ...fiveHourOptions, reservedMinutes: [13 * 60] }), []);
});

test('existing appointments block only overlapping service time', () => {
  const bookings = [{ id: 'booking-1', date: options.date, time: '09:00', duration: 60, bookingStatus: 'confirmed' }];
  assert.deepEqual(getAvailableSlots({ ...options, bookings }).map((slot) => slot.start), [
    '10:00', '14:00', '15:00', '16:00', '17:00',
  ]);
});

test('blocked intervals and holidays suppress matching slots', () => {
  assert.deepEqual(getAvailableSlots({ ...options, blockedSlots: [`${options.date}|15:00|16:00`] }).map((slot) => slot.start), [
    '09:00', '10:00', '14:00', '16:00', '17:00',
  ]);
  assert.deepEqual(getAvailableSlots({ ...options, schedule: { ...schedule, enabled: false } }), []);
});

test('today only shows future salon-local start times', () => {
  assert.deepEqual(getAvailableSlots({ ...options, date: options.today, currentTime: '10:00' }).map((slot) => slot.start), [
    '14:00', '15:00', '16:00', '17:00',
  ]);
});
