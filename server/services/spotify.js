import crypto from 'node:crypto';
import { config } from '../config.js';
import { normalizeSongKey } from './aggregator.js';
import { updateSession } from '../middleware/auth.js';

const ACCOUNTS_BASE = 'https://accounts.spotify.com';
const API_BASE = 'https://api.spotify.com/v1';

const SCOPES = ['playlist-modify-public', 'playlist-modify-private', 'user-read-private'].join(' ');

export function ensureSpotifyConfigured() {
  if (!config.spotifyClientId || !config.spotifyClientSecret) {
    const err = new Error(
      'Spotify credentials are not configured. Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in your environment.'
    );
    err.status = 503;
    err.code = 'SPOTIFY_NOT_CONFIGURED';
    throw err;
  }
}

export function buildAuthorizeUrl() {
  ensureSpotifyConfigured();
  const state = crypto.randomBytes(16).toString('hex');
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.spotifyClientId,
    scope: SCOPES,
    redirect_uri: config.redirectUri,
    state,
    show_dialog: 'false',
  });
  return {
    url: `${ACCOUNTS_BASE}/authorize?${params.toString()}`,
    state,
  };
}

function getBasicAuthHeader() {
  const credentials = Buffer.from(`${config.spotifyClientId}:${config.spotifyClientSecret}`).toString(
    'base64'
  );
  return `Basic ${credentials}`;
}

export async function exchangeCodeForTokens(code) {
  ensureSpotifyConfigured();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.redirectUri,
  });

  const response = await fetch(`${ACCOUNTS_BASE}/api/token`, {
    method: 'POST',
    headers: {
      Authorization: getBasicAuthHeader(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Spotify token exchange failed (${response.status}): ${text}`);
  }

  const data = await response.json();
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
    scope: data.scope,
  };
}

async function refreshAccessToken(session) {
  if (!session.refreshToken) {
    throw new Error('Missing Spotify refresh token. Please sign in again.');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
  });

  const response = await fetch(`${ACCOUNTS_BASE}/api/token`, {
    method: 'POST',
    headers: {
      Authorization: getBasicAuthHeader(),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Failed to refresh Spotify token (${response.status}): ${text}`);
  }

  const data = await response.json();
  const patch = {
    accessToken: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
    ...(data.refresh_token ? { refreshToken: data.refresh_token } : {}),
  };

  updateSession(session.id, patch);
  return patch.accessToken;
}

async function getValidAccessToken(session) {
  if (!session) {
    const err = new Error('Please connect your Spotify account first.');
    err.status = 401;
    throw err;
  }
  if (session.accessToken && session.expiresAt && Date.now() < session.expiresAt) {
    return session.accessToken;
  }
  return refreshAccessToken(session);
}

async function spotifyFetch(session, path, options = {}, retries = 2) {
  const token = await getValidAccessToken(session);
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (response.status === 429 && retries > 0) {
    const retryAfterSec = Number(response.headers.get('Retry-After') || '1');
    const waitMs = Math.min(Math.max(retryAfterSec, 1), 5) * 1000;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return spotifyFetch(session, path, options, retries - 1);
  }

  if (response.status === 401) {
    const err = new Error('Your Spotify session expired. Please sign in again.');
    err.status = 401;
    throw err;
  }

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    const err = new Error(`Spotify API error (${response.status}): ${errBody || response.statusText}`);
    err.status = response.status;
    console.error(`[Spotify ${options.method || 'GET'} ${path}] ${response.status}`, errBody);
    throw err;
  }

  if (response.status === 204) return null;
  return response.json();
}

export async function getCurrentUser(session) {
  return spotifyFetch(session, '/me');
}

function scoreTrackCandidate(item, songTitle, targetArtist) {
  const normQueryTitle = normalizeSongKey(songTitle);
  const normItemTitle = normalizeSongKey(item.name);
  const normTargetArtist = normalizeSongKey(targetArtist);

  let score = 0;

  if (normItemTitle === normQueryTitle) {
    score += 50;
  } else if (normItemTitle.startsWith(normQueryTitle) || normQueryTitle.startsWith(normItemTitle)) {
    score += 25;
  } else if (normItemTitle.includes(normQueryTitle)) {
    score += 15;
  }

  const artistNames = (item.artists || []).map((a) => normalizeSongKey(a.name));
  if (artistNames.some((name) => name === normTargetArtist)) {
    score += 40;
  } else if (
    artistNames.some((name) => name.includes(normTargetArtist) || normTargetArtist.includes(name))
  ) {
    score += 20;
  }

  // Slight preference for popular studio versions over obscure live/karaoke recordings
  const lowerName = item.name.toLowerCase();
  if (lowerName.includes('karaoke') || lowerName.includes('tribute')) {
    score -= 40;
  }
  if (lowerName.includes('live at') || lowerName.includes(' - live')) {
    score -= 8;
  }
  score += Math.min(10, (item.popularity || 0) / 10);

  return score;
}

async function searchSingleTrack(session, track, mainArtist) {
  const preferredArtist = track.coverArtist || mainArtist;
  const queries = [
    { q: `track:${track.name} artist:${preferredArtist}`, targetArtist: preferredArtist },
  ];

  // If cover, also try main artist in case they released a studio cover
  if (track.coverArtist) {
    queries.push({ q: `track:${track.name} artist:${mainArtist}`, targetArtist: mainArtist });
  }

  // Fallback loose query without field filters
  queries.push({ q: `${track.name} ${preferredArtist}`, targetArtist: preferredArtist });

  for (const attempt of queries) {
    const params = new URLSearchParams({
      q: attempt.q,
      type: 'track',
      limit: '5',
    });

    const data = await spotifyFetch(session, `/search?${params.toString()}`);
    const items = data?.tracks?.items || [];
    if (items.length === 0) continue;

    let bestItem = items[0];
    let bestScore = scoreTrackCandidate(bestItem, track.name, attempt.targetArtist);

    for (let i = 1; i < items.length; i += 1) {
      const score = scoreTrackCandidate(items[i], track.name, attempt.targetArtist);
      if (score > bestScore) {
        bestScore = score;
        bestItem = items[i];
      }
    }

    if (bestScore >= 15) {
      return {
        matched: true,
        setlistName: track.name,
        uri: bestItem.uri,
        spotifyId: bestItem.id,
        spotifyName: bestItem.name,
        spotifyArtists: (bestItem.artists || []).map((a) => a.name).join(', '),
        albumImage: bestItem.album?.images?.[bestItem.album.images.length - 1]?.url || null,
        spotifyUrl: bestItem.external_urls?.spotify || null,
      };
    }
  }

  return {
    matched: false,
    setlistName: track.name,
    reason: 'No matching track found on Spotify',
  };
}

async function runWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await fn(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function createSetlistPlaylist(
  session,
  { artistName, playlistName, description, isPublic, tracks }
) {
  // 1. Match tracks on Spotify with gentle concurrency
  const matchResults = await runWithConcurrency(tracks, 4, (track) =>
    searchSingleTrack(session, track, artistName)
  );

  const matchedTracks = matchResults.filter((r) => r.matched);
  const unmatchedTracks = matchResults.filter((r) => !r.matched);

  // Deduplicate Spotify URIs while preserving order
  const uniqueUris = [];
  const seenUris = new Set();
  for (const item of matchedTracks) {
    if (!seenUris.has(item.uri)) {
      seenUris.add(item.uri);
      uniqueUris.push(item.uri);
    }
  }

  if (uniqueUris.length === 0) {
    const err = new Error('Could not match any of the selected songs on Spotify.');
    err.status = 404;
    throw err;
  }

  // 2. Create the playlist (Spotify's current /me/playlists endpoint)
  const playlist = await spotifyFetch(session, '/me/playlists', {
    method: 'POST',
    body: JSON.stringify({
      name: playlistName || `${artistName} — Recent Setlist`,
      description:
        description ||
        `Built from ${artistName}'s last 5 shows on setlist.fm using Setlist to Spotify.`,
      public: Boolean(isPublic),
    }),
  });

  // 3. Add tracks in chunks of 100 using the current /playlists/{id}/items endpoint
  for (let i = 0; i < uniqueUris.length; i += 100) {
    const chunk = uniqueUris.slice(i, i + 100);
    await spotifyFetch(session, `/playlists/${encodeURIComponent(playlist.id)}/items`, {
      method: 'POST',
      body: JSON.stringify({ uris: chunk }),
    });
  }

  return {
    playlist: {
      id: playlist.id,
      name: playlist.name,
      url: playlist.external_urls?.spotify || `https://open.spotify.com/playlist/${playlist.id}`,
      isPublic: Boolean(isPublic),
    },
    stats: {
      requested: tracks.length,
      added: uniqueUris.length,
      unmatched: unmatchedTracks.length,
    },
    unmatchedTracks,
    matchedTracks,
  };
}
