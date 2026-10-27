import AdminPanel from './AdminPanel';
import LoadingScreen from './LoadingScreen';
import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter,Link,Route,Routes,useNavigate,useParams} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {onAuthStateChanged} from 'firebase/auth';
import {Calendar,Clock,MapPin,Phone,Scissors,ShieldCheck,ChevronRight,Menu,LogOut,Download,Plus,Trash2,X,Image as ImageIcon} from 'lucide-react';
import {store,initializeData,subscribeAdminBookings,subscribeServices,reloadLocks,clearStaleLocks} from './lib/repository';
import {auth,firebaseConfigured,firebaseConfigIncomplete} from './lib/firebase';
import {ensureCustomerSession,isSalonOwner,signInSalonOwner,signOutSalonOwner} from './lib/auth';
import {BRAND} from './lib/brand';
import {getAvailableSlots} from './lib/availability.mjs';
import type {Booking,BusinessHours,DaySchedule,Payment,Period,Service,Settings,Status} from './lib/types';
import './styles.css';
import './responsive.css';
import './install-prompt.css';
import './date-picker.css';
import InstallPrompt from './InstallPrompt';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js');
  });
}

const money=(n:number)=>`₹${n.toLocaleString('en-IN')}`;
const salonDateTime=(date=new Date())=>{
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const value=(type:Intl.DateTimeFormatPartTypes)=>parts.find(part=>part.type===type)?.value||'00';
  return {date:`${value('year')}-${value('month')}-${value('day')}`,time:`${value('hour')}:${value('minute')}`};
};
const today=()=>salonDateTime().date;
const formatDate=(value:string)=>{const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value);return match?match[3]+"-"+match[2]+"-"+match[1]:value};
const addSalonDays=(daysAhead:number)=>{const [year,month,day]=today().split('-').map(Number);const date=new Date(Date.UTC(year,month-1,day+daysAhead));return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`};
const days=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'] as const;
const dayKey=(date:string)=>days[new Date(`${date}T12:00:00Z`).getUTCDay()===0?6:new Date(`${date}T12:00:00Z`).getUTCDay()-1];
const mins=(v:string)=>{const [h,m]=v.split(':').map(Number);return h*60+m};
const time=(v:number)=>`${String(Math.floor(v/60)).padStart(2,'0')}:${String(v%60).padStart(2,'0')}`;
const normalizePhone=(value:string)=>{const digits=value.replace(/\D/g,'');return digits.length>10?digits.slice(-10):digits};
const pretty=(v:string)=>new Date(`2000-01-01T${v}:00+05:30`).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'});
const label=(s:string)=>s.replace(/([A-Z])/g,' $1').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
const scheduleText=(hours:BusinessHours)=>days.filter(d=>hours[d].enabled).map(d=>`${label(d)} ${hours[d].periods.map(p=>`${pretty(p.start)}–${pretty(p.end)}`).join(', ')}`).join(' · ');

function Layout({children}:{children:React.ReactNode}){return <div className="site" style={{'--salon-bg':`linear-gradient(90deg,rgba(7,7,8,.88),rgba(7,7,8,.58)),url("${BRAND.background}")`} as React.CSSProperties}><header><Link to="/" className="brand"><img src={BRAND.logo} alt=""/>{BRAND.name}</Link><nav><a href="/#services">Services</a><a href="/#contact">Contact</a><Link to="/cancel">Manage booking</Link></nav></header>{children}<footer>© {new Date().getFullYear()} {BRAND.name} · Crafted for good grooming</footer></div>}
function Home(){const [,setServiceVersion]=useState(0);useEffect(()=>subscribeServices(()=>setServiceVersion(v=>v+1)),[]);const s=store.settings(),services=store.services().filter(x=>x.active),hours=store.businessHours(),tagline=s.tagline||'Modern barbering, classic attention to detail.',showTagline=tagline.replace(/[^a-z]/gi,'').toLowerCase()!=='precisionstyleconfidence';return <Layout><main><section className="hero"><div><p className="eyebrow salon-name">Kynspal Striver Salon</p><h1 className="hero-slogan">Precision. Style. Confidence.</h1>{showTagline&&<p className="lead">{tagline}</p>}<div className="hero-actions"><Link className="button gold" to="/book">Book an appointment <ChevronRight size={18}/></Link><a className="button ghost" href="#services">View services</a></div></div></section><section className="info"><div><MapPin/><b>Visit us</b><span>{s.address}</span></div><div><Phone/><b>Call us</b><a href={`tel:${s.phone}`}>{s.phone}</a></div><div><Clock/><b>Opening hours</b><span>{scheduleText(hours)}</span></div></section><section id="services" className="section"><p className="eyebrow">THE MENU</p><h2>Built for your best look.</h2>{services.length?<div className="cards">{services.map(x=><article className="service" key={x.id}><Scissors/><h3>{x.name}</h3><p>{x.description}</p><small>{x.duration} min</small><strong>{money(x.price)}</strong><Link to={`/book?service=${x.id}`}>Choose service <ChevronRight size={16}/></Link></article>)}</div>:<p className="notice">Services are being set up. Please check back soon.</p>}</section><section id="contact" className="section dark"><p className="eyebrow">THE EXPERIENCE</p><h2>More than a haircut.</h2><p>{s.address}<br/>{s.phone}</p><Link className="button gold" to="/book">Reserve your chair</Link></section></main></Layout>}

function availableSlots(service:Service,date:string,excludeId?:string){
  const now=salonDateTime();
  return getAvailableSlots({
    service,
    date,
    schedule:store.businessHours()[dayKey(date)],
    bookings:store.bookings(),
    blockedSlots:store.dates('blockedSlots'),
    reservedMinutes:store.lockedMinutes(date,excludeId),
    today:now.date,
    currentTime:now.time,
    excludeId,
  });
}
function CustomerBookingRoute(){
  const params=new URLSearchParams(location.search);const services=store.services();const active=services.filter(service=>service.active);
  const requestedId=params.get('service');const rescheduleId=params.get('reschedule');
  const existing=rescheduleId?store.bookings().find(booking=>booking.id===rescheduleId):undefined;
  if(active.length===0)return <Layout><main className="booking"><h2>Bookings are not available yet</h2><p className="notice">The salon has not initialized any active services in Firestore. Please check back later.</p><Link className="button" to="/">Return to salon home</Link></main></Layout>;
  if(rescheduleId&&existing&&!services.some(service=>service.id===existing.serviceId&&service.active))return <Layout><main className="booking"><h2>This appointment cannot be rescheduled online</h2><p className="notice">Its service is missing or inactive. Contact the salon for help, or use Manage booking to cancel it.</p><Link className="button" to="/cancel">Manage booking</Link></main></Layout>;
  if(requestedId&&!services.some(service=>service.id===requestedId&&service.active))return <Layout><main className="booking"><h2>This service is unavailable</h2><p className="notice">The selected service is missing or inactive. Choose one of the currently available services instead.</p><Link className="button gold" to="/book">Choose an available service</Link></main></Layout>;
  return <Book/>;
}
type Form={name:string;phone:string;notes?:string;payment:Payment;upiReference?:string};
const schema=z.object({name:z.string().min(2,'Enter your name'),phone:z.string().regex(/^[0-9+ ]{8,15}$/,'Enter a valid phone number'),notes:z.string().max(300,'Keep notes under 300 characters').optional(),payment:z.enum(['online','salon']),upiReference:z.string().optional()});
function Book(){
  const [,setServiceVersion]=useState(0);
  const [,setAvailabilityVersion]=useState(0);
  const [bookingSubmitting,setBookingSubmitting]=useState(false);
  const [bookingError,setBookingError]=useState('');
  const bookingInFlight=useRef(false);
  useEffect(()=>subscribeServices(()=>setServiceVersion(v=>v+1)),[]);
  useEffect(()=>{const refresh=()=>setAvailabilityVersion(v=>v+1);window.addEventListener('app-data-changed',refresh);return()=>window.removeEventListener('app-data-changed',refresh)},[]);
  const nav=useNavigate(),qs=new URLSearchParams(location.search),existing=store.bookings().find(b=>b.id===qs.get('reschedule'));
  const [step,setStep]=useState(existing?2:1),[service,setService]=useState<Service|undefined>(store.services().find(s=>s.id===(existing?.serviceId||qs.get('service')))),[confirmService,setConfirmService]=useState(!existing&&Boolean(qs.get('service'))),[date,setDate]=useState(''),[page,setPage]=useState(0),[slot,setSlot]=useState('');
  useEffect(()=>{window.scrollTo(0,0)},[]);
  const form=useForm<Form>({resolver:zodResolver(schema),defaultValues:{name:existing?.customerName||'',phone:existing?.phone||'',notes:existing?.notes||'',payment:existing?.paymentMethod||'salon'}});
  const blocked=store.dates('holidays').concat(store.dates('blockedDates'));
  const dates=Array.from({length:90},(_,i)=>addSalonDays(i));
  const slots=service&&date?availableSlots(service,date,existing?.id):[];
  const valid=(d:string)=>!blocked.includes(d)&&store.businessHours()[dayKey(d)].enabled;
  const save=async(v:Form)=>{
    if(bookingInFlight.current)return;
    if(!service||!date||!slot){setBookingError('Choose a service, date, and time before confirming.');return;}
    if(!availableSlots(service,date,existing?.id).some(x=>x.start===slot)){
      setBookingError('That time is no longer available. Choose another time.');
      setSlot('');setStep(3);return;
    }
    bookingInFlight.current=true;setBookingSubmitting(true);setBookingError('');
    const now=new Date().toISOString(),id=existing?.id||'GC-'+Date.now().toString(36).toUpperCase();
    const booking:Booking={id,bookingId:existing?.bookingId||id,customerName:v.name,phone:normalizePhone(v.phone),serviceId:service.id,serviceName:service.name,price:service.price,duration:service.duration,date,time:slot,notes:v.notes,paymentMethod:existing?.paymentMethod||v.payment,paymentStatus:existing?.paymentStatus||(v.payment==='online'?'pending':'unpaid'),upiReference:v.upiReference,bookingStatus:existing?.bookingStatus||(v.payment==='online'?'pending_verification':'confirmed'),createdAt:existing?.createdAt||now,updatedAt:now};
    try{
      const savedBooking=existing
        ?await store.rescheduleBooking(id,booking)
        :await store.createBooking(booking);
      nav('/confirmation/'+savedBooking.id);
    }catch(error){
      const message=error instanceof Error?error.message:'Booking failed. Please try again.';
      setBookingError(message);
      if(message.toLowerCase().includes('just booked')){setSlot('');setStep(3);}
    }finally{bookingInFlight.current=false;setBookingSubmitting(false);}
  };
  return <Layout><main className="booking"><p className="eyebrow">{existing?'RESCHEDULE APPOINTMENT':'BOOK YOUR CHAIR'}</p>{bookingError&&<p className="notice" role="alert">{bookingError}</p>}
    {step===1&&!confirmService&&<><h2>Select a service</h2><div className="choice-list">{store.services().filter(s=>s.active).map(s=><button key={s.id} className={service?.id===s.id?'selected':''} onClick={()=>{setService(s);setConfirmService(true)}}><span><b>{s.name}</b><small>{s.duration} min</small></span><strong>{money(s.price)}</strong></button>)}</div></>}
    {step===1&&confirmService&&service&&<><h2>Confirm your service</h2><div className="receipt"><b>{service.name}</b><span>{service.duration} minutes</span><strong>{money(service.price)}</strong></div><p>Would you like to continue with this service?</p><div className="booking-actions"><button className="button" onClick={()=>setConfirmService(false)}>Choose another</button><button className="button gold" onClick={()=>{setConfirmService(false);setStep(2)}}>Continue with this service</button></div></>}
    {step===2&&<><h2>Choose your date</h2><div className="date-window"><button className="date-nav" disabled={page===0} onClick={()=>setPage(page-1)}>Previous</button><div className="dates">{dates.slice(page*4,page*4+4).map(d=><button key={d} disabled={!valid(d)} className={date===d?'selected':''} onClick={()=>{setDate(d);setSlot('');setBookingError('')}}>{formatDate(d)}{!valid(d)&&<small>Closed</small>}</button>)}</div><button className="date-nav" disabled={(page+1)*4>=dates.length} onClick={()=>setPage(page+1)}>Next</button></div><div className="booking-actions"><button className="button" onClick={()=>setStep(1)}>Back</button><button className="button gold" disabled={!date} onClick={async()=>{await reloadLocks(date);setStep(3)}}>Continue</button></div></>}
    {step===3&&<><h2>Available time</h2>{slots.length?<label className="time-select">Select a time<select value={slot} onChange={e=>{setSlot(e.target.value);setBookingError('')}}><option value="">Select a time</option>{slots.map(x=><option key={x.start} value={x.start}>{pretty(x.start)} - {pretty(x.end)}</option>)}</select></label>:<p className="empty">No appointments available on this date.</p>}<div className="booking-actions"><button className="button" disabled={bookingSubmitting} onClick={()=>setStep(2)}>Back</button><button className="button gold" disabled={bookingSubmitting||!slot} onClick={()=>existing?void save(form.getValues()):setStep(4)}>{bookingSubmitting?'Saving…':existing?'Confirm reschedule':'Continue'}</button></div></>}
    {step===4&&<form onSubmit={form.handleSubmit(save)}><h2>Your details</h2><label>Name<input {...form.register('name')} /></label><label>Phone number<input {...form.register('phone')} inputMode="tel" /></label><label>Booking notes<textarea {...form.register('notes')} maxLength={300}/></label><label className="radio"><input type="radio" value="salon" {...form.register('payment')}/> Pay at salon</label><label className="radio"><input type="radio" value="online" {...form.register('payment')}/> Pay online</label>{form.watch('payment')==='online'&&<section className="payment-instructions"><h3>Pay by UPI</h3><p>Scan the salon QR code or pay to {store.settings().upiId||'the UPI ID shown by the salon'}. Your payment will remain pending until the salon verifies it.</p><img src={BRAND.paymentQr} alt="Salon UPI payment QR code" onError={event=>{event.currentTarget.hidden=true}}/><label>UPI reference (optional)<input {...form.register('upiReference')} maxLength={100}/></label></section>}<div className="booking-actions"><button type="button" className="button" disabled={bookingSubmitting} onClick={()=>setStep(3)}>Back</button><button type="submit" className="button gold" disabled={bookingSubmitting}>{bookingSubmitting?'Booking…':'Confirm booking'}</button></div></form>}
  </main></Layout>;
}function Confirmation(){const {id}=useParams(),b=store.bookings().find(x=>x.id===id);if(!b)return <Layout><main className="booking"><h2>Booking not found</h2></main></Layout>;return <Layout><main className="booking confirm"><ShieldCheck size={60}/><p className="eyebrow">BOOKING SUCCESSFUL</p><h2>Your chair is reserved.</h2><div className="receipt"><b>{b.serviceName}</b><span>{formatDate(b.date)} · {pretty(b.time)}</span><span>{b.customerName} · {b.phone}</span><span>{b.paymentMethod==='online'?'Online payment — Pending verification':'Pay at salon — Unpaid'}</span><strong>{money(b.price)}</strong><small>Booking ID: {b.bookingId}</small></div><Link className="button gold" to="/">Back to home</Link></main></Layout>}
function Manage(){const [phone,setPhone]=useState(''),[found,setFound]=useState<Booking[]|null>(null),[confirm,setConfirm]=useState<Booking|null>(null),[message,setMessage]=useState('');const upcoming=(p:string)=>store.bookings().filter(b=>normalizePhone(b.phone)===normalizePhone(p)&&b.bookingStatus!=='cancelled'&&b.bookingStatus!=='completed'&&(b.date>salonDateTime().date||(b.date===salonDateTime().date&&b.time>salonDateTime().time))).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));const cancel=()=>{if(!confirm)return;const booking=confirm;const cancellation=store.isOwner()?store.updateBooking(booking.id,'cancelled'):store.cancelBooking(booking.id);void cancellation.then(()=>{setFound(upcoming(phone).filter(b=>b.id!==booking.id));setConfirm(null);setMessage('Your appointment has been cancelled.')}).catch(error=>{setConfirm(null);setMessage(error instanceof Error?error.message:'Cancellation failed. Please try again.')})};return <Layout><main className="booking manage"><p className="eyebrow">MANAGE MY BOOKING</p><h2>Find your appointments</h2><p>Enter the phone number used when booking.</p><form onSubmit={e=>{e.preventDefault();setMessage('');setFound(upcoming(phone))}}><label>Phone number<input value={phone} onChange={e=>setPhone(e.target.value)} inputMode="tel" placeholder="9876543210" required/></label><button className="button gold">Find my bookings</button></form>{message&&<p className="notice" role="status">{message}</p>}{found&&<section className="appointments"><h3>Your upcoming appointments</h3>{found.length===0?<p className="empty">No upcoming appointments found for this phone number.</p>:found.map(b=><article className="appointment-card" key={b.id}><b>{b.serviceName}</b><span>{formatDate(b.date)} - {pretty(b.time)}</span><small>{b.paymentMethod==='online'?(b.paymentStatus==='paid'?'Paid online':'Online payment pending'):'Pay at salon'}</small><div><Link className="button" to={'/book?reschedule='+b.id}>Reschedule</Link><button className="button danger" onClick={()=>setConfirm(b)}>Cancel appointment</button></div></article>)}</section>}{confirm&&<div className="modal"><div className="confirm-dialog"><h2>Cancel this appointment?</h2><p><b>{confirm.serviceName}</b><br/>{formatDate(confirm.date)} - {pretty(confirm.time)}</p><p>Are you sure you want to cancel this appointment?</p><div><button className="button" onClick={()=>setConfirm(null)}>Keep booking</button><button className="button danger" onClick={cancel}>Cancel booking</button></div></div></div>}</main></Layout>}
function Admin(){return <AdminPanel BusinessHoursForm={BusinessHoursForm} SettingsForm={SettingsForm} signOut={signOutSalonOwner} today={today} pretty={pretty} money={money} label={label} mins={mins} formatDate={formatDate}/>}
function BusinessHoursForm(){const [hours,setHours]=useState(store.businessHours());const change=(day:typeof days[number],next:DaySchedule)=>setHours({...hours,[day]:next});const changePeriod=(day:typeof days[number],index:number,next:Period)=>change(day,{...hours[day],periods:hours[day].periods.map((p,i)=>i===index?next:p)});const save=(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const next={...hours};for(const day of days){if(!next[day].enabled)continue;const periods=[...next[day].periods].sort((a,b)=>mins(a.start)-mins(b.start));if(periods.some(p=>mins(p.end)<=mins(p.start))||periods.some((p,i)=>i>0&&mins(p.start)<mins(periods[i-1].end))){alert(`Check ${label(day)}: periods must have a valid end time and must not overlap.`);return;}next[day]={...next[day],periods};}store.saveBusinessHours(next);setHours(next);alert('Business hours saved. Availability updates immediately.');};return <form className="hours-form" onSubmit={save}>{days.map(day=>{const d=hours[day];return <fieldset key={day}><legend>{label(day)}</legend><label className="toggle"><input type="checkbox" checked={d.enabled} onChange={e=>change(day,{...d,enabled:e.target.checked})}/> Open for bookings</label>{d.enabled&&<><div className="period-head"><b>Operating periods</b><button type="button" onClick={()=>change(day,{...d,periods:[...d.periods,{start:'09:00',end:'18:00'}]})}>+ Add period</button></div>{d.periods.map((p,i)=><div className="period" key={i}><label>Open<input type="time" value={p.start} onChange={e=>changePeriod(day,i,{...p,start:e.target.value})}/></label><label>Close<input type="time" value={p.end} onChange={e=>changePeriod(day,i,{...p,end:e.target.value})}/></label>{d.periods.length>1&&<button type="button" onClick={()=>change(day,{...d,periods:d.periods.filter((_,n)=>n!==i)})}><Trash2 size={16}/></button>}</div>)}<label>Appointment slot duration<select value={d.slotDurationMinutes} onChange={e=>change(day,{...d,slotDurationMinutes:Number(e.target.value)})}>{[15,30,45,60,90,120].map(x=><option key={x}>{x}</option>)}</select></label></>}</fieldset>})}<button className="button gold">Save schedule</button></form>}
function SettingsForm(){const [s,setS]=useState<Settings>(store.settings());return <form className="settings" onSubmit={e=>{e.preventDefault();store.saveSettings(s);alert('Settings saved')}}>{(['address','phone','maxBookingsPerPhone','upiId','socialLinks'] as const).map(k=><label key={k}>{label(k)}<input value={s[k]||''} type={typeof s[k]==='number'?'number':'text'} onChange={e=>setS({...s,[k]:typeof s[k]==='number'?Number(e.target.value):e.target.value})}/></label>)}<button className="button gold">Save settings</button></form>}
function AdminLogin(){const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState('');return <main className="booking"><p className="eyebrow">OWNER ACCESS</p><h2>Sign in to the salon dashboard</h2><form onSubmit={async event=>{event.preventDefault();setError('');try{await signInSalonOwner(email,password)}catch(cause){setError(cause instanceof Error?cause.message:'Sign-in failed.')}}}><label>Email<input type="email" autoComplete="username" value={email} onChange={event=>setEmail(event.target.value)} required/></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} required/></label>{error&&<p className="notice">{error}</p>}<button className="button gold">Sign in</button></form></main>}
function AdminGate(){const [user,setUser]=useState(auth?.currentUser),[owner,setOwner]=useState(false),[loading,setLoading]=useState(firebaseConfigured);useEffect(()=>{if(!auth){setLoading(false);return}return onAuthStateChanged(auth,async next=>{setUser(next);if(!next){setOwner(false);setLoading(false);return}try{const authorized=await isSalonOwner(next);setOwner(authorized);if(authorized)await initializeData(next.uid,true)}catch{setOwner(false)}finally{setLoading(false)}})},[]);if(!firebaseConfigured&&!import.meta.env.DEV)return <main className="booking"><h2>Firebase configuration required</h2><p className="notice">Add the production Firebase configuration and rebuild this app.</p></main>;if(!firebaseConfigured)return <><p className="notice">Local demo mode: admin data is stored only in this browser and has no Firebase authentication.</p><Admin/></>;if(loading)return <LoadingScreen label="Checking owner access"/>;if(user&&!user.isAnonymous&&owner)return <Admin/>;return <AdminLogin/>}
function AppRoot(){const [ready,setReady]=useState(false),[error,setError]=useState(''),[dataError,setDataError]=useState(''),[,setRevision]=useState(0);useEffect(()=>{const fail=(event:Event)=>setDataError((event as CustomEvent<string>).detail),changed=()=>setRevision(value=>value+1);window.addEventListener('app-data-error',fail);window.addEventListener('app-data-changed',changed);let active=true;if(firebaseConfigIncomplete){setError('Firebase configuration is partial. Complete every VITE_FIREBASE_* setting or clear them all to use demo mode.');setReady(true)}else if(!firebaseConfigured&&!import.meta.env.DEV){setError('Firebase configuration is required for production.');setReady(true)}else if(!firebaseConfigured){initializeData().then(()=>{if(active)setReady(true)}).catch(cause=>{if(active){setError(cause.message);setReady(true)}})}else if(auth){const stop=onAuthStateChanged(auth,async user=>{try{const current=user||await ensureCustomerSession();if(!current)return;const owner=await isSalonOwner(current);await initializeData(current.uid,owner);if(active){setError('');setReady(true)}}catch(cause){if(active){setError(cause instanceof Error?cause.message:'Firebase initialization failed.');setReady(true)}}});return()=>{active=false;stop();window.removeEventListener('app-data-error',fail);window.removeEventListener('app-data-changed',changed)}}return()=>{active=false;window.removeEventListener('app-data-error',fail);window.removeEventListener('app-data-changed',changed)}},[]);if(!ready)return <LoadingScreen label="Preparing the salon"/>;if(error)return <main className="booking"><h2>Startup error</h2><p className="notice">{error}</p></main>;return <><QueryClientProvider client={qc}><BrowserRouter>{dataError&&<div className="notice" role="alert">{dataError}<button onClick={()=>setDataError('')}>Dismiss</button></div>}<Routes><Route path="/" element={<Home/>}/><Route path="/book" element={<CustomerBookingRoute/>}/><Route path="/confirmation/:id" element={<Confirmation/>}/><Route path="/cancel" element={<Manage/>}/><Route path="/admin" element={<AdminGate/>}/></Routes></BrowserRouter></QueryClientProvider></>}
const qc=new QueryClient();createRoot(document.getElementById('root')!).render(<React.StrictMode><><InstallPrompt/><AppRoot/></></React.StrictMode>);
