import React from 'react';
import { Sparkles } from 'lucide-react';

export default function TrackList({
  tracks,
  totalShows,
  sortMode,
  onSortModeChange,
  minAppearances,
  onMinAppearancesChange,
  excludeTapes,
  onExcludeTapesChange,
  excludeCovers,
  onExcludeCoversChange,
  selectedKeys,
  onToggleTrack,
  onSelectAllVisible,
  onClearVisible,
}) {
  const firstEncoreIndex =
    sortMode === 'flow' ? tracks.findIndex((track) => track.isEncore) : -1;

  const selectedVisibleCount = tracks.filter((t) => selectedKeys.has(t.key)).length;

  return (
    <section aria-label="Aggregated track list">
      <div className="controls-panel">
        <div className="control-group">
          <div className="segmented" role="group" aria-label="Track order">
            <button
              type="button"
              className={sortMode === 'flow' ? 'is-active' : ''}
              onClick={() => onSortModeChange('flow')}
            >
              Concert Flow
            </button>
            <button
              type="button"
              className={sortMode === 'frequency' ? 'is-active' : ''}
              onClick={() => onSortModeChange('frequency')}
            >
              Most Played
            </button>
          </div>

          <label className="slider-control">
            <span>Min shows</span>
            <input
              type="range"
              min={1}
              max={Math.max(1, totalShows)}
              step={1}
              value={minAppearances}
              onChange={(e) => onMinAppearancesChange(Number(e.target.value))}
            />
            <span className="slider-value">
              {minAppearances}/{totalShows}
            </span>
          </label>
        </div>

        <div className="control-group">
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={excludeTapes}
              onChange={(e) => onExcludeTapesChange(e.target.checked)}
            />
            Exclude taped intros/outros
          </label>

          <label className="toggle-label">
            <input
              type="checkbox"
              checked={excludeCovers}
              onChange={(e) => onExcludeCoversChange(e.target.checked)}
            />
            Exclude covers
          </label>
        </div>
      </div>

      <div className="track-card">
        <div className="track-list-header">
          <span>
            Showing <strong>{tracks.length}</strong> songs ({selectedVisibleCount} selected)
          </span>
          <div style={{ display: 'flex', gap: '0.35rem' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onSelectAllVisible}>
              Select all
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClearVisible}>
              Clear
            </button>
          </div>
        </div>

        {tracks.length === 0 ? (
          <div className="track-empty">
            No songs match these filters. Try lowering the minimum shows slider.
          </div>
        ) : (
          <ul className="track-list">
            {tracks.map((track, idx) => {
              const checked = selectedKeys.has(track.key);
              const showEncoreDivider = sortMode === 'flow' && idx === firstEncoreIndex;
              const freqClass =
                track.count >= totalShows
                  ? 'freq-high'
                  : track.count >= Math.ceil(totalShows * 0.6)
                    ? 'freq-mid'
                    : '';

              return (
                <React.Fragment key={track.key}>
                  {showEncoreDivider && (
                    <li className="track-divider" aria-label="Encore section">
                      <Sparkles size={13} aria-hidden="true" />
                      Typical Encore
                    </li>
                  )}
                  <li className={`track-row ${checked ? '' : 'is-unchecked'}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleTrack(track.key)}
                      aria-label={`Include ${track.name}`}
                    />
                    <span className="track-index">{idx + 1}</span>
                    <div className="track-info">
                      <div className="track-title">{track.name}</div>
                      {(track.isEncore || track.coverArtist || track.isTape) && (
                        <div className="track-tags">
                          {track.isEncore && <span className="tag tag-encore">Encore</span>}
                          {track.coverArtist && (
                            <span className="tag tag-cover">Cover · {track.coverArtist}</span>
                          )}
                          {track.isTape && <span className="tag tag-tape">Tape</span>}
                        </div>
                      )}
                    </div>
                    <span
                      className={`freq-badge ${freqClass}`}
                      title={`Played in ${track.count} of ${track.totalShows} shows`}
                    >
                      {track.count}/{track.totalShows}
                    </span>
                  </li>
                </React.Fragment>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
