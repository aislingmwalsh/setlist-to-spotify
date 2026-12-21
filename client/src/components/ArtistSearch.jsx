import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { searchArtists } from '../api.js';

export default function ArtistSearch({ onSelectArtist, disabled }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapRef = useRef(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError('');
      setLoading(false);
      setOpen(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setSearchError('');
      try {
        const data = await searchArtists(trimmed, controller.signal);
        setResults(data.artists || []);
        setActiveIndex(-1);
        setOpen(true);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setSearchError(err.message || 'Could not search artists.');
          setResults([]);
          setOpen(true);
        }
      } finally {
        setLoading(false);
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    function handleOutsideClick(event) {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  function chooseArtist(artist) {
    setQuery(artist.name);
    setOpen(false);
    setActiveIndex(-1);
    onSelectArtist(artist);
  }

  function handleKeyDown(event) {
    if (!open || results.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      chooseArtist(results[activeIndex]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  return (
    <div className="search-wrap" ref={wrapRef}>
      <div className="search-input-box">
        <Search size={18} className="search-icon" aria-hidden="true" />
        <input
          type="search"
          className="search-input"
          placeholder="Search an artist (e.g. Radiohead, Taylor Swift, Foo Fighters)…"
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (results.length > 0 || searchError) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          aria-label="Search for an artist"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
        />
        {loading && <Loader2 size={18} className="search-spinner spin" aria-hidden="true" />}
      </div>

      {open && (
        <div className="search-dropdown" role="listbox" aria-label="Artist search results">
          {searchError ? (
            <div className="search-empty">{searchError}</div>
          ) : results.length === 0 ? (
            <div className="search-empty">No artists found for “{query.trim()}”.</div>
          ) : (
            results.map((artist, index) => (
              <button
                key={artist.mbid}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`search-option ${index === activeIndex ? 'is-active' : ''}`}
                onClick={() => chooseArtist(artist)}
              >
                <span className="search-option-name">{artist.name}</span>
                {artist.disambiguation && (
                  <span className="search-option-meta">{artist.disambiguation}</span>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
