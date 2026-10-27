function minutes(value) {
  const [hours, mins] = value.split(':').map(Number);
  return hours * 60 + mins;
}

function timeAt(value) {
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

/** Generate non-overlapping salon-local starts on the configured slot grid. */
export function getAvailableSlots({ service, date, schedule, bookings = [], blockedSlots = [], reservedMinutes = [], today, currentTime, excludeId }) {
  if (!schedule?.enabled || !Number.isFinite(service?.duration) || service.duration <= 0 || !Number.isFinite(schedule.slotDurationMinutes) || schedule.slotDurationMinutes <= 0) return [];
  const startInterval = Math.ceil(service.duration / schedule.slotDurationMinutes) * schedule.slotDurationMinutes;

  const dayBookings = bookings.filter(
    (booking) => booking.date === date && booking.bookingStatus !== 'cancelled' && (excludeId == null || booking.id !== excludeId),
  );
  const locked = new Set(reservedMinutes);
  const isBlocked = (start, end) => blockedSlots.some((value) => {
    const [blockDate, blockStart, blockEnd] = value.split('|');
    if (blockDate !== date) return false;
    if (!blockStart) return true;
    const startMinute = minutes(blockStart);
    const endMinute = blockEnd ? minutes(blockEnd) : startMinute + schedule.slotDurationMinutes;
    return start < endMinute && end > startMinute;
  });

  return schedule.periods.flatMap((period) => {
    const slots = [];
    const periodStart = minutes(period.start);
    const periodEnd = minutes(period.end);
    for (let start = periodStart; start + service.duration <= periodEnd; start += startInterval) {
      const end = start + service.duration;
      const startTime = timeAt(start);
      if (date === today && startTime <= currentTime) continue;
      let isReserved = false;
      for (let minute = start; minute < end; minute += 1) {
        if (locked.has(minute)) { isReserved = true; break; }
      }

      const overlapsBooking = dayBookings.some((booking) => {
        const bookingStart = minutes(booking.time);
        const bookingEnd = bookingStart + booking.duration;
        return start < bookingEnd && end > bookingStart;
      });
      if (!isReserved && !overlapsBooking && !isBlocked(start, end)) {
        slots.push({ start: startTime, end: timeAt(end) });
      }
    }
    return slots;
  });
}
