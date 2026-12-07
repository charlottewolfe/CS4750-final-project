// Run with the server running:  PORT=3055 node scripts/smoke-test.js
const base = (process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, "") + "/api";
let fails = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) fails++; };

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, headers: res.headers };
  };
}

(async () => {
  const a = client(), b = client(), anon = client();
  let r;

  r = await anon('GET', '/reviews/mine'); check('not logged in -> 401', r.status === 401);
  r = await anon('POST', '/auth/login', { username: 'mlopez', password: 'wrong' }); check('wrong password -> 401', r.status === 401);
  r = await anon('POST', '/auth/login', { username: "' OR 1=1 --", password: "' OR 1=1 --" }); check('SQL injection login -> 401', r.status === 401);

  // Two users logged in at once
  const [la, lb] = await Promise.all([
    a('POST', '/auth/login', { username: 'mlopez', password: 'TestPass#101' }),
    b('POST', '/auth/login', { username: 'jchen', password: 'TestPass#102' })]);
  check('user A login', la.status === 200 && la.body.username === 'mlopez', JSON.stringify(la.body));
  check('user B login', lb.status === 200 && lb.body.username === 'jchen');
  check('response never contains password', !JSON.stringify(la.body).includes('password'));
  r = await b('GET', '/auth/me'); check('sessions stay separate (B is jchen)', r.body.username === 'jchen');

  // Browse / search / sort / filter
  r = await anon('GET', '/releases?limit=5&sort=avg_rating&order=desc'); check('releases list + sort', r.status === 200 && r.body.rows.length === 5 && r.body.total >= 5, JSON.stringify(r.body).slice(0, 200));
  const avgs = r.body.rows.map((x) => Number(x.avg_rating)); check('sorted by avg_rating desc', avgs.every((v, i) => i === 0 || v <= avgs[i - 1]), avgs.join());
  r = await anon('GET', '/releases?q=a&kind=album'); check('search + kind filter', r.status === 200 && r.body.rows.every((x) => x.kind === 'album'));
  r = await anon('GET', "/releases?sort=name;DROP TABLE Review&order=desc&q=%27%20OR%201=1%20--"); check('injection in sort/q is harmless', r.status === 200);
  r = await anon('GET', '/releases?q=%25'); check('wildcard % treated literally', r.status === 200 && r.body.total === 0, String(r.body.total));
  r = await anon('GET', '/releases/1'); check('release detail with tracks', r.status === 200 && r.body.kind === 'album' && r.body.tracks.length > 0 && r.body.artists.length > 0, JSON.stringify(r.body).slice(0, 150));
  r = await anon('GET', '/releases/15'); check('song detail shows its album', r.status === 200 && r.body.kind === 'song');
  r = await anon('GET', '/releases/99999'); check('missing release -> 404', r.status === 404);
  r = await anon('GET', '/artists?q=the&sort=name'); check('artist search', r.status === 200);
  r = await anon('GET', '/artists/1'); check('artist detail', r.status === 200 && Array.isArray(r.body.releases));
  r = await anon('GET', '/genres'); check('genres', r.status === 200 && r.body.length > 0);
  r = await anon('GET', '/stats/top-releases'); check('analytics top releases', r.status === 200 && r.body.length > 0);
  r = await anon('GET', '/stats/genres'); check('analytics genres', r.status === 200);

  // Review CRUD + ownership, both users at the same time
  const [ra, rb] = await Promise.all([
    a('POST', '/releases/3/reviews', { rating: 4, comment: 'A says hi' }),
    b('POST', '/releases/3/reviews', { rating: 2, comment: 'B disagrees' })]);
  check('both users add reviews simultaneously', ra.status === 201 && rb.status === 201);
  r = await b('PUT', `/reviews/${ra.body.review_ID}`, { rating: 1, comment: 'hijack' }); check("B cannot edit A's review", r.status === 404);
  r = await b('DELETE', `/reviews/${ra.body.review_ID}`); check("B cannot delete A's review", r.status === 404);
  r = await a('PUT', `/reviews/${ra.body.review_ID}`, { rating: 5, comment: 'updated' }); check('A edits own review', r.status === 200);
  r = await a('POST', '/releases/3/reviews', { rating: 9 }); check('rating 9 rejected', r.status === 400);
  r = await a('POST', '/releases/3/reviews', { rating: 3, user_ID: 5 }); const spoof = r.body.review_ID;
  r = await a('GET', '/reviews/mine'); check('author comes from session, not request body', r.body.some((x) => x.review_ID === spoof));
  r = await anon('GET', '/releases/3/reviews'); check('read reviews of a release', r.status === 200 && r.body.length >= 2);
  r = await a('GET', '/export/my-reviews?format=csv'); check('CSV export', r.status === 200 && String(r.body).startsWith('release_name,rating'), String(r.body).slice(0, 80));
  r = await a('GET', '/export/my-reviews?format=json'); check('JSON export', r.status === 200 && Array.isArray(r.body));
  r = await a('DELETE', `/reviews/${ra.body.review_ID}`); check('A deletes own review', r.status === 200);
  await a('DELETE', `/reviews/${spoof}`); await b('DELETE', `/reviews/${rb.body.review_ID}`);

  // Lists
  r = await a('POST', '/lists', { list_name: 'Smoke list' }); check('create list', r.status === 201);
  r = await a('POST', '/lists', { list_name: 'Smoke list' }); check('duplicate list -> 409', r.status === 409);
  r = await a('POST', '/lists/Smoke%20list/items', { release_id: 2 }); check('add to list', r.status === 201);
  r = await a('POST', '/lists/Smoke%20list/items', { release_id: 99999 }); check('add missing release -> 404', r.status === 404);
  r = await b('GET', '/lists/Smoke%20list'); check("B cannot see A's list", r.status === 404);
  r = await a('GET', '/lists/Smoke%20list'); check('list contents', r.status === 200 && r.body.items.length === 1);
  r = await a('DELETE', '/lists/Smoke%20list/items/2'); check('remove from list', r.status === 200);
  r = await a('DELETE', '/lists/Smoke%20list'); check('delete list', r.status === 200);

  // Follows
  r = await a('POST', '/follows/mlopez'); check('cannot follow self', r.status === 400);
  r = await a('DELETE', '/follows/sophie_k'); r = await a('POST', '/follows/sophie_k'); check('follow', r.status === 201);
  r = await a('GET', '/follows'); check('following list', r.body.following.some((x) => x.username === 'sophie_k'));
  r = await a('DELETE', '/follows/sophie_k'); check('unfollow', r.status === 200);
  r = await a('GET', '/feed'); check('feed', r.status === 200);

  // Admin vs normal
  r = await b('POST', '/artists', { name: 'X', type: 'band', genre_id: 1 }); check('non-admin cannot add artist -> 403', r.status === 403);
  r = await a('POST', '/artists', { name: 'Smoke Band', type: 'band', genre_id: 1 }); check('admin adds artist', r.status === 201);
  const aid = r.body.artist_ID;
  r = await a('POST', '/releases', { kind: 'song', name: 'Smoke Song', genre_id: 1, length_time: '00:03:21', artist_ids: [aid] }); check('admin adds song', r.status === 201, JSON.stringify(r.body));
  const rid = r.body.release_ID;
  r = await a('PUT', `/releases/${rid}`, { name: 'Smoke Song v2', genre_id: 1, length_time: '00:03:30', artist_ids: [aid] }); check('admin updates song', r.status === 200, JSON.stringify(r.body));
  r = await anon('GET', `/releases/${rid}`); check('update visible', r.body.name === 'Smoke Song v2' && r.body.length_time === '00:03:30');
  r = await a('DELETE', `/releases/${rid}`); check('admin deletes song', r.status === 200);
  r = await a('DELETE', `/artists/${aid}`); check('admin deletes artist', r.status === 200);

  // Register, profile, delete account
  const uname = 'smoke' + Date.now();
  const c = client();
  r = await c('POST', '/auth/register', { username: uname, password: 'short', email: 'a@b.co', first_name: 'S', last_name: 'T' }); check('short password rejected', r.status === 400);
  r = await c('POST', '/auth/register', { username: uname, password: 'longenough1', email: `${uname}@example.com`, first_name: 'S', last_name: 'T' }); check('register', r.status === 201);
  r = await c('POST', '/auth/register', { username: uname, password: 'longenough1', email: `${uname}@example.com`, first_name: 'S', last_name: 'T' }); check('duplicate username -> 409', r.status === 409);
  r = await c('PUT', '/auth/me', { first_name: 'Sam', last_name: 'T', email: `${uname}@example.com`, phone_number: '555' }); check('update profile', r.status === 200);
  r = await c('DELETE', '/auth/me', { password: 'wrongwrong' }); check('delete account needs right password', r.status === 403);
  r = await c('DELETE', '/auth/me', { password: 'longenough1' }); check('delete own account', r.status === 200);
  r = await c('GET', '/auth/me'); check('logged out after delete', r.status === 401);
  r = await a('POST', '/auth/logout'); r = await a('GET', '/auth/me'); check('logout works', r.status === 401);

  console.log(fails ? `\n${fails} FAILED` : '\nAll checks passed');
  process.exit(fails ? 1 : 0);
})();
