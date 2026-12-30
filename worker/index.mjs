// The site on Cloudflare Workers. Files in site/ are served as they are; this
// handles the rest: redirects, /api/now-playing and /trials (see wrangler.jsonc).
// vercel.json does the same job on Vercel, which is kept as a backup.

import { nowPlaying } from '../api/now-playing.mjs';

const TRIALS = 'https://trials-site.vercel.app';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { hostname, pathname } = url;

    // http -> https, then ybot.wf -> www.ybot.wf
    if (hostname === 'ybot.wf' || hostname === 'www.ybot.wf') {
      if (url.protocol === 'http:') {
        url.protocol = 'https:';
        return Response.redirect(url, 308);
      }
      if (hostname === 'ybot.wf') {
        url.hostname = 'www.ybot.wf';
        return Response.redirect(url, 308);
      }
    }

    if (pathname === '/api/now-playing') return song(url, ctx);

    if (pathname === '/trials' || pathname.startsWith('/trials/')) {
      const target = new URL(TRIALS + (pathname === '/trials/' ? '/trials' : pathname) + url.search);
      return fetch(new Request(target, request));
    }

    if (pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));

    const res = await env.ASSETS.fetch(request);
    return res.status === 404 ? new Response('The page could not be found\n', { status: 404 }) : res;
  },
};

// Cloudflare's cache answers most visits, so traffic can't hit Spotify's rate limit
// (the browser itself must not cache, or it would show the previous song).
async function song(url, ctx) {
  const cache = caches.default;
  const key = new URL('/api/now-playing', url).href;
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers });

  try {
    const body = JSON.stringify(await nowPlaying());
    ctx.waitUntil(cache.put(key, new Response(body, { headers: { ...headers, 'Cache-Control': 'max-age=30' } })));
    return new Response(body, { headers });
  } catch (err) {
    console.error(err.message);
    return Response.json({ error: 'Spotify is unavailable' }, { status: 502, headers });
  }
}
