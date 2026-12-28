// Finds a 30-second clip of a Spotify track. Spotify stopped giving these out,
// so this looks the song up in Apple's public search, which needs no key.
// (The underscore keeps Vercel from serving this file as its own endpoint.)

const found = new Map(); // track id -> clip, reused while the function stays warm

const plain = (text) => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
// "Dreamers [Music from ...]", "Hall of Fame (feat. ...)", "Song - 2011 Remaster" -> the bare title
const bare = (title) => title.replace(/(.)\s*[([].*$/, '$1').replace(/\s+-\s.*$/, '').trim();

function matches(result, track) {
  const by = plain(result.artistName);
  return plain(bare(result.trackName)) === plain(bare(track.name))
    && track.artists.some((a) => by.includes(plain(a.name)) || plain(a.name).includes(by))
    && Math.abs(result.trackTimeMillis - track.duration_ms) < 4000; // not a remix or a live take
}

export async function previewOf(track) {
  if (found.has(track.id)) return found.get(track.id);
  try {
    const res = await fetch('https://itunes.apple.com/search?' + new URLSearchParams({
      term: `${bare(track.name)} ${track.artists[0].name}`, entity: 'song', limit: 25,
    }), { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return null;
    const hits = (await res.json()).results.filter((r) => r.previewUrl && matches(r, track));
    const wanted = track.explicit ? 'explicit' : 'notExplicit';
    const hit = hits.find((r) => r.trackExplicitness === wanted) ?? hits.find((r) => r.trackExplicitness !== 'explicit') ?? null;
    const clip = hit?.previewUrl ?? null;
    if (found.size > 200) found.clear();
    found.set(track.id, clip);
    return clip;
  } catch {
    return null; // the widget works without a clip
  }
}
