const CACHE='kynspal-v8';
const SHELL=['/','/manifest.webmanifest','/admin-manifest.webmanifest','/icon-192.svg','/icon-512.svg','/admin-icon.svg','/images/admin-icon.svg','/images/salon-logo.svg','/images/salon-background.svg'];
const IS_LOCAL_DEV=/^(localhost|127\.0\.0\.1|\[::1\])$/.test(self.location.hostname);

self.addEventListener('install',event=>{
  event.waitUntil(IS_LOCAL_DEV?self.skipWaiting():caches.open(CACHE).then(cache=>cache.addAll(SHELL)));
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    if(IS_LOCAL_DEV){
      await self.registration.unregister();
      const names=await caches.keys();
      await Promise.all(names.filter(name=>name.startsWith('golden-chair-')||name.startsWith('kynspal-')).map(name=>caches.delete(name)));
      const clients=await self.clients.matchAll({type:'window'});
      await Promise.all(clients.map(client=>client.navigate(client.url)));
      return;
    }
    const oldCaches=await caches.keys();
    await Promise.all(oldCaches.filter(name=>name.startsWith('kynspal-')&&name!==CACHE).map(name=>caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  if(IS_LOCAL_DEV){event.respondWith(fetch(event.request));return;}
  if(new URL(event.request.url).origin!==self.location.origin)return;
  if(event.request.mode==='navigate'){
    event.respondWith(fetch(event.request).then(async response=>{
      if(response.ok){
        try{const copy=response.clone();const cache=await caches.open(CACHE);await cache.put('/',copy)}catch{}
      }
      return response;
    }).catch(()=>caches.match('/')));
    return;
  }
  if(new URL(event.request.url).pathname.startsWith('/assets/')||new URL(event.request.url).pathname.startsWith('/images/')){
    event.respondWith(caches.match(event.request).then(async cached=>{
      if(cached)return cached;
      const response=await fetch(event.request);
      if(response.ok){
        try{const copy=response.clone();const cache=await caches.open(CACHE);await cache.put(event.request,copy)}catch{}
      }
      return response;
    }));
  }
});
