import 'dotenv/config';
import crypto from 'node:crypto';

const isProduction = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3001;

// Generate an ephemeral secret in dev if not set; recommend setting SESSION_SECRET in prod
const sessionSecret =
  process.env.SESSION_SECRET ||
  (isProduction
    ? crypto.randomBytes(32).toString('hex')
    : 'dev-only-secret-change-in-production');

const appUrl = (
  process.env.APP_URL ||
  (isProduction ? '' : 'http://127.0.0.1:5173')
).replace(/\/$/, '');

const redirectUri =
  process.env.SPOTIFY_REDIRECT_URI ||
  (appUrl ? `${appUrl}/api/auth/callback` : `http://127.0.0.1:${port}/api/auth/callback`);

export const config = {
  port,
  isProduction,
  sessionSecret,
  appUrl,
  redirectUri,
  setlistFmApiKey: process.env.SETLIST_FM_API_KEY?.trim() || '',
  spotifyClientId: process.env.SPOTIFY_CLIENT_ID?.trim() || '',
  spotifyClientSecret: process.env.SPOTIFY_CLIENT_SECRET?.trim() || '',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
};

export function getSetupStatus() {
  return {
    setlistFmConfigured: Boolean(config.setlistFmApiKey),
    spotifyConfigured: Boolean(config.spotifyClientId && config.spotifyClientSecret),
    geminiConfigured: Boolean(config.geminiApiKey),
    redirectUri: config.redirectUri,
    isProduction: config.isProduction,
  };
}
