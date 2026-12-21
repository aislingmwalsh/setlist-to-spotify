import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import { config, getSetupStatus } from './config.js';
import {
  consumeOAuthStateCookie,
  createSession,
  destroySession,
  getSession,
  setOAuthStateCookie,
  setSessionCookie,
} from './middleware/auth.js';
import { getRecentSetlists, searchArtists } from './services/setlistfm.js';
import { aggregateSetlists } from './services/aggregator.js';
import {
  buildAuthorizeUrl,
  createSetlistPlaylist,
  exchangeCodeForTokens,
  getCurrentUser,
} from './services/spotify.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser(config.sessionSecret));

// --- Health & Setup Status ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/config/status', (_req, res) => {
  res.json(getSetupStatus());
});

// --- Spotify Auth ---
app.get('/api/auth/login', (_req, res, next) => {
  try {
    const { url, state } = buildAuthorizeUrl();
    setOAuthStateCookie(res, state);
    res.redirect(url);
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/callback', async (req, res) => {
  const redirectBase = config.appUrl || '/';
  const { code, state, error } = req.query;

  if (error) {
    return res.redirect(`${redirectBase}?auth=error&reason=${encodeURIComponent(String(error))}`);
  }

  const savedState = consumeOAuthStateCookie(req, res);
  if (!state || !savedState || state !== savedState) {
    return res.redirect(`${redirectBase}?auth=error&reason=state_mismatch`);
  }

  if (!code) {
    return res.redirect(`${redirectBase}?auth=error&reason=missing_code`);
  }

  try {
    const tokens = await exchangeCodeForTokens(String(code));
    const tempSession = { ...tokens, id: null };
    const profile = await getCurrentUser(tempSession);

    const sessionId = createSession({
      ...tokens,
      user: {
        id: profile.id,
        displayName: profile.display_name || profile.id,
        avatarUrl: profile.images?.[0]?.url || null,
        product: profile.product || null,
        profileUrl: profile.external_urls?.spotify || null,
      },
    });

    setSessionCookie(res, sessionId);
    return res.redirect(`${redirectBase}?auth=success`);
  } catch (err) {
    console.error('Spotify auth callback error:', err);
    return res.redirect(
      `${redirectBase}?auth=error&reason=${encodeURIComponent('token_exchange_failed')}`
    );
  }
});

app.get('/api/auth/me', (req, res) => {
  const session = getSession(req);
  if (!session || !session.user) {
    return res.json({ authenticated: false, user: null });
  }
  return res.json({ authenticated: true, user: session.user });
});

app.post('/api/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

// --- setlist.fm API ---
app.get('/api/artists/search', async (req, res, next) => {
  try {
    const query = String(req.query.q || '').trim();
    if (query.length < 2) {
      return res.json({ artists: [] });
    }
    const artists = await searchArtists(query);
    return res.json({ artists });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/artists/:mbid/setlists', async (req, res, next) => {
  try {
    const { mbid } = req.params;
    const { artist, setlists } = await getRecentSetlists(mbid, 5);
    if (setlists.length === 0) {
      return res.status(404).json({
        error: 'No recent setlists with songs were found for this artist on setlist.fm.',
      });
    }
    const aggregated = aggregateSetlists(setlists);
    return res.json({
      artist,
      setlists,
      aggregated,
    });
  } catch (err) {
    return next(err);
  }
});

// --- Spotify Playlist Creation ---
app.post('/api/playlists', async (req, res, next) => {
  try {
    const session = getSession(req);
    if (!session) {
      return res.status(401).json({ error: 'Please connect your Spotify account first.' });
    }

    const { artistName, playlistName, description, isPublic, tracks } = req.body || {};
    if (!artistName || !Array.isArray(tracks) || tracks.length === 0) {
      return res.status(400).json({ error: 'Artist name and at least one track are required.' });
    }

    const result = await createSetlistPlaylist(session, {
      artistName: String(artistName).trim(),
      playlistName: playlistName ? String(playlistName).trim() : '',
      description: description ? String(description).trim() : '',
      isPublic: Boolean(isPublic),
      tracks: tracks.slice(0, 150),
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

// --- Static Frontend in Production ---
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// --- Error Handler ---
app.use((err, _req, res, _next) => {
  const status = Number(err.status) || 500;
  console.error(`[API Error ${status}]`, err.message);
  res.status(status).json({
    error: err.message || 'An unexpected server error occurred.',
    ...(err.code ? { code: err.code } : {}),
  });
});

app.listen(config.port, '0.0.0.0', () => {
  console.log(`Setlist to Spotify server running on port ${config.port}`);
  console.log(`  Redirect URI: ${config.redirectUri}`);
  console.log(`  setlist.fm key: ${config.setlistFmApiKey ? 'configured' : 'MISSING'}`);
  console.log(
    `  Spotify keys: ${config.spotifyClientId && config.spotifyClientSecret ? 'configured' : 'MISSING'}`
  );
});
