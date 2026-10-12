import type { Booking, DaySchedule, Service } from './types';

export function getAvailableSlots(options: {
  service: Pick<Service, 'duration'>;
  date: string;
  schedule: DaySchedule | undefined;
  bookings?: Booking[];
  blockedSlots?: string[];
  reservedMinutes?: number[];
  today: string;
  currentTime: string;
  excludeId?: string;
}): Array<{ start: string; end: string }>;
