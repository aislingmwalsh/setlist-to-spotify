import crypto from 'node:crypto';
import { config } from '../config.js';

const SESSION_COOKIE = 's2s_session';
const OAUTH_STATE_COOKIE = 's2s_oauth_state';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

// In-memory session store (great for single-instance hosting like Render/Railway/Fly)
const sessions = new Map();

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.updatedAt > SESSION_TTL_MS) {
      sessions.delete(id);
    }
  }
}

setInterval(pruneExpiredSessions, 1000 * 60 * 30).unref();

export function getCookieOptions(maxAgeMs = SESSION_TTL_MS) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
    signed: true,
    maxAge: maxAgeMs,
    path: '/',
  };
}

export function createSession(data) {
  const id = crypto.randomBytes(24).toString('hex');
  sessions.set(id, {
    ...data,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  return id;
}

export function getSession(req) {
  const id = req.signedCookies?.[SESSION_COOKIE];
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  return { id, ...session };
}

export function updateSession(id, patch) {
  const existing = sessions.get(id);
  if (!existing) return null;
  const updated = { ...existing, ...patch, updatedAt: Date.now() };
  sessions.set(id, updated);
  return updated;
}

export function destroySession(req, res) {
  const id = req.signedCookies?.[SESSION_COOKIE];
  if (id) {
    sessions.delete(id);
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

export function setSessionCookie(res, sessionId) {
  res.cookie(SESSION_COOKIE, sessionId, getCookieOptions());
}

export function setOAuthStateCookie(res, state) {
  res.cookie(OAUTH_STATE_COOKIE, state, getCookieOptions(1000 * 60 * 10));
}

export function consumeOAuthStateCookie(req, res) {
  const state = req.signedCookies?.[OAUTH_STATE_COOKIE];
  res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
  return state || null;
}
