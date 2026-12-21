import { config } from '../config.js';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

function dedupeArtists(list) {
  const seen = new Set();
  const result = [];
  for (const raw of list) {
    const cleaned = String(raw || '')
      .replace(/^[\s\-*•·\d.)]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned || cleaned.length < 2 || cleaned.length > 80) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function parseLineupText(text) {
  const raw = String(text || '');
  if (!raw.trim()) return [];

  // Split on newlines, commas, semicolons, bullets, pipes, middots, or " / "
  const parts = raw.split(/[\r\n,;|•·●▪▸]+|\s\/\s/);
  const noisePatterns = [
    /^(lineup|line-up|artists|headliners?|special guests?|and more|more tba|tba|tbc)$/i,
    /^(friday|saturday|sunday|thursday|monday|tuesday|wednesday|day\s*\d+)\b/i,
    /^(main stage|second stage|stage\s*\d+|arena|tent|presents:?)$/i,
    /^\d{1,2}(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
  ];

  const candidates = parts
    .map((p) => p.trim())
    .filter((p) => p.length >= 2 && p.length <= 80)
    .filter((p) => !noisePatterns.some((re) => re.test(p)));

  return dedupeArtists(candidates);
}

function extractJsonObject(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return null;

  // Strip ```json ... ``` fences if present
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callGemini(prompt, { useSearch = true } = {}) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
    },
  };
  if (useSearch) {
    body.tools = [{ google_search: {} }];
  }

  return fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(config.geminiApiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function searchFestivalLineup(query) {
  if (!config.geminiApiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add it to your environment variables, or use Paste Lineup instead.'
    );
    err.status = 503;
    err.code = 'GEMINI_NOT_CONFIGURED';
    throw err;
  }

  const trimmed = String(query || '').trim();
  if (trimmed.length < 3) {
    const err = new Error('Please enter a festival name (at least 3 characters).');
    err.status = 400;
    throw err;
  }

  const prompt = [
    `Find the announced music festival lineup for: "${trimmed}".`,
    `If no year was specified, use the most recent or upcoming edition.`,
    `Return ONLY a valid JSON object with this exact shape (no markdown fences, no extra prose):`,
    `{"festivalName":"Official Festival Name","year":"2026","artists":["Artist 1","Artist 2"],"notes":"Short 1-sentence note about the lineup completeness or date."}`,
    `Rules for the "artists" array:`,
    `- Include headliners and major/mid-tier announced musical acts (up to 60 artists max).`,
    `- Only include real musical artist/band names. Exclude stage names, days, sponsors, comedians, "TBA", or "and more".`,
    `- Keep names clean without parenthetical notes like "(DJ set)" unless essential.`,
    `- Order roughly from headliners/top-billed to smaller acts.`,
  ].join('\n');

  let usedSearch = true;
  let response = await callGemini(prompt, { useSearch: true });

  // Free-tier Gemini keys often have 0 quota for google_search grounding (returns 429).
  // Automatically fall back to standard Gemini generation without search grounding.
  if (response.status === 429 || response.status === 403) {
    const firstErrText = await response.text().catch(() => '');
    console.warn(`[Gemini search grounding ${response.status}] Falling back without search:`, firstErrText);
    usedSearch = false;
    response = await callGemini(prompt, { useSearch: false });
  }

  if (response.status === 429) {
    const text = await response.text().catch(() => '');
    console.error('[Gemini API 429]', text);
    const err = new Error(
      'Gemini API free-tier quota or rate limit reached. Wait a minute and try again, or use Paste Lineup.'
    );
    err.status = 429;
    throw err;
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const err = new Error(`Gemini API error (${response.status}): ${text || response.statusText}`);
    err.status = 502;
    console.error('[Gemini API error]', response.status, text);
    throw err;
  }

  const data = await response.json();
  const candidate = data?.candidates?.[0];
  const rawText = (candidate?.content?.parts || [])
    .map((p) => p.text || '')
    .join('\n')
    .trim();

  const parsed = extractJsonObject(rawText);
  let artists = [];
  let festivalName = trimmed;
  let year = '';
  let notes = '';

  if (parsed && Array.isArray(parsed.artists)) {
    festivalName = String(parsed.festivalName || trimmed).trim();
    year = String(parsed.year || '').trim();
    notes = String(parsed.notes || '').trim();
    artists = dedupeArtists(parsed.artists).slice(0, 60);
  } else {
    artists = parseLineupText(rawText).slice(0, 60);
    notes = 'Parsed from AI results. Please double-check the artist list.';
  }

  if (!usedSearch) {
    const fallbackNote =
      'Generated without live web search (free-tier search grounding quota hit) — please verify recent lineup additions.';
    notes = notes ? `${notes} (${fallbackNote})` : fallbackNote;
  }

  // Extract grounding source links for attribution
  const rawChunks = candidate?.groundingMetadata?.groundingChunks || [];
  const seenUrls = new Set();
  const sources = [];
  for (const chunk of rawChunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title || uri;
    if (!uri || seenUrls.has(uri)) continue;
    seenUrls.add(uri);
    sources.push({ title, url: uri });
    if (sources.length >= 5) break;
  }

  if (artists.length === 0) {
    const err = new Error(
      `Couldn't find an announced lineup for "${trimmed}". Try including the year or use Paste Lineup.`
    );
    err.status = 404;
    throw err;
  }

  return {
    festivalName,
    year,
    artists,
    notes,
    sources,
  };
}

const VALID_ACT_TYPES = new Set(['live', 'hybrid', 'dj', 'unknown']);

export async function classifyFestivalArtists(artistNames) {
  if (!config.geminiApiKey) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Add it to your environment variables to identify artists.'
    );
    err.status = 503;
    err.code = 'GEMINI_NOT_CONFIGURED';
    throw err;
  }

  const uniqueNames = dedupeArtists(Array.isArray(artistNames) ? artistNames : []).slice(0, 60);
  if (uniqueNames.length === 0) {
    return { artists: [] };
  }

  const prompt = [
    `Classify each musical act below for someone building a festival playlist from their own songs.`,
    `Artists:`,
    uniqueNames.map((n, i) => `${i + 1}. ${n}`).join('\n'),
    ``,
    `Return ONLY a valid JSON object (no markdown fences, no extra prose) with this shape:`,
    `{"artists":[{"name":"Exact Name From List","actType":"live","genres":["Genre 1","Genre 2"],"bio":"Concise 1-sentence description."}]}`,
    ``,
    `Rules for "actType" (be nuanced — never label producers with original albums as dj-only):`,
    `- "live": Bands, solo singers, rappers, or electronic acts who primarily perform their own songs live.`,
    `- "hybrid": Artists who release original albums/tracks AND are known for both live shows and DJ sets (e.g. Bonobo, DJ Shadow, Four Tet, Jamie xx, Caribou, Bicep).`,
    `- "dj": Primarily club DJs/selectors whose sets mostly spin other artists' tracks rather than their own songs.`,
    `- "unknown": If you are not sure who this act is.`,
    ``,
    `Keep "genres" to 1-2 short tags and "bio" under 16 words. Use the exact artist names from the input list.`,
  ].join('\n');

  // No google_search tool needed here — avoids free-tier search grounding 429 limits!
  const response = await callGemini(prompt, { useSearch: false });

  if (response.status === 429) {
    const err = new Error('Gemini API rate limit reached. Please wait a moment and try again.');
    err.status = 429;
    throw err;
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    const err = new Error(`Gemini API error (${response.status}): ${text || response.statusText}`);
    err.status = 502;
    console.error('[Gemini classify error]', response.status, text);
    throw err;
  }

  const data = await response.json();
  const rawText = (data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .join('\n')
    .trim();

  const parsed = extractJsonObject(rawText);
  const rawList = Array.isArray(parsed?.artists) ? parsed.artists : [];

  const byKey = new Map();
  for (const item of rawList) {
    const name = String(item?.name || '').trim();
    if (!name) continue;
    const rawType = String(item?.actType || 'unknown').toLowerCase().trim();
    const actType = VALID_ACT_TYPES.has(rawType) ? rawType : 'unknown';
    const genres = Array.isArray(item?.genres)
      ? item.genres.map((g) => String(g || '').trim()).filter(Boolean).slice(0, 2)
      : [];
    const bio = String(item?.bio || '').trim().slice(0, 140);
    byKey.set(name.toLowerCase(), { actType, genres, bio });
  }

  const artists = uniqueNames.map((name) => {
    const info = byKey.get(name.toLowerCase()) || {
      actType: 'unknown',
      genres: [],
      bio: '',
    };
    return { name, ...info };
  });

  return { artists };
}
