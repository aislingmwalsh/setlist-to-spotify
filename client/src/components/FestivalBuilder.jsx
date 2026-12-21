import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Info,
  ListMusic,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildFestivalPlaylistStream,
  fetchUserPlaylists,
  identifyFestivalArtists,
  parseLineupText,
  searchFestivalLineup,
} from '../api.js';

const DRAFT_STORAGE_KEY = 's2s_festival_draft_v1';

const ACT_TYPE_LABEL = {
  live: 'Live Act',
  hybrid: 'Live & DJ',
  dj: 'DJ Set',
  unknown: 'Unclassified',
};

function loadDraft() {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function FestivalBuilder({ user, setupStatus }) {
  const initialDraft = useMemo(() => loadDraft(), []);

  const [inputTab, setInputTab] = useState('search');
  const [festivalQuery, setFestivalQuery] = useState(initialDraft?.festivalName || '');
  const [festivalName, setFestivalName] = useState(initialDraft?.festivalName || '');
  const [pasteText, setPasteText] = useState('');
  const [manualArtist, setManualArtist] = useState('');

  const [searchingLineup, setSearchingLineup] = useState(false);
  const [lineupError, setLineupError] = useState('');
  const [lineupNotes, setLineupNotes] = useState(initialDraft?.notes || '');
  const [sources, setSources] = useState(initialDraft?.sources || []);

  // Each item: { id, name, selected, songCount, actType?, genres?, bio? }
  const [artists, setArtists] = useState(initialDraft?.artists || []);
  const [identifying, setIdentifying] = useState(false);
  const [infoArtistId, setInfoArtistId] = useState(null);
  const infoDialogRef = useRef(null);
  const [defaultSongCount, setDefaultSongCount] = useState(initialDraft?.defaultSongCount || 5);
  const [orderMode, setOrderMode] = useState(initialDraft?.orderMode || 'interleaved');
  const [excludeTapes, setExcludeTapes] = useState(true);
  const [excludeCovers, setExcludeCovers] = useState(false);

  // Target playlist state
  const [targetMode, setTargetMode] = useState('new');
  const [newPlaylistName, setNewPlaylistName] = useState(
    initialDraft?.festivalName ? `${initialDraft.festivalName} — Lineup Mix` : ''
  );
  const [isPublic, setIsPublic] = useState(true);
  const [userPlaylists, setUserPlaylists] = useState([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');

  // Streaming build state
  const [building, setBuilding] = useState(false);
  const [progress, setProgress] = useState(null);
  const [buildError, setBuildError] = useState('');
  const [buildResult, setBuildResult] = useState(null);

  // Save draft to localStorage so returning later to add newly announced artists is effortless
  useEffect(() => {
    try {
      window.localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          festivalName,
          notes: lineupNotes,
          sources,
          artists,
          defaultSongCount,
          orderMode,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [festivalName, lineupNotes, sources, artists, defaultSongCount, orderMode]);

  useEffect(() => {
    if (user && targetMode === 'existing' && userPlaylists.length === 0) {
      loadPlaylists();
    }
  }, [user, targetMode]);

  const infoArtist = useMemo(
    () => artists.find((a) => a.id === infoArtistId) || null,
    [artists, infoArtistId]
  );

  useEffect(() => {
    const dialog = infoDialogRef.current;
    if (!dialog) return;
    if (infoArtist && !dialog.open) {
      dialog.showModal();
    } else if (!infoArtist && dialog.open) {
      dialog.close();
    }
  }, [infoArtist]);

  async function loadPlaylists() {
    setLoadingPlaylists(true);
    setBuildError('');
    try {
      const data = await fetchUserPlaylists();
      const list = data.playlists || [];
      setUserPlaylists(list);
      if (list.length > 0 && !selectedPlaylistId) {
        setSelectedPlaylistId(list[0].id);
      }
    } catch (err) {
      setBuildError(
        err.message ||
          'Could not load your playlists. Try disconnecting and reconnecting Spotify to refresh permissions.'
      );
    } finally {
      setLoadingPlaylists(false);
    }
  }

  function mergeArtists(names, replace = false) {
    setArtists((prev) => {
      const base = replace ? [] : [...prev];
      const existing = new Set(base.map((a) => a.name.toLowerCase()));
      for (const name of names) {
        const clean = String(name || '').trim();
        if (!clean || existing.has(clean.toLowerCase())) continue;
        existing.add(clean.toLowerCase());
        base.push({
          id: `${clean.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
          name: clean,
          selected: true,
          songCount: defaultSongCount,
        });
      }
      return base;
    });
  }

  async function handleSearchLineup(event) {
    event.preventDefault();
    const q = festivalQuery.trim();
    if (!q) return;

    setSearchingLineup(true);
    setLineupError('');
    setBuildResult(null);

    try {
      const data = await searchFestivalLineup(q);
      const label = data.year && !data.festivalName.includes(data.year)
        ? `${data.festivalName} ${data.year}`
        : data.festivalName;
      setFestivalName(label);
      setLineupNotes(data.notes || '');
      setSources(data.sources || []);
      mergeArtists(data.artists || [], true);
      if (!newPlaylistName || artists.length === 0) {
        setNewPlaylistName(`${label} — Lineup Mix`);
      }
    } catch (err) {
      setLineupError(err.message || 'Could not find the festival lineup.');
    } finally {
      setSearchingLineup(false);
    }
  }

  async function handleParsePaste() {
    if (!pasteText.trim()) return;
    setLineupError('');
    try {
      const data = await parseLineupText(pasteText);
      if (!data.artists?.length) {
        setLineupError('No artist names detected. Try putting one artist per line or separating with commas.');
        return;
      }
      mergeArtists(data.artists, false);
      setPasteText('');
    } catch (err) {
      setLineupError(err.message || 'Could not parse lineup text.');
    }
  }

  function handleAddManualArtist(event) {
    event.preventDefault();
    const name = manualArtist.trim();
    if (!name) return;
    mergeArtists([name], false);
    setManualArtist('');
  }

  function handleApplyDefaultCount(nextCount) {
    setDefaultSongCount(nextCount);
    setArtists((prev) => prev.map((a) => ({ ...a, songCount: nextCount })));
  }

  function toggleArtist(id) {
    setArtists((prev) =>
      prev.map((a) => (a.id === id ? { ...a, selected: !a.selected } : a))
    );
  }

  function updateArtistCount(id, count) {
    const safe = Math.min(Math.max(Number(count) || 1, 1), 15);
    setArtists((prev) => prev.map((a) => (a.id === id ? { ...a, songCount: safe } : a)));
  }

  function removeArtist(id) {
    setArtists((prev) => prev.filter((a) => a.id !== id));
  }

  function setAllSelected(value) {
    setArtists((prev) => prev.map((a) => ({ ...a, selected: value })));
  }

  function clearLineup() {
    setArtists([]);
    setFestivalName('');
    setLineupNotes('');
    setSources([]);
    setBuildResult(null);
    setBuildError('');
    setInfoArtistId(null);
  }

  async function handleIdentifyArtists() {
    const pending = artists.filter((a) => !a.actType);
    const targets = pending.length > 0 ? pending : artists;
    if (targets.length === 0) return;

    setIdentifying(true);
    setLineupError('');
    try {
      const data = await identifyFestivalArtists(targets.map((a) => a.name));
      const infoMap = new Map(
        (data.artists || []).map((item) => [item.name.toLowerCase(), item])
      );
      setArtists((prev) =>
        prev.map((a) => {
          const match = infoMap.get(a.name.toLowerCase());
          if (!match) return a;
          return {
            ...a,
            actType: match.actType,
            genres: match.genres || [],
            bio: match.bio || '',
          };
        })
      );
    } catch (err) {
      setLineupError(err.message || 'Could not identify artists right now.');
    } finally {
      setIdentifying(false);
    }
  }

  function handleDeselectDjOnly() {
    setArtists((prev) =>
      prev.map((a) => (a.actType === 'dj' ? { ...a, selected: false } : a))
    );
  }

  const selectedArtists = artists.filter((a) => a.selected);
  const selectedDjOnlyCount = selectedArtists.filter((a) => a.actType === 'dj').length;
  const estimatedSongs = selectedArtists.reduce((sum, a) => sum + a.songCount, 0);

  async function handleBuildFestival() {
    if (selectedArtists.length === 0) return;
    setBuilding(true);
    setBuildError('');
    setBuildResult(null);
    setProgress({ current: 0, total: selectedArtists.length, message: 'Starting…' });

    const existingObj = userPlaylists.find((p) => p.id === selectedPlaylistId);

    try {
      await buildFestivalPlaylistStream(
        {
          mode: targetMode,
          existingPlaylistId: targetMode === 'existing' ? selectedPlaylistId : '',
          playlistName:
            targetMode === 'existing'
              ? existingObj?.name || 'Updated Festival Playlist'
              : newPlaylistName.trim() || `${festivalName || 'Festival'} — Lineup Mix`,
          description: `Built from ${selectedArtists.length} artists via setlist.fm + Spotify fallbacks.`,
          isPublic,
          orderMode,
          excludeTapes,
          excludeCovers,
          artists: selectedArtists.map((a) => ({
            name: a.name,
            songCount: a.songCount,
          })),
        },
        (eventType, data) => {
          if (eventType === 'progress') {
            setProgress(data);
          } else if (eventType === 'done') {
            setBuildResult(data);
            setProgress(null);
            // Refresh playlist track count if we updated an existing playlist
            if (targetMode === 'existing') {
              setUserPlaylists((prev) =>
                prev.map((p) =>
                  p.id === selectedPlaylistId
                    ? { ...p, tracksTotal: p.tracksTotal + (data.stats?.added || 0) }
                    : p
                )
              );
            }
          } else if (eventType === 'error') {
            setBuildError(data.error || 'Failed to build festival playlist.');
            setProgress(null);
          }
        }
      );
    } catch (err) {
      setBuildError(err.message || 'Failed to build festival playlist.');
      setProgress(null);
    } finally {
      setBuilding(false);
    }
  }

  const geminiConfigured = setupStatus ? setupStatus.geminiConfigured : true;

  return (
    <div className="festival-wrap">
      <section className="hero" style={{ marginBottom: '1.75rem' }}>
        <h1>
          Build a <span className="hero-accent">festival playlist</span>
        </h1>
        <p className="hero-subtitle">
          Search a festival lineup with AI web search or paste your own list. We pull recent
          setlist.fm hits for every act (and auto-fallback to Spotify search tracks if none exist).
        </p>
      </section>

      {/* Step 1: Discover / Paste lineup */}
      <section className="festival-panel">
        <div className="festival-panel-header">
          <div className="segmented" role="tablist" aria-label="Lineup input method">
            <button
              type="button"
              role="tab"
              aria-selected={inputTab === 'search'}
              className={inputTab === 'search' ? 'is-active' : ''}
              onClick={() => setInputTab('search')}
            >
              <Sparkles size={14} style={{ marginRight: '0.35rem', verticalAlign: '-2px' }} />
              Search Lineup
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputTab === 'paste'}
              className={inputTab === 'paste' ? 'is-active' : ''}
              onClick={() => setInputTab('paste')}
            >
              Paste Lineup
            </button>
          </div>
          {artists.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearLineup}>
              Clear lineup
            </button>
          )}
        </div>

        {inputTab === 'search' ? (
          <div>
            {!geminiConfigured && (
              <div className="banner banner-warn" style={{ marginBottom: '0.9rem' }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
                <div className="banner-body">
                  Add <code>GEMINI_API_KEY</code> to enable automatic web search, or switch to{' '}
                  <strong>Paste Lineup</strong>.
                </div>
              </div>
            )}
            <form onSubmit={handleSearchLineup} className="festival-inline-form">
              <div className="search-input-box" style={{ flex: 1 }}>
                <Search size={18} className="search-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="search-input"
                  style={{ borderRadius: '12px' }}
                  placeholder="Enter a festival (e.g. Electric Picnic 2026, Glastonbury 2025)…"
                  value={festivalQuery}
                  onChange={(e) => setFestivalQuery(e.target.value)}
                  disabled={searchingLineup || !geminiConfigured}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={searchingLineup || !geminiConfigured || festivalQuery.trim().length < 3}
              >
                {searchingLineup ? (
                  <>
                    <Loader2 size={16} className="spin" />
                    Searching…
                  </>
                ) : (
                  'Find Lineup'
                )}
              </button>
            </form>
          </div>
        ) : (
          <div>
            <textarea
              rows={4}
              className="form-textarea"
              placeholder="Paste artist names separated by new lines, commas, bullets (•), or slashes (/)…"
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.65rem' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleParsePaste}
                disabled={!pasteText.trim()}
              >
                Add Artists from Text
              </button>
            </div>
          </div>
        )}

        {/* Quick add single artist */}
        <form onSubmit={handleAddManualArtist} className="festival-add-row">
          <input
            type="text"
            className="form-input"
            placeholder="Add another artist manually…"
            value={manualArtist}
            onChange={(e) => setManualArtist(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-secondary btn-sm"
            disabled={!manualArtist.trim()}
          >
            <Plus size={15} />
            Add
          </button>
        </form>

        {lineupError && (
          <div className="banner banner-error" style={{ marginTop: '0.9rem', marginBottom: 0 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
            <div className="banner-body">{lineupError}</div>
          </div>
        )}

        {(lineupNotes || sources.length > 0) && (
          <div className="lineup-meta">
            {lineupNotes && <p style={{ margin: 0 }}>{lineupNotes}</p>}
            {sources.length > 0 && (
              <div className="source-chips">
                <span style={{ color: 'var(--text-dim)' }}>Sources:</span>
                {sources.map((src) => (
                  <a key={src.url} href={src.url} target="_blank" rel="noreferrer">
                    {src.title}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Step 2: Review lineup & settings */}
      {artists.length > 0 && (
        <>
          <div className="controls-panel">
            <div className="control-group">
              <label className="slider-control">
                <span>Songs per artist</span>
                <input
                  type="range"
                  min={1}
                  max={10}
                  step={1}
                  value={defaultSongCount}
                  onChange={(e) => handleApplyDefaultCount(Number(e.target.value))}
                />
                <span className="slider-value">{defaultSongCount}</span>
              </label>

              <div className="segmented" role="group" aria-label="Festival track order">
                <button
                  type="button"
                  className={orderMode === 'interleaved' ? 'is-active' : ''}
                  onClick={() => setOrderMode('interleaved')}
                  title="Mixes artists throughout the playlist"
                >
                  Interleaved
                </button>
                <button
                  type="button"
                  className={orderMode === 'grouped' ? 'is-active' : ''}
                  onClick={() => setOrderMode('grouped')}
                  title="Keeps each artist's songs together"
                >
                  Grouped
                </button>
              </div>
            </div>

            <div className="control-group">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={excludeTapes}
                  onChange={(e) => setExcludeTapes(e.target.checked)}
                />
                Exclude tapes
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={excludeCovers}
                  onChange={(e) => setExcludeCovers(e.target.checked)}
                />
                Exclude covers
              </label>
            </div>
          </div>

          <div className="track-card" style={{ marginBottom: '1.25rem' }}>
            <div className="track-list-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <span>
                <strong>{selectedArtists.length}</strong> of {artists.length} artists selected (~
                {estimatedSongs} songs max)
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
                {geminiConfigured && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleIdentifyArtists}
                    disabled={identifying}
                    title="Fetch short bios, genres, and flag DJ-only vs Live/DJ hybrid acts"
                  >
                    {identifying ? (
                      <>
                        <Loader2 size={13} className="spin" />
                        Identifying…
                      </>
                    ) : (
                      <>
                        <Sparkles size={13} />
                        Identify acts
                      </>
                    )}
                  </button>
                )}
                {selectedDjOnlyCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleDeselectDjOnly}
                    title="Unchecks DJ-only selectors while keeping Live & DJ hybrid acts (like Bonobo or DJ Shadow)"
                  >
                    Deselect {selectedDjOnlyCount} DJ-only
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setAllSelected(true)}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setAllSelected(false)}
                >
                  Clear
                </button>
              </div>
            </div>

            <ul className="festival-artist-grid">
              {artists.map((artist) => (
                <li
                  key={artist.id}
                  className={`festival-artist-chip ${artist.selected ? '' : 'is-unchecked'}`}
                >
                  <input
                    type="checkbox"
                    checked={artist.selected}
                    onChange={() => toggleArtist(artist.id)}
                    aria-label={`Include ${artist.name}`}
                  />
                  <span className="festival-artist-name">
                    {artist.name}
                    {artist.actType === 'dj' && (
                      <span className="act-badge act-badge-dj" title="Primarily DJ sets">
                        DJ
                      </span>
                    )}
                    {artist.actType === 'hybrid' && (
                      <span
                        className="act-badge act-badge-hybrid"
                        title="Known for both live shows and DJ sets"
                      >
                        Live/DJ
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="chip-icon-btn"
                    onClick={() => setInfoArtistId(artist.id)}
                    title={artist.bio || `More info about ${artist.name}`}
                    aria-label={`Info about ${artist.name}`}
                  >
                    <Info size={14} />
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    className="artist-count-input"
                    value={artist.songCount}
                    onChange={(e) => updateArtistCount(artist.id, e.target.value)}
                    title="Songs for this artist"
                    aria-label={`Song count for ${artist.name}`}
                  />
                  <button
                    type="button"
                    className="chip-icon-btn"
                    onClick={() => removeArtist(artist.id)}
                    title="Remove artist"
                    aria-label={`Remove ${artist.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Step 3: Save to Spotify (New or Update Existing) */}
          <section className="festival-panel">
            <div className="festival-panel-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <ListMusic size={18} style={{ color: 'var(--accent)' }} />
                <strong>Destination Playlist</strong>
              </div>

              <div className="segmented" role="group" aria-label="Playlist destination">
                <button
                  type="button"
                  className={targetMode === 'new' ? 'is-active' : ''}
                  onClick={() => setTargetMode('new')}
                >
                  New Playlist
                </button>
                <button
                  type="button"
                  className={targetMode === 'existing' ? 'is-active' : ''}
                  onClick={() => setTargetMode('existing')}
                >
                  Update Existing
                </button>
              </div>
            </div>

            {targetMode === 'new' ? (
              <div className="festival-dest-fields">
                <div className="form-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="festival-playlist-name">Playlist name</label>
                  <input
                    id="festival-playlist-name"
                    type="text"
                    className="form-input"
                    placeholder="e.g. Electric Picnic 2026 — Lineup Mix"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                  />
                </div>
                <label className="toggle-label" style={{ marginTop: '0.65rem' }}>
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(e) => setIsPublic(e.target.checked)}
                  />
                  Make playlist public on my Spotify profile
                </label>
              </div>
            ) : (
              <div>
                {!user ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                    Connect your Spotify account to choose an existing playlist to update.
                  </p>
                ) : (
                  <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
                    <select
                      className="form-input"
                      value={selectedPlaylistId}
                      onChange={(e) => setSelectedPlaylistId(e.target.value)}
                      disabled={loadingPlaylists}
                      aria-label="Choose existing Spotify playlist"
                    >
                      {loadingPlaylists ? (
                        <option>Loading your playlists…</option>
                      ) : userPlaylists.length === 0 ? (
                        <option value="">No editable playlists found</option>
                      ) : (
                        userPlaylists.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.tracksTotal} tracks)
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={loadPlaylists}
                      disabled={loadingPlaylists}
                      title="Refresh playlists"
                    >
                      <RefreshCw size={14} className={loadingPlaylists ? 'spin' : ''} />
                    </button>
                  </div>
                )}
                <p className="field-hint">
                  Existing songs in this playlist are automatically skipped so you never get
                  duplicates when adding newly announced artists.
                </p>
              </div>
            )}

            {progress && (
              <div className="progress-box" role="status">
                <div className="progress-label">
                  <Loader2 size={15} className="spin" />
                  <span>{progress.message}</span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${progress.total ? Math.round((progress.current / progress.total) * 100) : 10}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {buildError && (
              <div className="banner banner-error" style={{ marginTop: '1rem', marginBottom: 0 }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.15rem' }} />
                <div className="banner-body">{buildError}</div>
              </div>
            )}

            {buildResult && (
              <div className="festival-result">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
                  <CheckCircle2 size={20} style={{ color: 'var(--accent)' }} />
                  <strong>
                    {buildResult.stats.mode === 'existing'
                      ? 'Playlist updated!'
                      : 'Festival playlist created!'}
                  </strong>
                </div>
                <p style={{ margin: '0 0 0.9rem', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                  Added <strong>{buildResult.stats.added}</strong> new songs across{' '}
                  <strong>{buildResult.stats.artistsProcessed}</strong> artists
                  {buildResult.stats.skippedDuplicates > 0
                    ? ` (${buildResult.stats.skippedDuplicates} duplicates skipped)`
                    : ''}
                  . ({buildResult.stats.setlistArtists} from setlist.fm,{' '}
                  {buildResult.stats.fallbackArtists} via Spotify fallback
                  {buildResult.stats.missingArtists > 0
                    ? `, ${buildResult.stats.missingArtists} not found`
                    : ''}
                  )
                </p>

                <a
                  href={buildResult.playlist.url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary btn-sm"
                >
                  Open in Spotify
                  <ExternalLink size={14} />
                </a>

                {buildResult.artistSummary?.some((a) => a.source !== 'setlist') && (
                  <div className="unmatched-list" style={{ marginTop: '0.9rem' }}>
                    <strong>Fallback / unmatched artists:</strong>
                    <ul>
                      {buildResult.artistSummary
                        .filter((a) => a.source !== 'setlist')
                        .map((a) => (
                          <li key={a.name}>
                            {a.name} —{' '}
                            {a.source === 'spotify_fallback'
                              ? `used ${a.found} Spotify search tracks (no setlist found)`
                              : 'no matching tracks found'}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="festival-submit-row">
              {user ? (
                <button
                  type="button"
                  className="btn btn-primary btn-lg"
                  disabled={
                    building ||
                    selectedArtists.length === 0 ||
                    (targetMode === 'existing' && !selectedPlaylistId)
                  }
                  onClick={handleBuildFestival}
                >
                  {building
                    ? `Building (${progress?.current || 0}/${progress?.total || selectedArtists.length})…`
                    : targetMode === 'existing'
                      ? `Add ${selectedArtists.length} Artists to Playlist`
                      : `Create Festival Playlist (${selectedArtists.length} artists)`}
                </button>
              ) : (
                <a href="/api/auth/login" className="btn btn-primary btn-lg">
                  Connect Spotify to Build
                </a>
              )}
            </div>
          </section>
        </>
      )}

      {/* Artist Info Modal (progressive disclosure) */}
      <dialog
        ref={infoDialogRef}
        className="playlist-dialog artist-info-dialog"
        onCancel={() => setInfoArtistId(null)}
        onClick={(e) => {
          if (e.target === infoDialogRef.current) setInfoArtistId(null);
        }}
      >
        {infoArtist && (
          <div className="dialog-inner">
            <div className="dialog-header" style={{ marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
                <h3 style={{ margin: 0 }}>{infoArtist.name}</h3>
                {infoArtist.actType && infoArtist.actType !== 'unknown' && (
                  <span
                    className={`act-badge ${
                      infoArtist.actType === 'dj'
                        ? 'act-badge-dj'
                        : infoArtist.actType === 'hybrid'
                          ? 'act-badge-hybrid'
                          : 'act-badge-live'
                    }`}
                  >
                    {ACT_TYPE_LABEL[infoArtist.actType]}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setInfoArtistId(null)}
                aria-label="Close artist info"
              >
                <X size={18} />
              </button>
            </div>

            {infoArtist.genres?.length > 0 && (
              <div className="track-tags" style={{ marginBottom: '0.65rem' }}>
                {infoArtist.genres.map((g) => (
                  <span key={g} className="tag">
                    {g}
                  </span>
                ))}
              </div>
            )}

            <p className="artist-info-bio">
              {infoArtist.bio
                ? infoArtist.bio
                : geminiConfigured
                  ? 'No description loaded yet. Click "Identify acts" above to fetch bios, genres, and Live/DJ badges for the whole lineup.'
                  : 'Quick-check this artist on Spotify or setlist.fm below.'}
            </p>

            <div className="artist-info-links">
              <a
                href={`https://open.spotify.com/search/${encodeURIComponent(infoArtist.name)}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm"
              >
                Hear on Spotify
                <ExternalLink size={13} />
              </a>
              <a
                href={`https://www.setlist.fm/search?query=${encodeURIComponent(infoArtist.name)}`}
                target="_blank"
                rel="noreferrer"
                className="btn btn-secondary btn-sm"
              >
                Check setlist.fm
                <ExternalLink size={13} />
              </a>
            </div>

            <div className="dialog-actions" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: '#fca5a5' }}
                onClick={() => {
                  removeArtist(infoArtist.id);
                  setInfoArtistId(null);
                }}
              >
                <Trash2 size={14} />
                Remove
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  toggleArtist(infoArtist.id);
                  setInfoArtistId(null);
                }}
              >
                {infoArtist.selected ? 'Exclude from playlist' : 'Include in playlist'}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
