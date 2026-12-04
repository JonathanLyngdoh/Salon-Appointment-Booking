import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { diffSlotLockKeys, getSlotLockKeys } from '../../src/lib/slot-locks.mjs';

// `demo-` plus the explicit emulator config ensures these tests cannot target
// the linked production Firebase project.
const projectId = 'demo-gcb-rules';
const date = '2030-01-07';
const service = { id: 'haircut', name: 'Hair Cut', price: 150, duration: 30, description: 'Test service', active: true };
let testEnv;

function bookingData(uid, id, overrides = {}) {
  const time = overrides.time || '09:00';
  const bookingDate = overrides.date || date;
  const duration = overrides.duration ?? service.duration;
  const paymentMethod = overrides.paymentMethod || 'salon';
  return {
    id,
    bookingId: `TEST-${id}`,
    customerName: 'Test Customer',
    phone: '9876543210',
    serviceId: overrides.serviceId || service.id,
    serviceName: overrides.serviceName || service.name,
    price: overrides.price ?? service.price,
    duration,
    date: bookingDate,
    time,
    notes: 'Emulator test',
    paymentMethod,
    paymentStatus: paymentMethod === 'online' ? 'pending' : 'unpaid',
    bookingStatus: paymentMethod === 'online' ? 'pending_verification' : 'confirmed',
    createdAt: '2030-01-01T00:00:00.000Z',
    updatedAt: '2030-01-01T00:00:00.000Z',
    customerUid: uid,
    lockKeys: getSlotLockKeys(bookingDate, time, duration),
  };
}

async function seedBase() {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, 'settings', 'salon'), { address: 'Test address', phone: '9876543210' }),
      setDoc(doc(db, 'businessHours', 'week'), { monday: { enabled: true, periods: [{ start: '09:00', end: '18:00' }], slotDurationMinutes: 60 } }),
      setDoc(doc(db, 'services', service.id), service),
      setDoc(doc(db, 'services', 'inactive'), { ...service, id: 'inactive', active: false }),
      setDoc(doc(db, 'blockedDates', '2030-01-08'), {}),
      setDoc(doc(db, 'admins', 'active-owner'), { active: true }),
      setDoc(doc(db, 'admins', 'inactive-owner'), { active: false }),
      setDoc(doc(db, 'admins', 'another-owner'), { active: true }),
    ]);
  });
}

async function createBookingLikeApp(db, uid, id, overrides = {}) {
  const booking = bookingData(uid, id, overrides);
  const bookingRef = doc(db, 'bookings', id);
  const keys = booking.lockKeys;
  const lockRefs = keys.map(key => doc(db, 'slotLocks', key));
  await runTransaction(db, async transaction => {
    const serviceSnapshot = await transaction.get(doc(db, 'services', booking.serviceId));
    if (!serviceSnapshot.exists() || serviceSnapshot.data().active !== true) throw new Error('Service unavailable.');
    const locks = await Promise.all(lockRefs.map(ref => transaction.get(ref)));
    if (locks.some(lock => lock.exists())) throw new Error('That time was just booked.');
    transaction.set(bookingRef, booking);
    lockRefs.forEach((ref, index) => transaction.set(ref, {
      date: booking.date,
      minute: Number(keys[index].slice(-4)),
      customerUid: uid,
      bookingDocId: id,
    }));
  });
  return { booking, keys };
}

// Writes the booking and only its first lock, bypassing the app's client-side
// service checks so the Firestore rules themselves are exercised.
async function writeBookingWithFirstLock(db, uid, id, overrides = {}) {
  const booking = bookingData(uid, id, overrides);
  const firstKey = booking.lockKeys[0];
  await runTransaction(db, async transaction => {
    transaction.set(doc(db, 'bookings', id), booking);
    transaction.set(doc(db, 'slotLocks', firstKey), {
      date: booking.date,
      minute: Number(firstKey.slice(-4)),
      customerUid: uid,
      bookingDocId: id,
    });
  });
}

async function rescheduleLikeApp(db, uid, id, newDate, newTime, { skipServiceCheck = false } = {}) {
  const bookingRef = doc(db, 'bookings', id);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(bookingRef);
    if (!snapshot.exists() || snapshot.data().customerUid !== uid) throw new Error('Booking not found.');
    const existing = snapshot.data();
    const serviceSnapshot = await transaction.get(doc(db, 'services', existing.serviceId));
    if (!skipServiceCheck && (!serviceSnapshot.exists() || serviceSnapshot.data().active !== true)) throw new Error('Service unavailable.');
    const oldKeys = existing.lockKeys || [];
    const newKeys = getSlotLockKeys(newDate, newTime, existing.duration);
    const change = diffSlotLockKeys(oldKeys, newKeys);
    const allKeys = [...new Set([...oldKeys, ...newKeys])];
    const refs = allKeys.map(key => doc(db, 'slotLocks', key));
    const locks = await Promise.all(refs.map(ref => transaction.get(ref)));
    const newKeySet = new Set(newKeys);
    locks.forEach((lock, index) => {
      if (newKeySet.has(allKeys[index]) && lock.exists()
        && (lock.data().bookingDocId !== id || lock.data().customerUid !== uid)) {
        throw new Error('That time was just booked.');
      }
    });
    refs.forEach((ref, index) => {
      const key = allKeys[index];
      if (newKeySet.has(key) && !locks[index].exists()) transaction.set(ref, {
        date: newDate,
        minute: Number(key.slice(-4)),
        customerUid: uid,
        bookingDocId: id,
      });
      else if (change.remove.includes(key) && locks[index].exists()
        && locks[index].data().bookingDocId === id && locks[index].data().customerUid === uid) transaction.delete(ref);
    });
    transaction.update(bookingRef, {
      date: newDate,
      time: newTime,
      updatedAt: '2030-01-02T00:00:00.000Z',
      lockKeys: newKeys,
    });
  });
}

async function cancelLikeApp(db, uid, id) {
  const bookingRef = doc(db, 'bookings', id);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(bookingRef);
    if (!snapshot.exists() || snapshot.data().customerUid !== uid) throw new Error('Booking not found.');
    const booking = snapshot.data();
    const refs = (booking.lockKeys || []).map(key => doc(db, 'slotLocks', key));
    const locks = await Promise.all(refs.map(ref => transaction.get(ref)));
    transaction.update(bookingRef, { bookingStatus: 'cancelled', updatedAt: '2030-01-03T00:00:00.000Z' });
    locks.forEach((lock, index) => {
      if (lock.exists() && lock.data().customerUid === uid && lock.data().bookingDocId === id) transaction.delete(refs[index]);
    });
  });
}

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  });
});
beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedBase();
});
after(async () => {
  await testEnv?.cleanup();
});

test('unauthenticated reads and writes are denied', async () => {
  const db = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'settings', 'salon')));
  await assertFails(getDoc(doc(db, 'services', service.id)));
  await assertFails(setDoc(doc(db, 'settings', 'public-write'), { enabled: true }));
});

test('anonymous customer can read salon configuration and active services', async () => {
  const db = testEnv.authenticatedContext('anonymous-customer', {
    firebase: { sign_in_provider: 'anonymous', identities: {} },
  }).firestore();
  await assertSucceeds(getDoc(doc(db, 'settings', 'salon')));
  await assertSucceeds(getDoc(doc(db, 'businessHours', 'week')));
  const services = await assertSucceeds(getDocs(collection(db, 'services')));
  assert.equal(services.docs.some(item => item.id === service.id && item.data().active), true);
});

test('customers can read only their own bookings and cannot list the collection', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'bookings', 'own-booking'), bookingData('customer-a', 'own-booking'));
    await setDoc(doc(db, 'bookings', 'other-booking'), bookingData('customer-b', 'other-booking'));
  });
  const db = testEnv.authenticatedContext('customer-a').firestore();
  await assertSucceeds(getDoc(doc(db, 'bookings', 'own-booking')));
  await assertSucceeds(getDocs(query(collection(db, 'bookings'), where('customerUid', '==', 'customer-a'))));
  await assertFails(getDoc(doc(db, 'bookings', 'other-booking')));
  await assertFails(getDocs(collection(db, 'bookings')));
});

test('valid booking transaction atomically claims every occupied minute lock', async () => {
  const db = testEnv.authenticatedContext('customer-a').firestore();
  const { keys } = await assertSucceeds(createBookingLikeApp(db, 'customer-a', 'booking-a'));
  assert.equal(keys.length, service.duration);
  for (const key of keys) {
    const lock = await assertSucceeds(getDoc(doc(db, 'slotLocks', key)));
    assert.equal(lock.data().bookingDocId, 'booking-a');
  }

  // A second client's app-style transaction observes the occupied locks and
  // refuses before writing. Direct lock replacement is separately denied.
  const secondKeys = getSlotLockKeys(date, '09:00', service.duration);
  await assert.rejects(createBookingLikeApp(db, 'customer-b', 'booking-b'), /just booked/);
  await assertFails(setDoc(doc(db, 'slotLocks', secondKeys[0]), {
    date, minute: 540, customerUid: 'customer-b', bookingDocId: 'booking-b',
  }));
});

test('concurrent overlapping customer transactions allow only one booking', async () => {
  const customerA = testEnv.authenticatedContext('customer-a').firestore();
  const customerB = testEnv.authenticatedContext('customer-b').firestore();
  const attempts = await Promise.allSettled([
    createBookingLikeApp(customerA, 'customer-a', 'concurrent-a'),
    createBookingLikeApp(customerB, 'customer-b', 'concurrent-b'),
  ]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter(result => result.status === 'rejected').length, 1);
});

test('reschedule transaction changes only the owner booking and its locks', async () => {
  const db = testEnv.authenticatedContext('customer-a').firestore();
  await createBookingLikeApp(db, 'customer-a', 'booking-a');
  await assertSucceeds(rescheduleLikeApp(db, 'customer-a', 'booking-a', date, '09:15'));
  const updated = (await getDoc(doc(db, 'bookings', 'booking-a'))).data();
  assert.equal(updated.time, '09:15');
  assert.equal(updated.price, service.price);
  assert.equal(updated.duration, service.duration);
  assert.equal(updated.serviceId, service.id);
  assert.equal(updated.lockKeys.length, service.duration);
});

test('customer cannot reschedule onto a blocked date or an inactive service', async () => {
  const db = testEnv.authenticatedContext('customer-a').firestore();
  await createBookingLikeApp(db, 'customer-a', 'booking-a');
  await assertFails(rescheduleLikeApp(db, 'customer-a', 'booking-a', '2030-01-08', '09:00'));

  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'services', service.id), { ...service, active: false });
  });
  await assertFails(rescheduleLikeApp(db, 'customer-a', 'booking-a', date, '09:15', { skipServiceCheck: true }));
});

test('customer cannot change payment verification, service, duration, or price', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await createBookingLikeApp(context.firestore(), 'customer-a', 'booking-a', { paymentMethod: 'online' });
  });
  const db = testEnv.authenticatedContext('customer-a').firestore();
  const booking = doc(db, 'bookings', 'booking-a');
  for (const change of [
    { paymentStatus: 'paid' },
    { serviceId: 'other-service' },
    { duration: 60 },
    { price: 999 },
  ]) await assertFails(updateDoc(booking, change));
});

test('customer can cancel own booking but cannot cancel another customer booking', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    await createBookingLikeApp(context.firestore(), 'customer-a', 'booking-a');
    await createBookingLikeApp(context.firestore(), 'customer-b', 'booking-b', { time: '11:00' });
  });
  const db = testEnv.authenticatedContext('customer-a').firestore();
  await assertFails(cancelLikeApp(db, 'customer-a', 'booking-b'));
  await assertSucceeds(cancelLikeApp(db, 'customer-a', 'booking-a'));
  assert.equal((await getDoc(doc(db, 'bookings', 'booking-a'))).data().bookingStatus, 'cancelled');
  const remainingLocks = await getDocs(query(collection(db, 'slotLocks'), where('bookingDocId', '==', 'booking-a')));
  assert.equal(remainingLocks.size, 0);
});

test('only the exact active admin UID can perform admin operations and verify payment', async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await createBookingLikeApp(db, 'customer-a', 'booking-a', { paymentMethod: 'online' });
  });
  const active = testEnv.authenticatedContext('active-owner').firestore();
  await assertSucceeds(getDocs(collection(active, 'bookings')));
  await assertSucceeds(setDoc(doc(active, 'settings', 'salon'), { address: 'Updated by owner' }, { merge: true }));
  await assertSucceeds(updateDoc(doc(active, 'bookings', 'booking-a'), { paymentStatus: 'paid', bookingStatus: 'confirmed' }));

  const inactive = testEnv.authenticatedContext('inactive-owner').firestore();
  await assertFails(setDoc(doc(inactive, 'businessHours', 'week'), { closed: true }));
  await assertFails(updateDoc(doc(inactive, 'bookings', 'booking-a'), { paymentStatus: 'paid' }));

  // An active admin record under a different UID does not grant access.
  const mismatch = testEnv.authenticatedContext('not-another-owner').firestore();
  await assertFails(setDoc(doc(mismatch, 'settings', 'salon'), { address: 'No access' }, { merge: true }));
  await assertFails(setDoc(doc(active, 'admins', 'customer-a'), { active: true }));
});

test('missing or inactive services, blocked dates, and invalid booking updates are denied', async () => {
  const db = testEnv.authenticatedContext('customer-a').firestore();
  await assertFails(writeBookingWithFirstLock(db, 'customer-a', 'missing-service', { serviceId: 'missing' }));
  await assertFails(writeBookingWithFirstLock(db, 'customer-a', 'inactive-service', { serviceId: 'inactive', serviceName: service.name }));
  await assertFails(writeBookingWithFirstLock(db, 'customer-a', 'blocked-booking', { date: '2030-01-08' }));
  await assertFails(setDoc(doc(db, 'services', 'new-service'), { ...service, id: 'new-service' }));
});

test('known limitation: rules allow a booking with only its first minute lock written', async () => {
  const db = testEnv.authenticatedContext('modified-client').firestore();
  const booking = bookingData('modified-client', 'incomplete-lock-booking');
  const firstKey = booking.lockKeys[0];
  await assertSucceeds(runTransaction(db, async transaction => {
    transaction.set(doc(db, 'bookings', booking.id), booking);
    transaction.set(doc(db, 'slotLocks', firstKey), {
      date: booking.date,
      minute: 540,
      customerUid: 'modified-client',
      bookingDocId: booking.id,
    });
  }));
  assert.equal((await getDoc(doc(db, 'slotLocks', firstKey))).exists(), true);
  assert.equal((await getDoc(doc(db, 'slotLocks', booking.lockKeys[1]))).exists(), false);
});
