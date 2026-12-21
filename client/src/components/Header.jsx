import React from 'react';
import { Disc3, LogOut, User } from 'lucide-react';

export default function Header({ user, onLogout, spotifyConfigured }) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <a href="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <Disc3 size={20} />
          </span>
          <span className="brand-title">Setlist to Spotify</span>
        </a>

        <div className="header-actions">
          {user ? (
            <div className="user-pill">
              {user.avatarUrl ? (
                <img src={user.avatarUrl} alt="" className="user-avatar" />
              ) : (
                <span className="user-avatar" aria-hidden="true">
                  <User size={14} />
                </span>
              )}
              <span className="user-name">{user.displayName}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onLogout}
                title="Disconnect Spotify"
                aria-label="Disconnect Spotify"
              >
                <LogOut size={15} />
              </button>
            </div>
          ) : (
            <a
              href="/api/auth/login"
              className="btn btn-primary btn-sm"
              aria-disabled={!spotifyConfigured}
              onClick={(e) => {
                if (!spotifyConfigured) e.preventDefault();
              }}
              title={
                spotifyConfigured
                  ? 'Connect your Spotify account'
                  : 'Configure SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET first'
              }
            >
              Connect Spotify
            </a>
          )}
        </div>
      </div>
    </header>
  );
}
