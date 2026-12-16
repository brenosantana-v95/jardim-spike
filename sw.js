/* Service worker do spike: só a casca. Respostas da API nunca passam por aqui (são POST para outra origem). */
var VERSAO = "v3";
var CACHE = "jt-spike-casca-" + VERSAO;
var CASCA = [
  "./", "index.html", "estilo.css", "config.js", "app.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"
];

self.addEventListener("install", function (e) {
  /* Sem skipWaiting aqui: a página mostra "Nova versão disponível" e o usuário decide. */
  /* cache:"reload" fura o cache HTTP do GitHub Pages (max-age=600), senão a versão nova guardaria arquivos velhos. */
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(CASCA.map(function (u) { return new Request(u, { cache: "reload" }); }));
  }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (nomes) {
    return Promise.all(nomes.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("message", function (e) {
  if (!e.data) return;
  if (e.data.tipo === "pular") self.skipWaiting();
  if (e.data.tipo === "versao" && e.source) e.source.postMessage({ tipo: "versao", versao: VERSAO });
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;
  /* Navegação com #id_token (plano B) cai aqui também: serve a casca do cache. */
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || fetch(req); }));
});
