# Music App Backend (CS 4750)

Express API over the shared Cloud SQL MySQL database `music_app`. The browser never talks to the database. Every action goes through this server, which uses parameterized queries only.

## Run it
1. Install Node 18 or newer.
2. `npm install`
3. Copy `.env.example` to `.env` and fill it in (database user/password come from Charlotte, never commit `.env`).
4. **Once**, after the sample data is loaded: `npm run hash-passwords` (turns the plaintext seed passwords into bcrypt hashes; seed users can only log in after this).
5. `npm start`, then open http://localhost:3000
6. `npm test` (with the server running) runs 56 checks.

### Letting your computer reach Cloud SQL
In the Google Cloud console: SQL > `music-app-db` > Connections > Networking > Authorized networks > Add network. Add the public IP of every computer that runs this server (search "what is my IP"). The instance IP is in `.env` as `DB_HOST`. If the instance requires SSL, set `DB_SSL=true`.

## Front end
Put the built or plain HTML/JS files in `public/` and they are served at `/`. If the front end runs on a different origin (for example a dev server), set `FRONTEND_ORIGIN` in `.env` and send requests with `credentials: 'include'`. Login uses a session cookie, so no tokens to store.

All requests and responses are JSON. Errors look like `{ "error": "message" }` with a normal status code (400, 401, 403, 404, 409).

## API

| Method and path | Who | What |
|---|---|---|
| POST `/api/auth/register` | anyone | body: username, password (8 to 72), email, first_name, last_name, phone_number? |
| POST `/api/auth/login` | anyone | body: username, password |
| POST `/api/auth/logout` | anyone | |
| GET `/api/auth/me` | logged in | my profile |
| PUT `/api/auth/me` | logged in | body: first_name, last_name, email, phone_number?, and optionally current_password + new_password |
| DELETE `/api/auth/me` | logged in | body: password. Deletes my account and my data |
| GET `/api/genres` | anyone | all genres |
| GET `/api/artists` | anyone | query: q, type (band or individual), genre_id, sort (name, start_date, region), order, limit, offset |
| GET `/api/artists/:id` | anyone | artist plus their releases |
| POST, PUT, DELETE `/api/artists[/:id]` | admin | body: name, type, start_date?, end_date?, gender?, region?, genre_id |
| GET `/api/releases` | anyone | query: q (title or artist), kind (album or song), genre_id, artist_id, min_rating, sort (name, release_date, release_year, avg_rating, review_count), order, limit, offset. Returns `{ total, rows }`. Each row has `release_year` (show this, many dates are year-only with January 1 as a placeholder) |
| GET `/api/releases/:id` | anyone | details, artists, tracks (album) or albums (song), average rating |
| POST, PUT, DELETE `/api/releases[/:id]` | admin | body: kind, name, country?, release_date?, genre_id, artist_ids[], plus album_type (album) or length_time and album_ids[] (song) |
| GET `/api/releases/:id/reviews` | anyone | query: sort (date, rating), order, limit, offset |
| POST `/api/releases/:id/reviews` | logged in | body: rating (1 to 5), comment? |
| GET `/api/reviews/mine` | logged in | my reviews |
| PUT, DELETE `/api/reviews/:id` | owner only | body for PUT: rating, comment? |
| GET `/api/lists` | logged in | my lists |
| POST `/api/lists` | logged in | body: list_name |
| GET, DELETE `/api/lists/:name` | owner only | list with items, or delete it |
| POST `/api/lists/:name/items` | owner only | body: release_id |
| DELETE `/api/lists/:name/items/:releaseId` | owner only | |
| GET `/api/follows` | logged in | who I follow and my followers |
| POST, DELETE `/api/follows/:username` | logged in | follow or unfollow |
| GET `/api/feed` | logged in | recent reviews from people I follow |
| GET `/api/users/:username` | anyone | public profile (no email, phone or password) |
| GET `/api/export/my-reviews?format=csv or json` | logged in | download my reviews |
| GET `/api/stats/top-releases`, `/api/stats/genres` | anyone | analytics |

Requirement coverage: retrieve (browse, detail), add (register, reviews, lists, follows), update (reviews, profile, catalog), delete (reviews, lists, follows, account), plus search, filter, sort and export.

## Security built in
- **Application level:** passwords hashed with bcrypt; session cookie is httpOnly; login is throttled; the logged-in user's id always comes from the session, never from the request, so nobody can write or change someone else's reviews or lists; the catalog (artists, releases) can only be edited by usernames in `ADMIN_USERNAMES`; responses never include password hashes; server errors never leak SQL.
- **SQL injection:** every value is a bound parameter. Sort columns come from a fixed allow-list, and search text has its wildcards escaped.
- **Database level (Charlotte):** run the app with its own MySQL user that has only `SELECT, INSERT, UPDATE, DELETE` on `music_app`. No `DROP`, `CREATE` or `ALTER`. The schema can only be changed with the admin accounts.

## Notes
- Sessions are kept in server memory, so restarting the server logs everyone out. That is fine for a class demo.
- Tested against a local MariaDB 10.11 loaded with the project's `schema.sql` and `seed.sql`. Run `npm test` once against the real instance to confirm.
