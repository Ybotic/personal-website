// GET /api/now-playing -> the song playing on Spotify, or the last one played.
// Runs on the server so the Spotify keys never reach the browser: worker/index.mjs
// calls nowPlaying() on Cloudflare, and the handler at the end is for Vercel.
// Needs SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET and SPOTIFY_REFRESH_TOKEN.

const API = 'https://api.spotify.com/v1/me/player';
let token = null; // reused while the function stays warm
let tokenExpires = 0;

async function accessToken() {
  if (token && Date.now() < tokenExpires) return token;
  const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret, SPOTIFY_REFRESH_TOKEN: refresh } = process.env;
  if (!id || !secret || !refresh) throw new Error('Spotify environment variables are missing');

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const hint = data.error === 'invalid_grant' ? ' (login expired: run scripts/spotify-login.mjs again)' : '';
    throw new Error(`Spotify token request failed: ${res.status} ${data.error ?? ''}${hint}`);
  }
  token = data.access_token;
  tokenExpires = Date.now() + (data.expires_in - 60) * 1000;
  return token;
}

async function get(path) {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  if (res.status === 204) return null; // nothing playing
  if (!res.ok) {
    if (res.status === 401) token = null;
    throw new Error(`Spotify ${path} failed: ${res.status}`);
  }
  return res.json();
}

const tidy = (track, playing) => ({
  playing,
  title: track.name.replace(/(\S)\s+\[.*\]$/, '$1'), // drops a long "[Music from ...]"
  artist: track.artists.map((a) => a.name).join(', '),
  url: track.external_urls.spotify,
  art: track.album.images.at(-2)?.url ?? track.album.images[0]?.url ?? null, // the ~300px one
  track: { // what site/js/preview.js needs to find a 30-second clip
    id: track.id,
    name: track.name,
    artists: track.artists.map(({ name }) => ({ name })),
    duration_ms: track.duration_ms,
    explicit: track.explicit,
  },
});

export async function nowPlaying() {
  const now = await get('/currently-playing');
  if (now?.is_playing && now.item?.type === 'track') return tidy(now.item, true);
  const recent = await get('/recently-played?limit=1');
  return recent?.items?.[0] ? tidy(recent.items[0].track, false) : null;
}

export default async function handler(req, res) {
  try {
    const song = await nowPlaying();
    // Vercel's cache answers most visits, so traffic can't hit Spotify's rate limit
    // (the browser itself must not cache, or it would show the previous song).
    res.setHeader('Vercel-CDN-Cache-Control', 'max-age=30');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(song);
  } catch (err) {
    console.error(err.message);
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: 'Spotify is unavailable' });
  }
}
