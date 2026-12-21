export function normalizeSongKey(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .replace(/\([^)]*\)/g, '') // drop parenthetical notes like "(snippet)" or "(acoustic)"
    .replace(/\[[^\]]*\]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function aggregateSetlists(setlists) {
  const totalShows = setlists.length;
  const trackMap = new Map();

  setlists.forEach((show, showIndex) => {
    // Track normalized positions only across live (non-tape) songs if possible, else all
    const songCount = show.songs.length;
    const seenInThisShow = new Set();

    show.songs.forEach((song, songIndex) => {
      const normalized = normalizeSongKey(song.name) || song.name.toLowerCase().trim();
      const key = normalized;

      const position = songCount > 1 ? songIndex / (songCount - 1) : 0;

      if (!trackMap.has(key)) {
        trackMap.set(key, {
          key,
          name: song.name,
          isTape: song.tape,
          allOccurrencesTape: song.tape,
          coverArtist: song.cover?.name || null,
          count: 0,
          positions: [],
          encoreVotes: 0,
          totalOccurrences: 0,
          showIds: [],
          infoNotes: [],
        });
      }

      const entry = trackMap.get(key);
      entry.totalOccurrences += 1;
      entry.positions.push(position);
      if (song.isEncore) entry.encoreVotes += 1;
      if (!song.tape) entry.allOccurrencesTape = false;
      if (!entry.coverArtist && song.cover?.name) {
        entry.coverArtist = song.cover.name;
      }
      if (song.info && !entry.infoNotes.includes(song.info)) {
        entry.infoNotes.push(song.info);
      }

      // Count each unique song at most once per show for the "X/5 shows" metric
      if (!seenInThisShow.has(key)) {
        seenInThisShow.add(key);
        entry.count += 1;
        entry.showIds.push(show.id || `show-${showIndex}`);
      }
    });
  });

  const tracks = Array.from(trackMap.values()).map((entry) => {
    const avgPosition =
      entry.positions.reduce((sum, p) => sum + p, 0) / Math.max(1, entry.positions.length);
    const isEncore = entry.encoreVotes > entry.totalOccurrences / 2;

    return {
      key: entry.key,
      name: entry.name,
      count: entry.count,
      totalShows,
      avgPosition: Number(avgPosition.toFixed(4)),
      isEncore,
      isTape: entry.allOccurrencesTape,
      coverArtist: entry.coverArtist,
      showIds: entry.showIds,
    };
  });

  // Default order: Smart Concert Flow (main set by avg position, then encores by avg position)
  tracks.sort((a, b) => {
    if (a.isEncore !== b.isEncore) return a.isEncore ? 1 : -1;
    if (a.avgPosition !== b.avgPosition) return a.avgPosition - b.avgPosition;
    if (a.count !== b.count) return b.count - a.count;
    return a.name.localeCompare(b.name);
  });

  return {
    totalShows,
    totalUniqueSongs: tracks.length,
    tracks,
  };
}
