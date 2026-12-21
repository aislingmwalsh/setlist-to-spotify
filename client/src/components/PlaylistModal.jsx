import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, X } from 'lucide-react';
import { createPlaylist } from '../api.js';

export default function PlaylistModal({
  open,
  onClose,
  artistName,
  tracks,
  totalShows,
}) {
  const dialogRef = useRef(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setName(`${artistName} — Last ${totalShows} Setlists`);
      setDescription(
        `Generated from ${artistName}'s last ${totalShows} shows on setlist.fm using Setlist to Spotify.`
      );
      setIsPublic(true);
      setError('');
      setResult(null);
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, artistName, totalShows]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const data = await createPlaylist({
        artistName,
        playlistName: name.trim(),
        description: description.trim(),
        isPublic,
        tracks: tracks.map((t) => ({
          name: t.name,
          coverArtist: t.coverArtist,
        })),
      });
      setResult(data);
    } catch (err) {
      setError(err.message || 'Failed to create playlist on Spotify.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleBackdropClick(event) {
    if (event.target === dialogRef.current && !submitting) {
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="playlist-dialog"
      onCancel={(e) => {
        if (submitting) {
          e.preventDefault();
        } else {
          onClose();
        }
      }}
      onClick={handleBackdropClick}
    >
      <div className="dialog-inner">
        <div className="dialog-header">
          <h3>{result ? 'Playlist Created!' : 'Create Spotify Playlist'}</h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </div>

        {result ? (
          <div className="success-box">
            <div className="success-icon" aria-hidden="true">
              <CheckCircle2 size={28} />
            </div>
            <h4 style={{ margin: '0 0 0.4rem', fontSize: '1.1rem' }}>{result.playlist.name}</h4>
            <p style={{ margin: '0 0 1.25rem', color: 'var(--text-muted)', fontSize: '0.92rem' }}>
              Added <strong>{result.stats.added}</strong> of {result.stats.requested} songs to your
              Spotify account.
            </p>

            <a
              href={result.playlist.url}
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary btn-lg"
            >
              Open in Spotify
              <ExternalLink size={16} aria-hidden="true" />
            </a>

            {result.unmatchedTracks?.length > 0 && (
              <div className="unmatched-list">
                <strong>Not found on Spotify ({result.unmatchedTracks.length}):</strong>
                <ul>
                  {result.unmatchedTracks.map((t) => (
                    <li key={t.setlistName}>{t.setlistName}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="dialog-actions" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {error && (
              <div className="banner banner-error" style={{ marginBottom: '1rem' }}>
                <div className="banner-body">{error}</div>
              </div>
            )}

            <div className="form-field">
              <label htmlFor="playlist-name">Playlist name</label>
              <input
                id="playlist-name"
                type="text"
                className="form-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={100}
              />
            </div>

            <div className="form-field">
              <label htmlFor="playlist-desc">Description</label>
              <textarea
                id="playlist-desc"
                rows={2}
                className="form-textarea"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={300}
              />
            </div>

            <label className="toggle-label" style={{ marginTop: '0.25rem' }}>
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />
              Make playlist public on my Spotify profile
            </label>

            <div className="dialog-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" aria-hidden="true" />
                    Matching {tracks.length} songs…
                  </>
                ) : (
                  `Create (${tracks.length} songs)`
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
