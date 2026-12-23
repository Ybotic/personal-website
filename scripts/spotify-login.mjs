// Logs in to Spotify once and saves SPOTIFY_REFRESH_TOKEN to .env.local.
// Run again every 6 months, when Spotify expires the login:
//   node scripts/spotify-login.mjs
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const ENV = new URL('../.env.local', import.meta.url);
const REDIRECT = 'http://127.0.0.1:8888/callback';

let env;
try { env = readFileSync(ENV, 'utf8'); } catch {
  console.error('No .env.local found. Run: cp .env.example .env.local, then fill in the ID and secret.');
  process.exit(1);
}
const read = (key) => env.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1].trim().replace(/^(["'])(.*)\1$/, '$2');
const id = read('SPOTIFY_CLIENT_ID');
const secret = read('SPOTIFY_CLIENT_SECRET');
if (!id || !secret) {
  console.error('Fill in SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in .env.local first.');
  process.exit(1);
}

const state = randomBytes(16).toString('hex');
const server = createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  if (url.pathname !== '/callback') return res.writeHead(404).end();
  if (url.searchParams.get('state') !== state) return res.writeHead(400).end('Wrong state, try again.');

  const finish = (message, code) => {
    res.end(message);
    console.log(message);
    server.close();
    server.closeAllConnections();
    process.exitCode = code;
  };
  const code = url.searchParams.get('code');
  if (!code) return finish(`Spotify said: ${url.searchParams.get('error')}`, 1);

  try {
    const reply = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT }),
    });
    const data = await reply.json();
    if (!data.refresh_token) return finish(`Login failed: ${data.error_description ?? data.error}`, 1);

    const line = `SPOTIFY_REFRESH_TOKEN=${data.refresh_token}`;
    const next = /^SPOTIFY_REFRESH_TOKEN=.*$/m.test(env)
      ? env.replace(/^SPOTIFY_REFRESH_TOKEN=.*$/m, () => line)
      : `${env.trimEnd()}\n${line}\n`;
    writeFileSync(ENV, next, { mode: 0o600 });
    finish('Done! The login is saved in .env.local. You can close this tab.', 0);
  } catch (err) {
    finish(`Login failed: ${err.message}`, 1);
  }
});

server.listen(8888, '127.0.0.1', () => {
  console.log('Open this link and approve:\n\nhttps://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: id, response_type: 'code', redirect_uri: REDIRECT, state,
    scope: 'user-read-currently-playing user-read-recently-played',
  }) + '\n');
});
