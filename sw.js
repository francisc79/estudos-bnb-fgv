const CACHE = "estudos-bnb-fgv-v38";
const ASSETS = [
  ".", "index.html", "styles.css", "app.js", "data.js", "manifest.webmanifest",
  "assets/microfone-rgb.webp",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/icon.svg",
  "podcasts/ep1-sfn-bnb-fne.mp3?v=34",
  "podcasts/ep2-credito-garantias.mp3?v=34",
  "podcasts/ep3-servicos-pix.mp3?v=34",
  "podcasts/ep4-atualidades-lgpd-etica.mp3?v=34",
  "podcasts/ep5-portugues-fgv.mp3?v=34",
  "podcasts/ep6-matematica-logica.mp3?v=34",
  "podcasts/ep7-ti-digital.mp3?v=34"
];
self.addEventListener("install", e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate", e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch", e=>{
  if(e.request.method!=="GET") return;
  const url = new URL(e.request.url);
  if(url.origin !== self.location.origin) return; // YouTube/miniaturas: rede direta, sem cache
  // Código e manifest: rede primeiro, para a atualização valer na hora
  // (cache antigo já escondeu correção nova). Offline cai para o cache.
  const isCode = e.request.mode === "navigate"
    || /\.(?:html|js|css|webmanifest)$/.test(url.pathname)
    || url.pathname.endsWith("/");
  if(isCode){
    e.respondWith(
      fetch(e.request).then(res=>{
        if(res.ok){ const copy=res.clone(); caches.open(CACHE).then(c=>c.put(e.request,copy)); }
        return res;
      }).catch(()=>caches.match(e.request, {ignoreSearch:true}))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, {ignoreSearch:true}).then(cached=>{
      const network = fetch(e.request).then(res=>{
        if(res.ok){ const copy=res.clone(); caches.open(CACHE).then(c=>c.put(e.request,copy)); }
        return res;
      }).catch(()=>cached);
      return cached || network;
    })
  );
});
