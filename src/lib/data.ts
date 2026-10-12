import type {Booking, BusinessHours, Service, Settings} from './types';
export const defaults:Settings={tagline:'Precision. Style. Confidence.',address:'24 Market Road, Your City',phone:'+91 98765 43210',openingTime:'09:00',closingTime:'18:00',slotInterval:60,maxBookingsPerPhone:3,upiId:''};
export const defaultBusinessHours:BusinessHours={
  monday:{enabled:true,periods:[{start:'09:00',end:'14:00'},{start:'15:00',end:'18:00'}],slotDurationMinutes:60},
  tuesday:{enabled:true,periods:[{start:'09:00',end:'14:00'},{start:'15:00',end:'18:00'}],slotDurationMinutes:60},
  wednesday:{enabled:true,periods:[{start:'09:00',end:'14:00'},{start:'15:00',end:'18:00'}],slotDurationMinutes:60},
  thursday:{enabled:true,periods:[{start:'09:00',end:'14:00'},{start:'15:00',end:'18:00'}],slotDurationMinutes:60},
  friday:{enabled:true,periods:[{start:'09:00',end:'14:00'}],slotDurationMinutes:60},
  saturday:{enabled:false,periods:[],slotDurationMinutes:60},
  sunday:{enabled:true,periods:[{start:'09:00',end:'14:00'},{start:'15:00',end:'18:00'}],slotDurationMinutes:60}
};
export const seedServices:Service[]=[{id:'haircut',name:'Hair Cut',price:150,duration:30,description:'A sharp cut, wash and finishing style.',active:true},{id:'hair-beard',name:'Hair + Beard',price:250,duration:45,description:'Precision cut and a clean beard shape-up.',active:true},{id:'facial',name:'Facial',price:400,duration:60,description:'Deep cleanse and revitalising facial treatment.',active:true}];
const get=<T,>(key:string,fallback:T):T=>{try{return JSON.parse(localStorage.getItem(key)||'')}catch{return fallback}};
const put=(key:string,v:unknown)=>localStorage.setItem(key,JSON.stringify(v));
export const store={settings:()=>get('gc-settings',defaults),saveSettings:(v:Settings)=>put('gc-settings',v),businessHours:()=>get<BusinessHours>('gc-business-hours',defaultBusinessHours),saveBusinessHours:(v:BusinessHours)=>put('gc-business-hours',v),services:()=>get<Service[]>('gc-services',seedServices),saveServices:(v:Service[])=>put('gc-services',v),bookings:()=>get<Booking[]>('gc-bookings',[]),saveBookings:(v:Booking[])=>put('gc-bookings',v),dates:(key:string)=>get<string[]>(`gc-${key}`,[]),saveDates:(key:string,v:string[])=>put(`gc-${key}`,v)};
