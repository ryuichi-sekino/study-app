// =========================================================
// サービスワーカー：画面の表示を速くするためのキャッシュ
//  - 画像・フォント・Firebaseの部品：端末に保存して即表示（変わらないファイル）
//  - HTML / CSS / JS：最新を取りに行き、通信が遅い・圏外のときは保存分を表示
//  ※ ログインや学習記録の通信（Firebase）には関与しません
// =========================================================
const VERSION = "v2";
const STATIC = `static-${VERSION}`;
const PAGES = `pages-${VERSION}`;

const PRECACHE = [
  "./", "index.html", "home.html", "setup.html", "card.html", "quiz.html", "result.html",
  "my.html", "deck.html", "css/style.css", "manifest.json", "icons/icon-192.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.addAll(PRECACHE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => ![STATIC, PAGES].includes(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isStaticAsset = (url) =>
  /\.(webp|png|jpg|jpeg|svg|woff2?)$/i.test(url.pathname) ||
  url.hostname === "fonts.gstatic.com" ||
  url.hostname === "fonts.googleapis.com" ||
  (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/"));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // 変わらないファイル：保存分を即返す（なければ取得して保存）
  if (isStaticAsset(url)) {
    e.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === "opaque") cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  // 自分のサイトのHTML/CSS/JS：最新優先。1.5秒待っても返らなければ保存分
  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(PAGES);
      const network = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      });
      const cached = await cache.match(req, { ignoreSearch: true });
      if (!cached) return network;
      const timeout = new Promise((r) => setTimeout(() => r(cached), 1500));
      return Promise.race([network.catch(() => cached), timeout]);
    })());
  }
});
