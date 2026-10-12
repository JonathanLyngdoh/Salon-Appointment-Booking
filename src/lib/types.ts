export type Status='pending_verification'|'confirmed'|'completed'|'cancelled'|'no_show';
export type Payment='online'|'salon';
export interface Service { id:string; name:string; price:number; duration:number; description:string; active:boolean }
export interface Booking { id:string; bookingId:string; customerName:string; phone:string; serviceId:string; serviceName:string; price:number; duration:number; date:string; time:string; notes?:string; paymentMethod:Payment; paymentStatus:'unpaid'|'pending'|'paid'|'rejected'; bookingStatus:Status; upiReference?:string; createdAt:string; updatedAt:string; customerUid?:string; lockKeys?:string[] }
export interface Period { start:string; end:string }
export interface DaySchedule { enabled:boolean; periods:Period[]; slotDurationMinutes:number }
export type BusinessHours = Record<'monday'|'tuesday'|'wednesday'|'thursday'|'friday'|'saturday'|'sunday',DaySchedule>;
export interface Settings { tagline:string; address:string; phone:string; openingTime:string; closingTime:string; slotInterval:number; maxBookingsPerPhone:number; upiId:string; socialLinks?:string }
