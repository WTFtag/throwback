# Throwback

A private, 2016-style photo app for a circle of friends (30 people, owner can raise to 40 or 50).
Open every year from April 1 to August 31. One filter: Summer '16.

- Static web app (no build step): `index.html`, `style.css`, `app.js`, `config.js`
- Installable from the browser (manifest + service worker + icons)
- Backend: Supabase (sign-in, Postgres with row level security, private photo storage, realtime)
- Hosting: Vercel (import this repo, framework preset "Other", no build command)

## Settings
- `config.js`: app name, bottom-bar style, Supabase URL and publishable key
- Database schema: `supabase/migrations/`

## Rules enforced by the database
- Only members (people with a profile) can see anything; the first member becomes the owner
- Joining fails when the circle is full
- Posting is allowed April to August (the owner can always post)
- People can edit their own captions and delete their own posts, comments and songs
