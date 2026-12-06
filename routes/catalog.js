const express = require('express');
const pool = require('../db');
const { wrap, HttpError, requireAdmin, toInt, cleanStr, likeTerm, pageParams, sortParams } = require('../util');

const router = express.Router();

/* ---------- Genres ---------- */
router.get('/genres', wrap(async (req, res) => {
  const [rows] = await pool.execute('SELECT genre_ID, name FROM `Genre` ORDER BY name');
  res.json(rows);
}));

/* ---------- Artists ---------- */
const ARTIST_SORT = { name: 'a.name', start_date: 'a.start_date', region: 'a.region' };

router.get('/artists', wrap(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const { col, dir } = sortParams(req.query, ARTIST_SORT, 'name');
  const where = [], args = [];
  if (req.query.q) { where.push('a.name LIKE ?'); args.push(likeTerm(req.query.q)); }
  if (req.query.type) { where.push('a.type = ?'); args.push(String(req.query.type)); }
  if (req.query.genre_id) { where.push('a.genre_ID = ?'); args.push(toInt(req.query.genre_id, 'genre_id')); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM \`Artist\` a ${w}`, args);
  const [rows] = await pool.query(
    `SELECT a.artist_ID, a.name, a.type, a.start_date, a.end_date, a.gender, a.region, g.name AS genre
       FROM \`Artist\` a JOIN \`Genre\` g ON g.genre_ID = a.genre_ID ${w}
       ORDER BY ${col} ${dir}, a.artist_ID LIMIT ? OFFSET ?`, [...args, limit, offset]);
  res.json({ total, rows });
}));

router.get('/artists/:id', wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const [[artist]] = await pool.execute(
    `SELECT a.*, g.name AS genre FROM \`Artist\` a JOIN \`Genre\` g ON g.genre_ID = a.genre_ID WHERE a.artist_ID = ?`, [id]);
  if (!artist) throw new HttpError(404, 'Artist not found.');
  const [releases] = await pool.execute(
    `SELECT r.release_ID, r.name, r.release_date, YEAR(r.release_date) AS release_year,
            CASE WHEN al.release_ID IS NOT NULL THEN 'album' ELSE 'song' END AS kind
       FROM \`Makes\` m JOIN \`Release\` r ON r.release_ID = m.release_ID
       LEFT JOIN \`Album\` al ON al.release_ID = r.release_ID
      WHERE m.artist_ID = ? ORDER BY r.release_date DESC`, [id]);
  res.json({ ...artist, releases });
}));

const artistFields = (b) => {
  const type = cleanStr(b.type, 'type', { max: 20 });
  if (!['band', 'individual'].includes(type)) throw new HttpError(400, "type must be 'band' or 'individual'.");
  return [
    cleanStr(b.name, 'name'), type,
    cleanStr(b.start_date, 'start_date', { max: 10, required: false }),
    cleanStr(b.end_date, 'end_date', { max: 10, required: false }),
    cleanStr(b.gender, 'gender', { max: 20, required: false }),
    cleanStr(b.region, 'region', { max: 100, required: false }),
    toInt(b.genre_id, 'genre_id'),
  ];
};

router.post('/artists', requireAdmin, wrap(async (req, res) => {
  const [r] = await pool.execute(
    'INSERT INTO `Artist` (name,type,start_date,end_date,gender,region,genre_ID) VALUES (?,?,?,?,?,?,?)', artistFields(req.body || {}));
  res.status(201).json({ artist_ID: r.insertId });
}));

router.put('/artists/:id', requireAdmin, wrap(async (req, res) => {
  const [r] = await pool.execute(
    'UPDATE `Artist` SET name=?,type=?,start_date=?,end_date=?,gender=?,region=?,genre_ID=? WHERE artist_ID=?',
    [...artistFields(req.body || {}), toInt(req.params.id)]);
  if (!r.affectedRows) throw new HttpError(404, 'Artist not found.');
  res.json({ ok: true });
}));

router.delete('/artists/:id', requireAdmin, wrap(async (req, res) => {
  const [r] = await pool.execute('DELETE FROM `Artist` WHERE artist_ID=?', [toInt(req.params.id)]);
  if (!r.affectedRows) throw new HttpError(404, 'Artist not found.');
  res.json({ ok: true });
}));

/* ---------- Releases (albums and songs) ---------- */
const REL_SORT = { name: 'r.name', release_date: 'r.release_date', release_year: 'r.release_date', avg_rating: 'avg_rating', review_count: 'review_count' };

router.get('/releases', wrap(async (req, res) => {
  const { limit, offset } = pageParams(req.query);
  const { col, dir } = sortParams(req.query, REL_SORT, 'name');
  const where = [], args = [];
  if (req.query.q) {
    where.push(`(r.name LIKE ? OR EXISTS (SELECT 1 FROM \`Makes\` m JOIN \`Artist\` ar ON ar.artist_ID = m.artist_ID
                                          WHERE m.release_ID = r.release_ID AND ar.name LIKE ?))`);
    args.push(likeTerm(req.query.q), likeTerm(req.query.q));
  }
  if (req.query.kind === 'album') where.push('al.release_ID IS NOT NULL');
  else if (req.query.kind === 'song') where.push('al.release_ID IS NULL');
  else if (req.query.kind) throw new HttpError(400, "kind must be 'album' or 'song'.");
  if (req.query.genre_id) { where.push('r.genre_ID = ?'); args.push(toInt(req.query.genre_id, 'genre_id')); }
  if (req.query.artist_id) {
    where.push('EXISTS (SELECT 1 FROM `Makes` m WHERE m.release_ID = r.release_ID AND m.artist_ID = ?)');
    args.push(toInt(req.query.artist_id, 'artist_id'));
  }
  if (req.query.min_rating) { where.push('(SELECT AVG(rv.rating) FROM `Review` rv WHERE rv.release_ID = r.release_ID) >= ?'); args.push(Number(req.query.min_rating) || 0); }
  const from = `FROM \`Release\` r JOIN \`Genre\` g ON g.genre_ID = r.genre_ID LEFT JOIN \`Album\` al ON al.release_ID = r.release_ID`;
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total ${from} ${w}`, args);
  const [rows] = await pool.query(
    `SELECT r.release_ID, r.name, r.release_date, YEAR(r.release_date) AS release_year, r.country, g.name AS genre,
            CASE WHEN al.release_ID IS NOT NULL THEN 'album' ELSE 'song' END AS kind,
            (SELECT GROUP_CONCAT(ar.name ORDER BY ar.name SEPARATOR ', ') FROM \`Makes\` m
               JOIN \`Artist\` ar ON ar.artist_ID = m.artist_ID WHERE m.release_ID = r.release_ID) AS artists,
            (SELECT ROUND(AVG(rv.rating), 2) FROM \`Review\` rv WHERE rv.release_ID = r.release_ID) AS avg_rating,
            (SELECT COUNT(*) FROM \`Review\` rv WHERE rv.release_ID = r.release_ID) AS review_count
       ${from} ${w} ORDER BY ${col} ${dir}, r.release_ID LIMIT ? OFFSET ?`, [...args, limit, offset]);
  res.json({ total, rows });
}));

router.get('/releases/:id', wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const [[rel]] = await pool.execute(
    `SELECT r.*, YEAR(r.release_date) AS release_year, g.name AS genre, al.album_type, s.length_time,
            CASE WHEN al.release_ID IS NOT NULL THEN 'album' ELSE 'song' END AS kind,
            (SELECT ROUND(AVG(rv.rating), 2) FROM \`Review\` rv WHERE rv.release_ID = r.release_ID) AS avg_rating,
            (SELECT COUNT(*) FROM \`Review\` rv WHERE rv.release_ID = r.release_ID) AS review_count
       FROM \`Release\` r JOIN \`Genre\` g ON g.genre_ID = r.genre_ID
       LEFT JOIN \`Album\` al ON al.release_ID = r.release_ID
       LEFT JOIN \`Song\` s ON s.release_ID = r.release_ID
      WHERE r.release_ID = ?`, [id]);
  if (!rel) throw new HttpError(404, 'Release not found.');
  const [artists] = await pool.execute(
    `SELECT a.artist_ID, a.name FROM \`Makes\` m JOIN \`Artist\` a ON a.artist_ID = m.artist_ID WHERE m.release_ID = ? ORDER BY a.name`, [id]);
  let tracks = [], albums = [];
  if (rel.kind === 'album') {
    [tracks] = await pool.execute(
      `SELECT r.release_ID, r.name, s.length_time FROM \`In_Album\` i JOIN \`Song\` s ON s.release_ID = i.song_releaseID
        JOIN \`Release\` r ON r.release_ID = s.release_ID WHERE i.album_releaseID = ? ORDER BY r.release_ID`, [id]);
  } else {
    [albums] = await pool.execute(
      `SELECT r.release_ID, r.name FROM \`In_Album\` i JOIN \`Release\` r ON r.release_ID = i.album_releaseID WHERE i.song_releaseID = ?`, [id]);
  }
  res.json({ ...rel, artists, tracks, albums });
}));

// Admin: create / update / delete a release together with its Album or Song row and its artists
const releaseFields = (b) => {
  const kind = b.kind;
  if (!['album', 'song'].includes(kind)) throw new HttpError(400, "kind must be 'album' or 'song'.");
  const country = cleanStr(b.country, 'country', { max: 2, required: false });
  const artistIds = Array.isArray(b.artist_ids) ? b.artist_ids.map((x) => toInt(x, 'artist_ids')) : [];
  if (!artistIds.length) throw new HttpError(400, 'At least one artist is required.');
  return {
    kind, artistIds,
    base: [cleanStr(b.name, 'name'), country, cleanStr(b.release_date, 'release_date', { max: 10, required: false }), toInt(b.genre_id, 'genre_id')],
    albumType: kind === 'album' ? cleanStr(b.album_type, 'album_type', { max: 20 }) : null,
    length: kind === 'song' ? cleanStr(b.length_time, 'length_time', { max: 8 }) : null,
    albumIds: kind === 'song' && Array.isArray(b.album_ids) ? b.album_ids.map((x) => toInt(x, 'album_ids')) : [],
  };
};

router.post('/releases', requireAdmin, wrap(async (req, res) => {
  const f = releaseFields(req.body || {});
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.execute('INSERT INTO `Release` (name,country,release_date,genre_ID) VALUES (?,?,?,?)', f.base);
    const id = r.insertId;
    if (f.kind === 'album') await conn.execute('INSERT INTO `Album` (release_ID, album_type) VALUES (?,?)', [id, f.albumType]);
    else {
      await conn.execute('INSERT INTO `Song` (release_ID, length_time) VALUES (?,?)', [id, f.length]);
      for (const a of f.albumIds) await conn.execute('INSERT INTO `In_Album` (song_releaseID, album_releaseID) VALUES (?,?)', [id, a]);
    }
    for (const a of f.artistIds) await conn.execute('INSERT INTO `Makes` (release_ID, artist_ID) VALUES (?,?)', [id, a]);
    await conn.commit();
    res.status(201).json({ release_ID: id });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

router.put('/releases/:id', requireAdmin, wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const b = req.body || {};
  const [[cur]] = await pool.execute(
    'SELECT (SELECT COUNT(*) FROM `Album` WHERE release_ID=?) AS is_album, (SELECT COUNT(*) FROM `Song` WHERE release_ID=?) AS is_song', [id, id]);
  if (!cur.is_album && !cur.is_song) throw new HttpError(404, 'Release not found.');
  const f = releaseFields({ ...b, kind: cur.is_album ? 'album' : 'song' });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('UPDATE `Release` SET name=?, country=?, release_date=?, genre_ID=? WHERE release_ID=?', [...f.base, id]);
    if (f.kind === 'album') await conn.execute('UPDATE `Album` SET album_type=? WHERE release_ID=?', [f.albumType, id]);
    else await conn.execute('UPDATE `Song` SET length_time=? WHERE release_ID=?', [f.length, id]);
    await conn.execute('DELETE FROM `Makes` WHERE release_ID=?', [id]);
    for (const a of f.artistIds) await conn.execute('INSERT INTO `Makes` (release_ID, artist_ID) VALUES (?,?)', [id, a]);
    await conn.commit();
    res.json({ ok: true });
  } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
}));

router.delete('/releases/:id', requireAdmin, wrap(async (req, res) => {
  const [r] = await pool.execute('DELETE FROM `Release` WHERE release_ID=?', [toInt(req.params.id)]);
  if (!r.affectedRows) throw new HttpError(404, 'Release not found.');
  res.json({ ok: true });
}));

/* ---------- Analytics ---------- */
router.get('/stats/top-releases', wrap(async (req, res) => {
  const minReviews = Math.max(parseInt(req.query.min_reviews, 10) || 1, 1);
  const [rows] = await pool.query(
    `SELECT r.release_ID, r.name, ROUND(AVG(rv.rating), 2) AS avg_rating, COUNT(*) AS review_count
       FROM \`Review\` rv JOIN \`Release\` r ON r.release_ID = rv.release_ID
      GROUP BY r.release_ID, r.name HAVING COUNT(*) >= ? ORDER BY avg_rating DESC, review_count DESC LIMIT 10`, [minReviews]);
  res.json(rows);
}));

router.get('/stats/genres', wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT g.name AS genre, COUNT(rv.review_ID) AS review_count, ROUND(AVG(rv.rating), 2) AS avg_rating
       FROM \`Genre\` g LEFT JOIN \`Release\` r ON r.genre_ID = g.genre_ID LEFT JOIN \`Review\` rv ON rv.release_ID = r.release_ID
      GROUP BY g.genre_ID, g.name ORDER BY review_count DESC, g.name`);
  res.json(rows);
}));

module.exports = router;
