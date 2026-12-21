import { config } from '../config.js';
import { aggregateSetlists, normalizeSongKey } from './aggregator.js';

const BASE_URL = 'https://api.setlist.fm/rest/1.0';
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours (setlists rarely change minute-to-minute)
const MIN_REQUEST_INTERVAL_MS = 650; // polite throttling to avoid setlist.fm 429 limits

const cache = new Map();
let requestChain = Promise.resolve();
let lastRequestAt = 0;

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key, data) {
  if (cache.size > 500) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(key, { data, timestamp: Date.now() });
}

function scheduleRequest(fn) {
  const run = async () => {
    const elapsed = Date.now() - lastRequestAt;
    if (elapsed < MIN_REQUEST_INTERVAL_MS) {
      await new Promise((resolve) => setTimeout(resolve, MIN_REQUEST_INTERVAL_MS - elapsed));
    }
    lastRequestAt = Date.now();
    return fn();
  };

  const result = requestChain.then(run, run);
  requestChain = result.catch(() => {});
  return result;
}

async function setlistFetch(path, retries = 2) {
  if (!config.setlistFmApiKey) {
    const err = new Error(
      'SETLIST_FM_API_KEY is not configured. Add it to your .env file (or host environment variables).'
    );
    err.status = 503;
    err.code = 'SETLIST_FM_NOT_CONFIGURED';
    throw err;
  }

  const cached = getCached(path);
  if (cached !== null) return cached;

  const url = `${BASE_URL}${path}`;
  const response = await scheduleRequest(() =>
    fetch(url, {
      headers: {
        'x-api-key': config.setlistFmApiKey,
        Accept: 'application/json',
        'User-Agent': 'SetlistToSpotify/1.0',
      },
      signal: AbortSignal.timeout(15000),
    })
  );

  if (response.status === 404) {
    return null;
  }

  if (response.status === 429) {
    if (retries > 0) {
      const waitMs = (3 - retries) * 1800;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return setlistFetch(path, retries - 1);
    }
    const err = new Error('setlist.fm rate limit reached. Please wait a few seconds and try again.');
    err.status = 429;
    throw err;
  }

  if (response.status === 401 || response.status === 403) {
    const err = new Error('setlist.fm rejected the API key. Double-check SETLIST_FM_API_KEY.');
    err.status = 502;
    throw err;
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const err = new Error(`setlist.fm API error (${response.status}): ${text || response.statusText}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  setCached(path, data);
  return data;
}

export async function searchArtists(query) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const params = new URLSearchParams({
    artistName: trimmed,
    p: '1',
    sort: 'relevance',
  });

  const data = await setlistFetch(`/search/artists?${params.toString()}`);
  if (!data || !Array.isArray(data.artist)) return [];

  return data.artist.slice(0, 12).map((artist) => ({
    mbid: artist.mbid,
    name: artist.name,
    disambiguation: artist.disambiguation || '',
    url: artist.url || '',
  }));
}

function formatEventDate(eventDate) {
  // setlist.fm returns DD-MM-YYYY
  if (!eventDate || typeof eventDate !== 'string') return '';
  const parts = eventDate.split('-');
  if (parts.length !== 3) return eventDate;
  const [day, month, year] = parts;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (Number.isNaN(date.getTime())) return eventDate;
  return date.toISOString().slice(0, 10);
}

function flattenSetlistSongs(setlist) {
  const sets = setlist?.sets?.set;
  if (!Array.isArray(sets)) return [];

  const songs = [];
  for (const set of sets) {
    const isEncore = Boolean(set.encore);
    const setName = set.name || (isEncore ? `Encore${set.encore > 1 ? ` ${set.encore}` : ''}` : 'Main Set');
    if (!Array.isArray(set.song)) continue;

    for (const song of set.song) {
      const name = String(song?.name || '').trim();
      if (!name) continue;
      songs.push({
        name,
        tape: Boolean(song.tape),
        cover: song.cover
          ? {
              name: song.cover.name,
              mbid: song.cover.mbid || null,
            }
          : null,
        info: song.info || '',
        isEncore,
        setName,
      });
    }
  }
  return songs;
}

export async function getRecentSetlists(mbid, limit = 5) {
  if (!mbid) {
    const err = new Error('Artist MBID is required.');
    err.status = 400;
    throw err;
  }

  const collected = [];
  let artistInfo = null;

  // Check up to 3 pages to find `limit` non-empty setlists (skips upcoming/blank shows)
  for (let page = 1; page <= 3 && collected.length < limit; page += 1) {
    const data = await setlistFetch(`/artist/${encodeURIComponent(mbid)}/setlists?p=${page}`);
    if (!data || !Array.isArray(data.setlist) || data.setlist.length === 0) {
      break;
    }

    for (const raw of data.setlist) {
      if (!artistInfo && raw.artist) {
        artistInfo = {
          mbid: raw.artist.mbid,
          name: raw.artist.name,
          disambiguation: raw.artist.disambiguation || '',
          url: raw.artist.url || '',
        };
      }

      const songs = flattenSetlistSongs(raw);
      if (songs.length === 0) continue;

      const city = raw.venue?.city || {};
      const locationParts = [city.name, city.stateCode || city.state, city.country?.name].filter(Boolean);

      collected.push({
        id: raw.id,
        eventDate: raw.eventDate || '',
        isoDate: formatEventDate(raw.eventDate),
        venue: raw.venue?.name || 'Unknown Venue',
        city: city.name || '',
        country: city.country?.name || '',
        location: locationParts.join(', '),
        tour: raw.tour?.name || '',
        url: raw.url || '',
        songs,
      });

      if (collected.length >= limit) break;
    }

    const totalPages = Math.ceil((data.total || 0) / (data.itemsPerPage || 20));
    if (page >= totalPages) break;
  }

  return {
    artist: artistInfo,
    setlists: collected,
  };
}

export async function resolveArtistAndSetlists(artistName, { limit = 5, mbid = null } = {}) {
  try {
    let targetMbid = mbid;
    let resolvedArtist = null;

    if (!targetMbid) {
      const candidates = await searchArtists(artistName);
      if (candidates.length === 0) {
        return { matched: false, artistName, reason: 'Artist not found on setlist.fm' };
      }
      const normQuery = normalizeSongKey(artistName);
      const exact = candidates.find((c) => normalizeSongKey(c.name) === normQuery);
      resolvedArtist = exact || candidates[0];
      targetMbid = resolvedArtist.mbid;
    }

    const { artist, setlists } = await getRecentSetlists(targetMbid, limit);
    if (!setlists || setlists.length === 0) {
      return {
        matched: false,
        artistName,
        artist: artist || resolvedArtist,
        reason: 'No recent setlists found on setlist.fm',
      };
    }

    const aggregated = aggregateSetlists(setlists);
    return {
      matched: true,
      artist: artist || resolvedArtist,
      setlists,
      aggregated,
    };
  } catch (err) {
    return {
      matched: false,
      artistName,
      reason: err.message || 'setlist.fm lookup failed',
    };
  }
}
