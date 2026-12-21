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
