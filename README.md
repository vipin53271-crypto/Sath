# साथ (Saath) — full handover

**हिंदी में छोटा सार:** यह साथ ऐप का पूरा कोड है — जो साइट पर चल रहा है वही फ़ाइलें, डेटाबेस का पूरा SQL, और एक README। साइट चलती है https://saath-156ec9.surge.sh पर और डेटा रहता है Supabase प्रोजेक्ट `ugbvqakzidejozqlqbls` में। फ़्रंट-एंड में सिर्फ़ publishable key जाती है। service-role key, डेटाबेस पासवर्ड, Surge पासवर्ड और एडमिन पासवर्ड — ये कभी फ़्रंट-एंड में न डालें। सबसे ज़रूरी बात: पासवर्ड की जाँच और व्यू की गिनती सर्वर (डेटाबेस) पर ही रहे, ब्राउज़र में नहीं।

---

## What this app is

Saath is a small private-sharing app. The owner (one admin) makes "rooms". Each room holds one photo, video or link, has its own password and its own view limit, and gets its own secret link. Whoever gets the link opens the viewer page, types the password, and sees the item. The owner can see when it was opened, from which device, and can chat with the guest inside the room.

If a guest types the wrong password, they do not see an error. They see a decoy: either an album of ordinary photos, or a link to another page. The owner chooses this per room, when the room is made.

Two pages, one codebase:

| File | What it is |
| --- | --- |
| `index.html` + `viewer.js` + `style.css` | The viewer page. This is what a guest opens from a room link (`/?t=TOKEN`). No login, no admin controls. |
| `admin.html` + `app.js` + `admin.css` | The owner's admin panel (`/admin.html`). Sign in with the admin email + password. |
| `config.js` | The Supabase URL, the publishable key, and the admin email. Public by design. |
| `manifest.webmanifest`, `img/` | App icon and install metadata (icons, logo, banner, favicons). |
| `logo-data.js` | The header mark used on both pages, as a base64 image. Separate from the app icons in `img/`. |
| `database/` | Every table, function, policy and storage rule, as runnable SQL. |

The front end is plain HTML/CSS/JavaScript with the Supabase JS library loaded from a CDN. There is no build step: what is in `frontend/` is exactly what is served.

## Where it lives

- Live site: **https://saath-156ec9.surge.sh** (admin at **/admin.html**)
- Backend: the existing **Supabase project `ugbvqakzidejozqlqbls`**
- Storage buckets: `items` (private — room media and chat attachments) and `decoy` (public — the decoy album photos)

## How the pieces fit

1. The admin signs in with Supabase Auth. There is exactly one user, `admin@saath.app`. Its password is checked by Supabase Auth itself.
2. Creating a room calls the Postgres function `create_room(...)`. The room's password is stored in the `items` table. The link token is a random 6-byte hex string.
3. A guest opens `/?t=TOKEN`. The viewer calls `open_item(token, password, ...)`. That function checks the password **in the database**, checks the view limit, writes an access log row, creates a short-lived grant, and returns the item — or, on a wrong password, returns `status: 'decoy'` with the decoy mode and that room's decoy cards.
4. Every later viewer action (chat, video progress, presence) passes that grant secret, not the password. Grants expire on their own.
5. Seen / delivered / presence: the viewer updates its own messages and pings `viewer_ping`; the admin panel pings `host_ping` / `host_ping_all`. Message rows carry `seen_at` and `delivered_at`.

## Set it up on Supabase

1. Create a project (or reuse `ugbvqakzidejozqlqbls`).
2. Run the SQL files in `database/` in this order, in the Supabase SQL editor:
   - `01_schema.sql` — tables, keys, indexes
   - `02_functions.sql` — every RPC the app calls
   - `03_policies.sql` — row-level security policies on the public tables
   - `04_storage.sql` — the two buckets and their storage policies
   - `05_grants.sql` — the table grants the client roles need
   The `extensions` line needs `pgcrypto` (for password hashing and random tokens), which Supabase has by default.
3. Create the admin user by hand in Authentication → Users: email `admin@saath.app` with a password you choose. The password is never stored in this codebase.
4. Put the project URL and the **publishable** key into `config.js`, and the admin email if it differs.
5. Serve the files (see Deploy).

## Keys: public and secret

- **Publishable / anon key — public.** It ships to every browser. It is in `config.js`. It is safe because every privileged action is enforced in Postgres (RLS plus `security definer` functions).
- **service_role key — secret.** It bypasses RLS. It must never appear in the front end, in this repository, or in a browser.
- **Database password, Surge password, the admin account password — secret.** They stay with the owner. None of them are in this handover.

If you ever need the service_role key for a server-side script, take it from the Supabase dashboard and keep it out of the repo.

## Deploy

The site is a static folder. Any static host works.

With Surge (what is used now):

```bash
npm i -g surge
surge ./frontend saath-156ec9.surge.sh
```

Keep the same domain if the owner's existing room links must keep working — the links are built from the page's own origin, so a new domain means new links in the admin panel.

## The one thing that must not break

**The password check and the view count must stay on the server.**

- The room password is checked inside `open_item()` in Postgres. Never move that check into JavaScript, and never send the stored password to the browser.
- The view limit is counted inside `open_item()` in the same transaction that creates the grant. If you move counting into the browser, a guest can refresh past the limit.
- The decoy is decided by the server too: a wrong password gets a `decoy` response with only that room's decoy cards. The real item's media path is never sent on a wrong password.

Everything else — colours, layout, extra features — is free to change.

## Security notes for a developer

- The policies in `database/03_policies.sql` are written for a **single-owner app**: any signed-in account can read and write the admin tables. Today there is exactly one account (`admin@saath.app`). If you ever let a second person sign in, tighten those policies to `auth.uid() = created_by` (items) or join through the item, otherwise the second account sees the first one's rooms.
- Room passwords are stored as plain text in `items.password` because the owner needs to read them back in the panel. That is a deliberate trade-off for a one-person app. If that changes, store a hash instead and drop the "show password" feature.
- The `items.token` is a 12-character hex string. It is the only thing protecting a room link, so keep it random and keep the view limit enforced server-side.
- Grants created by `open_item()` expire after 45 minutes and are checked by every viewer RPC.

## Notes for whoever edits this next

- The admin panel is mobile-first, like the original design. On a wide desktop window it stretches full width; a `max-width` container would centre it if wanted.
- Chat controls (message detail with sent/delivered/seen, and delete) exist only in the admin panel. The viewer page must never get them.
- `database/02_functions.sql` contains the current `create_room` with the decoy arguments. An older 7-argument version may still exist in a live database; it is unused by this code and can be dropped with `drop function if exists public.create_room(uuid, text, text, text, integer, text, text);`
- Admin actions that change things (create room, delete room, rotate a room link, uploads, opening a chat) ask for the admin password again. `verify_admin_password()` checks it against the signed-in Supabase Auth user, so it is the same password as the login. One deliberate exception: deleting a single chat message does not ask again. The owner wanted fewer prompts, so that stays as it is. If you want the prompt back, route `log_delete` calls through the same `verify_admin_password()` gate the other actions use.
- `database/migration-2026-12-30-v3.sql` is the exact migration that added the v3 features (per-room decoy mode and link, decoy card selection, delivered timestamps, host presence). `01`–`05` describe the finished state; the migration is kept for history.
- `database/migration-2026-12-30-v4.sql` is the v4 migration: rotate a room link, delete a single chat message, edit a room's link, and mark a chat as seen. It replaces `room_update` with a six-argument version (`p_link_url` added). When a function gains an argument, drop the old signature in the same transaction (`drop function if exists public.room_update(uuid, text, text, integer, boolean);`), otherwise PostgREST cannot choose between the two and every call fails with "could not choose the best candidate function".
- The logo in `frontend/img/icon-1024.png` (and the original in `logo-source/`) is the owner's own artwork. The header mark on both pages comes from `frontend/logo-data.js` and is a different piece of art from the app icons, so the app currently carries two marks: the one in the header and the one on the icon.
