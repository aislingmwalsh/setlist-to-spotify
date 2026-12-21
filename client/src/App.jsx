import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, Music } from 'lucide-react';
import { fetchArtistSetlists, fetchAuthMe, fetchSetupStatus, logoutSpotify } from './api.js';
import Header from './components/Header.jsx';
import ArtistSearch from './components/ArtistSearch.jsx';
import SetlistPreview from './components/SetlistPreview.jsx';
import TrackList from './components/TrackList.jsx';
import PlaylistModal from './components/PlaylistModal.jsx';
import FestivalBuilder from './components/FestivalBuilder.jsx';

export default function App() {
  const [appMode, setAppMode] = useState('single');
  const [setupStatus, setSetupStatus] = useState(null);
  const [user, setUser] = useState(null);
  const [authNotice, setAuthNotice] = useState(null);

  const [selectedArtist, setSelectedArtist] = useState(null);
  const [setlists, setSetlists] = useState([]);
  const [allTracks, setAllTracks] = useState([]);
  const [totalShows, setTotalShows] = useState(0);
  const [loadingSetlists, setLoadingSetlists] = useState(false);
  const [error, setError] = useState('');

  // Smart Setlist filters & sorting
  const [sortMode, setSortMode] = useState('flow');
  const [minAppearances, setMinAppearances] = useState(1);
  const [excludeTapes, setExcludeTapes] = useState(true);
  const [excludeCovers, setExcludeCovers] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    fetchSetupStatus()
      .then(setSetupStatus)
      .catch(() => {});

    fetchAuthMe()
      .then((data) => setUser(data.user || null))
      .catch(() => {});

    // Handle redirect notice after Spotify OAuth
    const params = new URLSearchParams(window.location.search);
    const auth = params.get('auth');
    if (auth === 'success') {
      setAuthNotice({ type: 'success', text: 'Connected to Spotify! Ready to build playlists.' });
      window.history.replaceState({}, '', window.location.pathname);
    } else if (auth === 'error') {
      const reason = params.get('reason') || 'unknown_error';
      setAuthNotice({
        type: 'error',
        text: `Could not connect to Spotify (${reason}). Please try again.`,
      });
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  async function handleLogout() {
    await logoutSpotify().catch(() => {});
    setUser(null);
    setAuthNotice(null);
  }

  async function handleSelectArtist(artist) {
    setSelectedArtist(artist);
    setError('');
    setLoadingSetlists(true);
    setSetlists([]);
    setAllTracks([]);
    setTotalShows(0);
    setMinAppearances(1);

    try {
      const data = await fetchArtistSetlists(artist.mbid);
      const tracks = data.aggregated?.tracks || [];
      setSelectedArtist(data.artist || artist);
      setSetlists(data.setlists || []);
      setAllTracks(tracks);
      setTotalShows(data.aggregated?.totalShows || data.setlists?.length || 0);
      setSelectedKeys(new Set(tracks.map((t) => t.key)));
    } catch (err) {
      setError(err.message || 'Failed to load recent setlists for this artist.');
    } finally {
      setLoadingSetlists(false);
    }
  }

  const visibleTracks = useMemo(() => {
    const filtered = allTracks.filter((track) => {
      if (excludeTapes && track.isTape) return false;
      if (excludeCovers && track.coverArtist) return false;
      if (track.count < minAppearances) return false;
      return true;
    });

    const sorted = [...filtered];
    if (sortMode === 'frequency') {
      sorted.sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        if (a.avgPosition !== b.avgPosition) return a.avgPosition - b.avgPosition;
        return a.name.localeCompare(b.name);
      });
    } else {
      sorted.sort((a, b) => {
        if (a.isEncore !== b.isEncore) return a.isEncore ? 1 : -1;
        if (a.avgPosition !== b.avgPosition) return a.avgPosition - b.avgPosition;
        if (b.count !== a.count) return b.count - a.count;
        return a.name.localeCompare(b.name);
      });
    }
    return sorted;
  }, [allTracks, excludeTapes, excludeCovers, minAppearances, sortMode]);

  const tracksToCreate = useMemo(
    () => visibleTracks.filter((track) => selectedKeys.has(track.key)),
    [visibleTracks, selectedKeys]
  );

  function handleToggleTrack(key) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleSelectAllVisible() {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      visibleTracks.forEach((t) => next.add(t.key));
      return next;
    });
  }

  function handleClearVisible() {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      visibleTracks.forEach((t) => next.delete(t.key));
      return next;
    });
  }

  const missingConfig =
    setupStatus && (!setupStatus.setlistFmConfigured || !setupStatus.spotifyConfigured);

  return (
    <div className="app-shell">
      <Header
        user={user}
        onLogout={handleLogout}
        spotifyConfigured={setupStatus ? setupStatus.spotifyConfigured : true}
      />

      <main className="main-content">
        {missingConfig && (
          <div className="banner banner-warn" role="status">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
            <div className="banner-body">
              <strong>Setup needed before using live APIs</strong>
              <p>
                {!setupStatus.setlistFmConfigured && (
                  <>
                    Missing <code>SETLIST_FM_API_KEY</code>.{' '}
                  </>
                )}
                {!setupStatus.spotifyConfigured && (
                  <>
                    Missing <code>SPOTIFY_CLIENT_ID</code> / <code>SPOTIFY_CLIENT_SECRET</code>.{' '}
                    Spotify Redirect URI: <code>{setupStatus.redirectUri}</code>
                  </>
                )}
              </p>
            </div>
          </div>
        )}

        {authNotice && (
          <div
            className={`banner ${authNotice.type === 'success' ? 'banner-success' : 'banner-error'}`}
            role="status"
          >
            {authNotice.type === 'success' ? (
              <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
            ) : (
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
            )}
            <div className="banner-body">{authNotice.text}</div>
          </div>
        )}

        <div className="mode-switch-wrap">
          <div className="segmented" role="tablist" aria-label="Playlist builder mode">
            <button
              type="button"
              role="tab"
              aria-selected={appMode === 'single'}
              className={appMode === 'single' ? 'is-active' : ''}
              onClick={() => setAppMode('single')}
            >
              Single Artist
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={appMode === 'festival'}
              className={appMode === 'festival' ? 'is-active' : ''}
              onClick={() => setAppMode('festival')}
            >
              Festival Mode
            </button>
          </div>
        </div>

        {appMode === 'festival' ? (
          <FestivalBuilder user={user} setupStatus={setupStatus} />
        ) : (
          <>
            <section className="hero">
              <h1>
                Turn the last 5 shows into a <span className="hero-accent">Spotify playlist</span>
              </h1>
              <p className="hero-subtitle">
                Search any artist to pull their 5 most recent setlists from setlist.fm, ordered by
                typical concert flow with play frequency badges.
              </p>
              <ArtistSearch onSelectArtist={handleSelectArtist} />
            </section>

            {error && (
              <div className="banner banner-error" role="alert">
                <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
                <div className="banner-body">{error}</div>
              </div>
            )}

            {loadingSetlists && (
              <div className="loading-card" role="status">
                <Loader2 size={28} className="spin" aria-hidden="true" />
                <span>Fetching the last 5 setlists for {selectedArtist?.name}…</span>
              </div>
            )}

            {!loadingSetlists && setlists.length > 0 && (
              <>
                <div className="artist-bar">
                  <div>
                    <h2>{selectedArtist?.name}</h2>
                    <p className="artist-bar-meta">
                      {allTracks.length} unique songs across the last {totalShows} shows
                    </p>
                  </div>
                  {selectedArtist?.url && (
                    <a
                      href={selectedArtist.url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                    >
                      View on setlist.fm
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>

                <SetlistPreview setlists={setlists} />

                <TrackList
                  tracks={visibleTracks}
                  totalShows={totalShows}
                  sortMode={sortMode}
                  onSortModeChange={setSortMode}
                  minAppearances={minAppearances}
                  onMinAppearancesChange={setMinAppearances}
                  excludeTapes={excludeTapes}
                  onExcludeTapesChange={setExcludeTapes}
                  excludeCovers={excludeCovers}
                  onExcludeCoversChange={setExcludeCovers}
                  selectedKeys={selectedKeys}
                  onToggleTrack={handleToggleTrack}
                  onSelectAllVisible={handleSelectAllVisible}
                  onClearVisible={handleClearVisible}
                />
              </>
            )}
          </>
        )}
      </main>

      {appMode === 'single' && !loadingSetlists && setlists.length > 0 && (
        <div className="action-bar" role="region" aria-label="Create playlist action bar">
          <span className="action-bar-summary">
            <strong>{tracksToCreate.length}</strong> songs ready for Spotify
          </span>
          {user ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={tracksToCreate.length === 0}
              onClick={() => setModalOpen(true)}
            >
              <Music size={16} aria-hidden="true" />
              Create Spotify Playlist
            </button>
          ) : (
            <a
              href="/api/auth/login"
              className="btn btn-primary"
              onClick={(e) => {
                if (setupStatus && !setupStatus.spotifyConfigured) e.preventDefault();
              }}
            >
              Connect Spotify to Create
            </a>
          )}
        </div>
      )}

      <PlaylistModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        artistName={selectedArtist?.name || ''}
        tracks={tracksToCreate}
        totalShows={totalShows}
      />

      <footer className="site-footer">
        Setlist data powered by{' '}
        <a href="https://www.setlist.fm/" target="_blank" rel="noreferrer">
          setlist.fm
        </a>{' '}
        · Playlists created via Spotify Web API
      </footer>
    </div>
  );
}
