import { collection, deleteDoc, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, onSnapshot, query, runTransaction, setDoc, where, writeBatch } from 'firebase/firestore';
import type { Booking, BusinessHours, Service, Settings, Status } from './types';
import { defaults, defaultBusinessHours, seedServices } from './data';
import { db, firebaseConfigured, firebaseConfigIncomplete } from './firebase';
import { diffSlotLockKeys, getSlotLockKeys } from './slot-locks.mjs';

const readLocal = <T,>(key:string,fallback:T):T=>{try{return JSON.parse(localStorage.getItem(key)||'')}catch{return fallback}};
const writeLocal=(key:string,value:unknown)=>localStorage.setItem(key,JSON.stringify(value));
let settingsState={...defaults,...readLocal<Partial<Settings>>('gc-settings',{})};
let hoursState=readLocal<BusinessHours>('gc-business-hours',defaultBusinessHours);
let servicesState=readLocal<Service[]>('gc-services',seedServices);
let bookingsState=readLocal<Booking[]>('gc-bookings',[]);
const lists:Record<string,string[]>={holidays:readLocal('gc-holidays',[]),blockedDates:readLocal('gc-blockedDates',[]),blockedSlots:readLocal('gc-blockedSlots',[])};
const locksByDate=new Map<string,Map<number,string>>();
let activeUid:string|undefined;
let ownerMode=false;
let availabilityUid:string|undefined;
let availabilityUnsubscribers:(()=>void)[]=[];
let availabilityReady:Promise<void>|undefined;
let lockWatchUid:string|undefined;
let lockWatchDate:string|undefined;
let lockWatchUnsubscribe:(()=>void)|undefined;
let lockWatchReady:Promise<void>|undefined;

function fail(error:unknown){const message=error instanceof Error?error.message:'The operation failed.';window.dispatchEvent(new CustomEvent('app-data-error',{detail:message}));}
async function safe(work:()=>Promise<void>){try{await work();window.dispatchEvent(new CustomEvent('app-data-changed'))}catch(error){fail(error)}}
async function startupRead<T>(request:string,read:()=>Promise<T>):Promise<T>{
  try{return await read()}catch(error){
    const code=typeof error==='object'&&error!==null&&'code' in error?String((error as {code:unknown}).code):'unknown';
    console.error('[Firebase startup] Firestore read failed',{request,code});
    throw new Error(`Firebase startup Firestore read failed: ${request} (${code}).`);
  }
}
function stopAvailabilityListeners(){
  availabilityUnsubscribers.forEach(unsubscribe=>unsubscribe());
  availabilityUnsubscribers=[];
  availabilityUid=undefined;
  availabilityReady=undefined;
}
function stopLockListener(){
  lockWatchUnsubscribe?.();
  lockWatchUnsubscribe=undefined;
  lockWatchUid=undefined;
  lockWatchDate=undefined;
  lockWatchReady=undefined;
}
function watchAvailability(uid:string,firestore:NonNullable<typeof db>):Promise<void>{
  if(availabilityUid===uid&&availabilityReady)return availabilityReady;
  stopAvailabilityListeners();
  availabilityUid=uid;
  let readyCount=0;
  let readyResolve!:()=>void;
  let readyReject!:(error:unknown)=>void;
  let initialized=false;
  const ready=new Promise<void>((resolve,reject)=>{readyResolve=resolve;readyReject=reject});
  availabilityReady=ready;
  const markReady=()=>{
    readyCount++;
    if(!initialized&&readyCount===4){initialized=true;readyResolve()}
  };
  const watch=(key:'holidays'|'blockedDates'|'blockedSlots')=>{
    let unsubscribe:(()=>void)|undefined;
    unsubscribe=onSnapshot(collection(firestore,key),snapshot=>{
      if(activeUid!==uid)return;
      lists[key]=key==='blockedSlots'
        ?snapshot.docs.map(item=>String(item.data().value||item.id))
        :snapshot.docs.map(item=>item.id);
      window.dispatchEvent(new CustomEvent('app-data-changed'));
      markReady();
    },error=>{
      unsubscribe?.();
      if(!initialized){initialized=true;readyReject(error)}
      else if(activeUid===uid)fail(error);
    });
    availabilityUnsubscribers.push(()=>unsubscribe?.());
  };
  watch('holidays');watch('blockedDates');watch('blockedSlots');
  let hoursUnsubscribe:(()=>void)|undefined;
  hoursUnsubscribe=onSnapshot(doc(firestore,'businessHours','week'),snapshot=>{
    if(activeUid!==uid)return;
    hoursState=snapshot.exists()?snapshot.data() as BusinessHours:defaultBusinessHours;
    window.dispatchEvent(new CustomEvent('app-data-changed'));
    markReady();
  },error=>{
    hoursUnsubscribe?.();
    if(!initialized){initialized=true;readyReject(error)}
    else if(activeUid===uid)fail(error);
  });
  availabilityUnsubscribers.push(()=>hoursUnsubscribe?.());
  return ready;
}
function bookingDocument(id:string){if(!db)throw new Error('Firestore is unavailable.');return doc(db,'bookings',id)}
function lockDocument(id:string){if(!db)throw new Error('Firestore is unavailable.');return doc(db,'slotLocks',id)}
function setBookings(value:Booking[]){bookingsState=value;writeLocal('gc-bookings',value)}
export async function initializeData(uid?:string,isOwner=false){
  if(firebaseConfigIncomplete)throw new Error('Firebase configuration is partial. Fill all VITE_FIREBASE_* values or clear them all for local demo mode.');
  if(!firebaseConfigured||!db)return;
  const firestore=db;
  if(!uid)throw new Error('The Firebase customer session is missing.');
  if(activeUid!==uid){stopAvailabilityListeners();stopLockListener();locksByDate.clear()}
  activeUid=uid;ownerMode=isOwner;
  const [settingsDoc,servicesSnap,,bookingSnap]=await Promise.all([
    startupRead('settings/salon',()=>getDoc(doc(firestore,'settings','salon'))),
    startupRead('services collection',()=>getDocsFromServer(collection(firestore,'services'))),
    startupRead('availability collections',()=>watchAvailability(uid,firestore)),
    startupRead(isOwner?'bookings collection (active admin)':'bookings where customerUid equals signed-in user',()=>getDocs(isOwner?collection(firestore,'bookings'):query(collection(firestore,'bookings'),where('customerUid','==',uid)))),
  ]);
  if(settingsDoc.exists())settingsState={...defaults,...settingsDoc.data()} as Settings;
  // Firestore mode must reflect the actual catalog. Local seed fallbacks are
  // shown only in demo mode so customers cannot select services that do not exist.
  servicesState=servicesSnap.docs.map(item=>({id:item.id,...item.data()} as Service));
  bookingsState=bookingSnap.docs.map(item=>({id:item.id,...item.data()} as Booking));
}

async function writeSettings(value:Settings){if(firebaseConfigured&&db){if(!ownerMode)throw new Error('Owner sign-in is required to change salon settings.');await setDoc(doc(db,'settings','salon'),value,{merge:true})}else writeLocal('gc-settings',value);settingsState=value}
async function writeHours(value:BusinessHours){if(firebaseConfigured&&db){if(!ownerMode)throw new Error('Owner sign-in is required to change business hours.');await setDoc(doc(db,'businessHours','week'),value)}else writeLocal('gc-business-hours',value);hoursState=value}
async function saveService(service:Service):Promise<{projectId?:string;databaseId?:string;documentId:string}>{
  const firestore=db;
  let projectId:string|undefined;
  let databaseId:string|undefined;
  if(firebaseConfigured&&firestore){
    if(!ownerMode)throw new Error('Owner sign-in is required to edit services.');
    const reference=doc(firestore,'services',service.id);
    await setDoc(reference,service);
    const saved=await getDocFromServer(reference);
    if(!saved.exists())throw new Error(`Firestore did not return services/${service.id} after saving. Check the app's Firebase project and database, then try again.`);
    const actual=saved.data() as Service;
    if(actual.name!==service.name||actual.price!==service.price||actual.duration!==service.duration||actual.description!==service.description||actual.active!==service.active)
      throw new Error(`Firestore returned different values for services/${service.id}. The service was not confirmed; check for another admin editing it.`);
    projectId=firestore.app.options.projectId;
    databaseId='(default)';
  }else writeLocal('gc-services',[...servicesState.filter(item=>item.id!==service.id),service]);
  servicesState=[...servicesState.filter(item=>item.id!==service.id),service];
  window.dispatchEvent(new Event('app-data-changed'));
  return {projectId,databaseId,documentId:service.id};
}
async function removeService(id:string):Promise<void>{
  const firestore=db;
  if(firebaseConfigured&&firestore){
    if(!ownerMode)throw new Error('Owner sign-in is required to edit services.');
    const reference=doc(firestore,'services',id);
    await deleteDoc(reference);
    if((await getDocFromServer(reference)).exists())throw new Error(`Firestore still contains services/${id}; the removal was not confirmed.`);
  }else writeLocal('gc-services',servicesState.filter(item=>item.id!==id));
  servicesState=servicesState.filter(item=>item.id!==id);
  window.dispatchEvent(new Event('app-data-changed'));
}

/** Adds only missing built-in service documents. Existing service data is never replaced. */
export async function initializeDefaultServices():Promise<number>{
  if(!firebaseConfigured||!db)throw new Error('Firebase must be configured to initialize Firestore services.');
  if(!ownerMode)throw new Error('Sign in as the active salon owner to initialize services.');
  const firestore=db;
  const refs=seedServices.map(service=>doc(firestore,'services',service.id));
  let createdIds:string[]=[];
  await runTransaction(firestore,async transaction=>{
    const snapshots=await Promise.all(refs.map(ref=>transaction.get(ref)));
    const missing:number[]=[];
    snapshots.forEach((snapshot,index)=>{
      if(!snapshot.exists()){missing.push(index);transaction.set(refs[index],seedServices[index]);}
    });
    createdIds=missing.map(index=>seedServices[index].id);
  });
  const servicesSnap=await getDocsFromServer(collection(firestore,'services'));
  servicesState=servicesSnap.docs.map(item=>({id:item.id,...item.data()} as Service));
  window.dispatchEvent(new CustomEvent('app-data-changed'));
  return createdIds.length;
}

/** Owner-only live feed; Firestore rules remain the authority for access. */
export function subscribeServices(onChange:()=>void):()=>void{
  if(!firebaseConfigured||!db)return ()=>{};
  return onSnapshot(collection(db,'services'),snapshot=>{
    // A cached collection snapshot can lag behind a successful server write.
    // Keep the last confirmed list until Firestore sends its current snapshot.
    if(snapshot.metadata.fromCache)return;
    servicesState=snapshot.docs.map(item=>({id:item.id,...item.data()} as Service));
    onChange();
  },error=>fail(error));
}

export function subscribeAdminBookings(onChange:()=>void):()=>void{
  if(!firebaseConfigured||!db||!ownerMode) return ()=>{};
  return onSnapshot(collection(db,'bookings'),snapshot=>{
    bookingsState=snapshot.docs.map(item=>({id:item.id,...item.data()} as Booking));
    onChange();
  },error=>fail(error));
}
async function writeDates(key:string,value:string[]){const firestore=db;if(firebaseConfigured&&firestore){if(!ownerMode)throw new Error('Owner sign-in is required to edit calendar closures.');const snap=await getDocs(collection(firestore,key));const desired=new Set(value);const batch=writeBatch(firestore);snap.docs.filter(item=>!desired.has(key==='blockedSlots'?String(item.data().value||item.id):item.id)).forEach(item=>batch.delete(item.ref));value.forEach(item=>batch.set(doc(firestore,key,key==='blockedSlots'?item.replaceAll('/','_'):item),key==='blockedSlots'?{value:item}:{}));await batch.commit()}else writeLocal(`gc-${key}`,value);lists[key]=value}

export async function reloadLocks(date:string){
  const firestore=db;if(!firebaseConfigured||!firestore)return;
  const uid=activeUid;if(!uid)throw new Error('Customer session is missing.');
  if(lockWatchUid===uid&&lockWatchDate===date&&lockWatchReady)return lockWatchReady;
  stopLockListener();
  lockWatchUid=uid;lockWatchDate=date;
  let initialized=false;
  let unsubscribe:(()=>void)|undefined;
  const ready=new Promise<void>((resolve,reject)=>{
    unsubscribe=onSnapshot(query(collection(firestore,'slotLocks'),where('date','==',date)),snapshot=>{
      if(activeUid!==uid||lockWatchDate!==date)return;
      const locks=new Map<number,string>();
      snapshot.docs.forEach(item=>locks.set(Number(item.data().minute),String(item.data().bookingDocId||'')));
      locksByDate.set(date,locks);
      window.dispatchEvent(new CustomEvent('app-data-changed'));
      if(!initialized){initialized=true;resolve()}
    },error=>{
      unsubscribe?.();
      if(!initialized){initialized=true;lockWatchReady=undefined;lockWatchUnsubscribe=undefined;reject(error)}
      else if(activeUid===uid&&lockWatchDate===date){stopLockListener();fail(error)}
    });
  });
  lockWatchUnsubscribe=()=>unsubscribe?.();
  lockWatchReady=ready;
  return startupRead('slotLocks for selected date',()=>ready);
}

/** Owner-only cleanup for stale locks on one date. Active booking locks are preserved. */
export async function clearStaleLocks(date:string):Promise<number>{
  const firestore=db;
  if(!firebaseConfigured||!firestore)throw new Error('Firebase must be configured to repair Firestore availability.');
  if(!ownerMode)throw new Error('Owner sign-in is required to repair availability.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error('Choose a valid date.');
  const [bookings,locks]=await Promise.all([
    getDocs(collection(firestore,'bookings')),
    getDocs(query(collection(firestore,'slotLocks'),where('date','==',date))),
  ]);
  const bookingsById=new Map(bookings.docs.map(item=>[item.id,item.data() as Booking]));
  const stale=locks.docs.filter(lock=>{
    const booking=bookingsById.get(String(lock.data().bookingDocId||''));
    return !booking||booking.bookingStatus==='cancelled'||booking.date!==date;
  });
  for(let offset=0;offset<stale.length;offset+=450){
    const batch=writeBatch(firestore);
    stale.slice(offset,offset+450).forEach(lock=>batch.delete(lock.ref));
    await batch.commit();
  }
  if(stale.length){
    const cached=locksByDate.get(date);
    stale.forEach(lock=>{
      const minute=Number(lock.data().minute);
      if(cached?.get(minute)===String(lock.data().bookingDocId||''))cached.delete(minute);
    });
    window.dispatchEvent(new CustomEvent('app-data-changed'));
  }
  return stale.length;
}

async function createBooking(value:Booking){
  const firestore=db;if(!firebaseConfigured||!firestore){const next=[...bookingsState,value];setBookings(next);return value}
  if(!activeUid)throw new Error('Your sign-in session is not ready. Refresh the page and try again.');
  const ref=doc(collection(firestore,'bookings'));let saved:Booking|undefined;
  await runTransaction(firestore,async transaction=>{
    const serviceRef=doc(firestore,'services',value.serviceId);const serviceSnap=await transaction.get(serviceRef);
    if(!serviceSnap.exists()||serviceSnap.data().active!==true)throw new Error('This service is no longer available. Refresh the page and choose an active service.');
    const service=serviceSnap.data() as Service;
    if(service.name!==value.serviceName||service.price!==value.price||service.duration!==value.duration)throw new Error('This service has changed. Refresh the page and review the current price and duration.');
    const keys=getSlotLockKeys(value.date,value.time,service.duration);const refs=keys.map(lockDocument);
    const locks=await Promise.all(refs.map(item=>transaction.get(item)));
    if(locks.some(item=>item.exists()))throw new Error('That time was just booked. Choose another slot.');
    saved={...value,serviceName:service.name,price:service.price,duration:service.duration,id:ref.id,bookingId:`KS-${value.date.replaceAll('-','')}-${ref.id.slice(0,6).toUpperCase()}`,customerUid:activeUid,lockKeys:keys};
    transaction.set(ref,saved);refs.forEach((item,index)=>transaction.set(item,{date:value.date,minute:Number(keys[index].slice(-4)),customerUid:activeUid,bookingDocId:ref.id}));
  });
  if(!saved)throw new Error('Booking could not be saved. Please try again.');
  bookingsState=[...bookingsState,saved];const minutes=locksByDate.get(value.date);saved.lockKeys?.forEach(key=>minutes?.set(Number(key.slice(-4)),saved!.id));return saved;
}

async function cancelCustomerBooking(id:string){
  if(!firebaseConfigured||!db){setBookings(bookingsState.map(item=>item.id===id?{...item,bookingStatus:'cancelled',updatedAt:new Date().toISOString()}:item));return}
  if(!activeUid)throw new Error('Customer session is missing.');const ref=bookingDocument(id);
  await runTransaction(db,async transaction=>{const snapshot=await transaction.get(ref);if(!snapshot.exists()||snapshot.data().customerUid!==activeUid)throw new Error('Booking not found for this customer.');const booking=snapshot.data() as Booking;const keys=booking.lockKeys||[];const refs=keys.map(lockDocument);const locks=await Promise.all(refs.map(item=>transaction.get(item)));transaction.update(ref,{bookingStatus:'cancelled',updatedAt:new Date().toISOString()});locks.forEach((lock,index)=>{if(lock.exists()&&lock.data().customerUid===activeUid&&lock.data().bookingDocId===id)transaction.delete(refs[index])})});
  const target=bookingsState.find(item=>item.id===id);bookingsState=bookingsState.map(item=>item.id===id?{...item,bookingStatus:'cancelled',updatedAt:new Date().toISOString()}:item);if(target?.lockKeys){const minutes=locksByDate.get(target.date);target.lockKeys.forEach(key=>{const minute=Number(key.slice(-4));if(minutes?.get(minute)===id)minutes.delete(minute)})}window.dispatchEvent(new CustomEvent('app-data-changed'));
}

async function rescheduleCustomerBooking(id:string,value:Booking){
  const firestore=db;if(!firebaseConfigured||!firestore){setBookings(bookingsState.map(item=>item.id===id?value:item));return value}
  if(!activeUid)throw new Error('Customer session is missing.');const ref=bookingDocument(id);let oldDate='';let previousLockKeys:string[]=[];let targetLockKeys:string[]=[];let saved:Booking|undefined;let phase='starting transaction';
  try{await runTransaction(firestore,async transaction=>{
    phase='reading booking';
    const snapshot=await transaction.get(ref);if(!snapshot.exists()||snapshot.data().customerUid!==activeUid)throw new Error('Booking not found for this customer.');
    const existing=snapshot.data() as Booking;oldDate=existing.date;
    phase='checking service';
    const serviceSnap=await transaction.get(doc(firestore,'services',existing.serviceId));
    if(!serviceSnap.exists()||serviceSnap.data().active!==true)throw new Error('This service is no longer available for rescheduling. Contact the salon or cancel the appointment.');
    const service=serviceSnap.data() as Service;
    if(service.name!==existing.serviceName||service.price!==existing.price||service.duration!==existing.duration)throw new Error('The service details have changed. Contact the salon before rescheduling.');
    phase='reading old and new time locks';const newKeys=getSlotLockKeys(value.date,value.time,existing.duration);const oldKeys=existing.lockKeys||[];const changes=diffSlotLockKeys(oldKeys,newKeys);previousLockKeys=oldKeys;targetLockKeys=newKeys;const allKeys=[...new Set([...oldKeys,...newKeys])];const refs=allKeys.map(lockDocument);const locks=await Promise.all(refs.map(item=>transaction.get(item)));
    const newKeySet=new Set(newKeys);
    locks.forEach((lock,index)=>{
      const key=allKeys[index];
      if(newKeySet.has(key)&&lock.exists()&&(lock.data().bookingDocId!==id||lock.data().customerUid!==activeUid))throw new Error('That time was just booked. Choose another slot.');
    });
    phase='updating booking and time locks';refs.forEach((item,index)=>{
      const key=allKeys[index];
      if(newKeySet.has(key)&&!locks[index].exists())transaction.set(item,{date:value.date,minute:Number(key.slice(-4)),customerUid:activeUid,bookingDocId:id});
      else if(changes.remove.includes(key)&&locks[index].exists()&&locks[index].data().bookingDocId===id&&locks[index].data().customerUid===activeUid)transaction.delete(item);
    });
    saved={...existing,date:value.date,time:value.time,updatedAt:new Date().toISOString(),lockKeys:newKeys};
    transaction.update(ref,{date:saved.date,time:saved.time,updatedAt:saved.updatedAt,lockKeys:newKeys});
  });}catch(error){const code=typeof error==='object'&&error!==null&&'code' in error?String((error as {code:unknown}).code):'unknown';console.error('[Firebase reschedule] failed',{phase,code});throw error}
  if(!saved)throw new Error('Rescheduling could not be saved. Please try again.');
  bookingsState=bookingsState.map(item=>item.id===id?saved!:item);
  const oldMinutes=locksByDate.get(oldDate);diffSlotLockKeys(previousLockKeys,targetLockKeys).remove.forEach(key=>{const minute=Number(key.slice(-4));if(oldMinutes?.get(minute)===id)oldMinutes.delete(minute)});
  const newMinutes=locksByDate.get(value.date);targetLockKeys.forEach(key=>newMinutes?.set(Number(key.slice(-4)),id));
  window.dispatchEvent(new CustomEvent('app-data-changed'));return saved;
}

async function updateBooking(id:string,status:Status,paymentStatus?:Booking['paymentStatus']){
  if(!firebaseConfigured||!db){setBookings(bookingsState.map(item=>item.id===id?{...item,bookingStatus:status,paymentStatus:paymentStatus||item.paymentStatus,updatedAt:new Date().toISOString()}:item));return}
  if(!ownerMode)throw new Error('Owner sign-in is required to manage bookings.');const ref=bookingDocument(id);let date='';
  await runTransaction(db,async transaction=>{const snapshot=await transaction.get(ref);if(!snapshot.exists())throw new Error('Booking no longer exists.');const booking=snapshot.data() as Booking;date=booking.date;const keys=status==='cancelled'?(booking.lockKeys||[]):[];const refs=keys.map(lockDocument);const locks=await Promise.all(refs.map(item=>transaction.get(item)));transaction.update(ref,{bookingStatus:status,...(paymentStatus?{paymentStatus}:{}),updatedAt:new Date().toISOString()});locks.forEach((lock,index)=>{if(lock.exists()&&lock.data().bookingDocId===id)transaction.delete(refs[index])})});
  bookingsState=bookingsState.map(item=>item.id===id?{...item,bookingStatus:status,paymentStatus:paymentStatus||item.paymentStatus,updatedAt:new Date().toISOString()}:item);if(status==='cancelled')await reloadLocks(date);
}

export const store={settings:()=>settingsState,saveSettings:(value:Settings)=>safe(()=>writeSettings(value)),businessHours:()=>hoursState,saveBusinessHours:(value:BusinessHours)=>safe(()=>writeHours(value)),services:()=>servicesState,saveService,removeService,bookings:()=>bookingsState,createBooking,cancelBooking:cancelCustomerBooking,rescheduleBooking:rescheduleCustomerBooking,updateBooking,dates:(key:string)=>lists[key]||[],lockedMinutes:(date:string,excludeBookingId?:string)=>[...(locksByDate.get(date)||new Map()).entries()].filter(([,bookingId])=>!excludeBookingId||bookingId!==excludeBookingId).map(([minute])=>minute),saveDates:(key:string,value:string[])=>safe(()=>writeDates(key,value)),mode:()=>firebaseConfigured?'firebase':'demo',isOwner:()=>ownerMode};
