# Throwback

A private, 2016-style photo app for a circle of friends (30 people, owner can raise to 40 or 50).
Open every year from April 1 to August 31. One filter: Summer '16.

- Static web app (no build step): `index.html`, `style.css`, `app.js`, `config.js`
- Live camera: `camera.js`, face masks drawn in `masks.js`, the photo filter in `filter.js`
- Face tracking: MediaPipe Face Landmarker, bundled in `vendor/mediapipe-1.5.0` (Apache 2.0) and loaded when someone picks a mask. It runs on the phone; the content security policy in `vercel.json` blocks its usage reporting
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
- Stories can be watched for 24 hours; only the author sees who watched
- Messages are readable only by the two people in the chat; a photo sent in a chat can be loaded until its recipient opens it
- The sender's app deletes expired stories and opened photos from storage the next time it runs
