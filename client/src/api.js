async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    error.code = data.code;
    throw error;
  }
  return data;
}

export function fetchSetupStatus() {
  return requestJson('/api/config/status');
}

export function fetchAuthMe() {
  return requestJson('/api/auth/me');
}

export function logoutSpotify() {
  return requestJson('/api/auth/logout', { method: 'POST' });
}

export function searchArtists(query, signal) {
  const params = new URLSearchParams({ q: query });
  return requestJson(`/api/artists/search?${params.toString()}`, { signal });
}

export function fetchArtistSetlists(mbid) {
  return requestJson(`/api/artists/${encodeURIComponent(mbid)}/setlists`);
}

export function createPlaylist(payload) {
  return requestJson('/api/playlists', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchUserPlaylists() {
  return requestJson('/api/playlists');
}

export function searchFestivalLineup(query) {
  return requestJson('/api/festivals/search', {
    method: 'POST',
    body: JSON.stringify({ query }),
  });
}

export function parseLineupText(text) {
  return requestJson('/api/festivals/parse', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function identifyFestivalArtists(artists) {
  return requestJson('/api/festivals/identify', {
    method: 'POST',
    body: JSON.stringify({ artists }),
  });
}

export async function buildFestivalPlaylistStream(payload, onEvent) {
  const response = await fetch('/api/festivals/playlist', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';

    for (const chunk of chunks) {
      const lines = chunk.split('\n');
      let eventType = 'message';
      let dataLine = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine);
        onEvent(eventType, parsed);
      } catch {
        // Ignore malformed SSE chunks
      }
    }
  }
}
