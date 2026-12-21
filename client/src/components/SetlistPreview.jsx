import React from 'react';
import { ExternalLink, Music2 } from 'lucide-react';

function formatReadableDate(isoDate, fallback) {
  if (!isoDate) return fallback;
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return fallback;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export default function SetlistPreview({ setlists }) {
  return (
    <section aria-label="Recent setlists">
      <div className="section-heading">
        <h3>Last {setlists.length} Setlists Used</h3>
      </div>

      <div className="setlist-grid">
        {setlists.map((show) => (
          <a
            key={show.id}
            href={show.url}
            target="_blank"
            rel="noreferrer"
            className="setlist-card"
          >
            <div>
              <div className="setlist-date">{formatReadableDate(show.isoDate, show.eventDate)}</div>
              <div className="setlist-venue">{show.venue}</div>
              {show.location && <div className="setlist-location">{show.location}</div>}
            </div>

            <div className="setlist-footer">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <Music2 size={13} aria-hidden="true" />
                {show.songs.length} songs
              </span>
              <ExternalLink size={13} aria-hidden="true" />
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
