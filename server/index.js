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
import {
  getRecentSetlists,
  resolveArtistAndSetlists,
  searchArtists,
} from './services/setlistfm.js';
import { aggregateSetlists } from './services/aggregator.js';
import {
  classifyFestivalArtists,
  parseLineupText,
  searchFestivalLineup,
} from './services/gemini.js';
import {
  appendTracksToPlaylist,
  buildAuthorizeUrl,
  createEmptyPlaylist,
  createSetlistPlaylist,
  exchangeCodeForTokens,
  getCurrentUser,
  getPlaylistExistingUris,
  listUserPlaylists,
  matchArtistSetlistTracks,
  searchArtistFallbackTracks,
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
app.get('/api/playlists', async (req, res, next) => {
  try {
    const session = getSession(req);
    if (!session) {
      return res.status(401).json({ error: 'Please connect your Spotify account first.' });
    }
    const playlists = await listUserPlaylists(session);
    return res.json({ playlists });
  } catch (err) {
    return next(err);
  }
});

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

// --- Festival Mode APIs ---
app.post('/api/festivals/search', async (req, res, next) => {
  try {
    const query = String(req.body?.query || '').trim();
    const result = await searchFestivalLineup(query);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

app.post('/api/festivals/parse', (req, res) => {
  const text = String(req.body?.text || '');
  const artists = parseLineupText(text);
  return res.json({ artists });
});

app.post('/api/festivals/identify', async (req, res, next) => {
  try {
    const artists = Array.isArray(req.body?.artists) ? req.body.artists : [];
    const result = await classifyFestivalArtists(artists);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

app.post('/api/festivals/playlist', async (req, res) => {
  const session = getSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Please connect your Spotify account first.' });
  }

  const {
    mode = 'new',
    existingPlaylistId = '',
    playlistName = '',
    description = '',
    isPublic = true,
    orderMode = 'interleaved',
    artists = [],
    excludeTapes = true,
    excludeCovers = false,
  } = req.body || {};

  if (!Array.isArray(artists) || artists.length === 0) {
    return res.status(400).json({ error: 'Please select at least one artist.' });
  }

  if (mode === 'existing' && !existingPlaylistId) {
    return res.status(400).json({ error: 'Please choose an existing Spotify playlist to update.' });
  }

  const cleanArtists = artists
    .slice(0, 60)
    .map((a) => ({
      name: String(a?.name || '').trim(),
      songCount: Math.min(Math.max(Number(a?.songCount) || 5, 1), 15),
    }))
    .filter((a) => a.name.length > 0);

  if (cleanArtists.length === 0) {
    return res.status(400).json({ error: 'Please select at least one valid artist.' });
  }

  // Stream live progress via Server-Sent Events (SSE)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const sendEvent = (event, payload) => {
    if (clientClosed || res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    let existingUris = new Set();
    let targetPlaylist = null;

    if (mode === 'existing') {
      sendEvent('progress', {
        phase: 'existing',
        current: 0,
        total: cleanArtists.length,
        message: 'Reading existing tracks from your Spotify playlist…',
      });
      existingUris = await getPlaylistExistingUris(session, existingPlaylistId);
      targetPlaylist = {
        id: existingPlaylistId,
        name: playlistName || 'Updated Festival Playlist',
        url: `https://open.spotify.com/playlist/${existingPlaylistId}`,
        isPublic: Boolean(isPublic),
      };
    }

    const perArtistBuckets = [];
    const artistSummary = [];

    for (let i = 0; i < cleanArtists.length; i += 1) {
      if (clientClosed) return;
      const artist = cleanArtists[i];

      sendEvent('progress', {
        phase: 'artist',
        current: i + 1,
        total: cleanArtists.length,
        artistName: artist.name,
        message: `Fetching ${i + 1} of ${cleanArtists.length}: ${artist.name}…`,
      });

      const resolved = await resolveArtistAndSetlists(artist.name, { limit: 5 });
      let matched = [];
      let source = 'setlist';
      let note = '';

      if (resolved.matched && resolved.aggregated?.tracks?.length > 0) {
        const filtered = resolved.aggregated.tracks.filter((track) => {
          if (excludeTapes && track.isTape) return false;
          if (excludeCovers && track.coverArtist) return false;
          return true;
        });

        // Sort by most played across last 5 shows so top N picks their core hits
        const byMostPlayed = [...filtered].sort((a, b) => {
          if (b.count !== a.count) return b.count - a.count;
          if (a.avgPosition !== b.avgPosition) return a.avgPosition - b.avgPosition;
          return a.name.localeCompare(b.name);
        });

        const matchRes = await matchArtistSetlistTracks(
          session,
          resolved.artist?.name || artist.name,
          byMostPlayed,
          artist.songCount
        );
        matched = matchRes.matched;
      }

      // Auto-fallback to Spotify search tracks if no setlists or 0 matched songs
      if (matched.length === 0) {
        source = 'spotify_fallback';
        note = resolved.reason || 'No setlists found';
        try {
          matched = await searchArtistFallbackTracks(
            session,
            artist.name,
            Math.min(artist.songCount, 5)
          );
        } catch (fallbackErr) {
          note = fallbackErr.message || 'Spotify fallback failed';
        }
      }

      if (matched.length === 0) {
        source = 'none';
      }

      perArtistBuckets.push(matched);
      artistSummary.push({
        name: resolved.artist?.name || artist.name,
        requested: artist.songCount,
        found: matched.length,
        source,
        note,
      });
    }

    // Arrange tracks according to chosen order mode
    const ordered = [];
    if (orderMode === 'interleaved') {
      const maxLen = Math.max(0, ...perArtistBuckets.map((b) => b.length));
      for (let round = 0; round < maxLen; round += 1) {
        for (const bucket of perArtistBuckets) {
          if (bucket[round]) ordered.push(bucket[round]);
        }
      }
    } else {
      for (const bucket of perArtistBuckets) {
        ordered.push(...bucket);
      }
    }

    // Deduplicate against itself and existing playlist URIs
    const seen = new Set(existingUris);
    const urisToAdd = [];
    let skippedDuplicates = 0;

    for (const track of ordered) {
      if (!track?.uri) continue;
      if (seen.has(track.uri)) {
        skippedDuplicates += 1;
        continue;
      }
      seen.add(track.uri);
      urisToAdd.push(track.uri);
    }

    if (mode === 'new') {
      if (urisToAdd.length === 0) {
        sendEvent('error', { error: 'Could not find any playable Spotify tracks for the selected artists.' });
        res.end();
        return;
      }
      sendEvent('progress', {
        phase: 'saving',
        current: cleanArtists.length,
        total: cleanArtists.length,
        message: `Creating playlist and adding ${urisToAdd.length} songs…`,
      });
      targetPlaylist = await createEmptyPlaylist(session, {
        playlistName: playlistName.trim() || 'Festival Mix — Setlist to Spotify',
        description:
          description.trim() ||
          `Festival playlist (${cleanArtists.length} artists) built from recent setlist.fm shows + Spotify fallbacks.`,
        isPublic,
      });
    } else {
      sendEvent('progress', {
        phase: 'saving',
        current: cleanArtists.length,
        total: cleanArtists.length,
        message:
          urisToAdd.length > 0
            ? `Adding ${urisToAdd.length} new songs to your playlist…`
            : 'All matching songs are already in this playlist!',
      });
    }

    if (urisToAdd.length > 0) {
      await appendTracksToPlaylist(session, targetPlaylist.id, urisToAdd);
    }

    sendEvent('done', {
      playlist: targetPlaylist,
      stats: {
        mode,
        artistsProcessed: cleanArtists.length,
        added: urisToAdd.length,
        skippedDuplicates,
        setlistArtists: artistSummary.filter((a) => a.source === 'setlist').length,
        fallbackArtists: artistSummary.filter((a) => a.source === 'spotify_fallback').length,
        missingArtists: artistSummary.filter((a) => a.source === 'none').length,
      },
      artistSummary,
    });
    res.end();
  } catch (err) {
    console.error('[Festival playlist SSE error]', err);
    sendEvent('error', { error: err.message || 'Failed to build festival playlist.' });
    res.end();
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
