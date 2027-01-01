// Lets the app open without the server. The newest version is always tried
// first, and the copy kept here is used when nothing answers. Data is never
// kept here. FILES and VERSION are filled in by the build, see vite.config.ts.
const FILES = __FILES__;
const CACHE = "okt-__VERSION__";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  // A page that is still open may need the files of the version before, so the latest of the others stays. They are listed oldest first.
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith("okt-") && name !== CACHE).slice(0, -1).map((name) => caches.delete(name)))));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin || pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (FILES.includes(pathname) || pathname.startsWith("/assets/")) event.respondWith(keptFile(pathname).then((kept) => kept ?? fetch(request)));
});

const keptFile = async (pathname) => (await (await caches.open(CACHE)).match(pathname)) ?? caches.match(pathname);

/** A sleeping computer does not answer at all, so do not wait long for it. */
async function page(request) {
  const kept = await keptFile("/");
  try {
    const answer = await fetch(request, { cache: "no-cache", ...(kept && { signal: AbortSignal.timeout(3000) }) });
    // A proxy in front, such as Tailscale, answers for a server that is off.
    return kept && [502, 503, 504].includes(answer.status) ? kept : answer;
  } catch (e) {
    if (kept) return kept;
    throw e;
  }
}
