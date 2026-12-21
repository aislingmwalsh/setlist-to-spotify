# Setlist to Spotify

Build a Spotify playlist for any artist from their **last 5 setlists on setlist.fm** — deduplicated, ordered by typical concert flow (with encore dividers!), and filterable by play frequency, taped intros/outros, and cover songs.

## Features

- **Artist search** powered by the setlist.fm API
- **Last 5 non-empty shows** previewed with date, venue, city, and song count
- **Smart Setlist ordering**: switch between *Concert Flow* (main set → encore by average position) and *Most Played*
- **Filters**: minimum shows slider (`1/5`–`5/5`), exclude taped intros/outros (on by default), exclude covers (off by default), plus per-song checkboxes
- **1-click Spotify login & playlist creation** (Authorization Code OAuth with automatic token refresh)
- **Web-ready**: Express serves the built React app in production, so a single service hosts both frontend and backend

---

## 1. Get your API keys

### A. setlist.fm API key (free)
1. Create or log into your account on [setlist.fm](https://www.setlist.fm/).
2. Go to [setlist.fm API settings](https://www.setlist.fm/settings/api) and request an API key (non-commercial).
3. Copy your API key — you'll use it as `SETLIST_FM_API_KEY`.

### B. Spotify Developer App (free)
1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and click **Create app**.
2. Fill in a name (e.g. `Setlist to Spotify`) and description.
3. Under **Redirect URIs**, add:
   - For local development: `http://127.0.0.1:3001/api/auth/callback`
     *(Note: Spotify requires `127.0.0.1`, not `localhost`.)*
   - When deployed to the web, you'll also add: `https://YOUR-APP-URL/api/auth/callback`
4. Check **Web API** under "Which API/SDKs are you planning to use?".
5. Save, then open **Settings** to copy your **Client ID** and **Client Secret**.

> **Note for Development Mode:** Spotify apps in Development Mode only allow Spotify accounts you explicitly add under **User Management** in the dashboard. Add your own Spotify email there!

---

## 2. Run locally

```bash
npm install
cp .env.example .env
```

Open `.env` and fill in:
- `SETLIST_FM_API_KEY`
- `SPOTIFY_CLIENT_ID`
- `SPOTIFY_CLIENT_SECRET`

Then start both the backend (`:3001`) and frontend (`:5173`):

```bash
npm run dev
```

Open **http://127.0.0.1:5173** in your browser.

---

## 3. Put this project on GitHub

1. Create a new empty repository on [GitHub](https://github.com/new) (e.g. `setlist-to-spotify`). Do **not** initialize it with a README or `.gitignore`.
2. In this folder, run:

```bash
git init
git add .
git commit -m "Initial commit: Setlist to Spotify app"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/setlist-to-spotify.git
git push -u origin main
```

> **Safety check:** `.gitignore` already excludes `.env` and `node_modules/`, so your real API keys will never be pushed to GitHub.

---

## 4. Deploy to the web (Render — free & easiest)

This repo includes a `render.yaml` Blueprint for [Render](https://render.com/).

1. Push your code to GitHub (step 3).
2. Log into [Render](https://dashboard.render.com/) → **New** → **Blueprint** (or **Web Service**).
3. Connect your GitHub repo `setlist-to-spotify`.
4. Render will detect `render.yaml` (`buildCommand: npm install && npm run build`, `startCommand: npm start`).
5. Once Render creates your service and gives you its URL (e.g. `https://setlist-to-spotify.onrender.com`), set these environment variables in Render:
   - `SETLIST_FM_API_KEY` = your setlist.fm key
   - `SPOTIFY_CLIENT_ID` = your Spotify Client ID
   - `SPOTIFY_CLIENT_SECRET` = your Spotify Client Secret
   - `APP_URL` = `https://your-app.onrender.com` (no trailing slash)
   - `SPOTIFY_REDIRECT_URI` = `https://your-app.onrender.com/api/auth/callback`
6. Go back to your **Spotify Developer Dashboard → Settings → Redirect URIs** and add that exact production URL:
   `https://your-app.onrender.com/api/auth/callback`
7. Open your Render URL and you're live!

*(You can also deploy with the included `Dockerfile` to Railway, Fly.io, or Google Cloud Run.)*

---

## Project Structure

```text
├── server/
│   ├── index.js              # Express API + static hosting in production
│   ├── config.js             # Env config & defaults
│   ├── middleware/auth.js    # Signed HttpOnly cookie sessions
│   └── services/
│       ├── setlistfm.js      # setlist.fm search & last 5 setlists (5-min cache)
│       ├── aggregator.js     # Smart Setlist aggregation & concert flow sorting
│       └── spotify.js        # OAuth, token refresh, track matching, playlist creation
├── client/
│   ├── index.html
│   └── src/
│       ├── App.jsx
│       ├── api.js
│       ├── index.css
│       └── components/       # Header, ArtistSearch, SetlistPreview, TrackList, PlaylistModal
├── render.yaml               # Render.com Blueprint
└── Dockerfile                # Optional container deploy
```
