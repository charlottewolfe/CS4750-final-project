const express = require('express');
const pool = require('../db');
const { wrap, HttpError, requireLogin, toInt, cleanStr } = require('../util');

const router = express.Router();

/* ---------- Public profile (no email, phone or password) ---------- */
router.get('/users/:username', wrap(async (req, res) => {
  const [[u]] = await pool.execute(
    `SELECT u.user_ID, u.username, u.first_name, u.last_name, u.\`rank\`,
            (SELECT COUNT(*) FROM \`Review\` WHERE user_ID = u.user_ID) AS review_count,
            (SELECT COUNT(*) FROM \`Follows\` WHERE following_userID = u.user_ID) AS followers,
            (SELECT COUNT(*) FROM \`Follows\` WHERE follower_userID = u.user_ID) AS following
       FROM \`User\` u WHERE u.username = ?`, [req.params.username]);
  if (!u) throw new HttpError(404, 'User not found.');
  res.json(u);
}));

/* ---------- Lists (each list belongs to the logged-in user) ---------- */
router.get('/lists', requireLogin, wrap(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT l.list_name, l.date_created, COUNT(c.release_ID) AS item_count
       FROM \`List\` l LEFT JOIN \`List_Items\` c ON c.user_ID = l.user_ID AND c.list_name = l.list_name
      WHERE l.user_ID = ? GROUP BY l.list_name, l.date_created ORDER BY l.date_created DESC, l.list_name`, [req.session.user.user_ID]);
  res.json(rows);
}));

router.post('/lists', requireLogin, wrap(async (req, res) => {
  const name = cleanStr((req.body || {}).list_name, 'list_name', { max: 100 });
  try {
    await pool.execute('INSERT INTO `List` (user_ID, list_name, date_created) VALUES (?,?,CURDATE())', [req.session.user.user_ID, name]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'You already have a list with that name.');
    throw e;
  }
  res.status(201).json({ list_name: name });
}));

router.get('/lists/:name', requireLogin, wrap(async (req, res) => {
  const uid = req.session.user.user_ID;
  const [[list]] = await pool.execute('SELECT list_name, date_created FROM `List` WHERE user_ID=? AND list_name=?', [uid, req.params.name]);
  if (!list) throw new HttpError(404, 'List not found.');
  const [items] = await pool.execute(
    `SELECT r.release_ID, r.name, r.release_date,
            CASE WHEN al.release_ID IS NOT NULL THEN 'album' ELSE 'song' END AS kind
       FROM \`List_Items\` c JOIN \`Release\` r ON r.release_ID = c.release_ID
       LEFT JOIN \`Album\` al ON al.release_ID = r.release_ID
      WHERE c.user_ID = ? AND c.list_name = ? ORDER BY r.name`, [uid, req.params.name]);
  res.json({ ...list, items });
}));

router.delete('/lists/:name', requireLogin, wrap(async (req, res) => {
  const [r] = await pool.execute('DELETE FROM `List` WHERE user_ID=? AND list_name=?', [req.session.user.user_ID, req.params.name]);
  if (!r.affectedRows) throw new HttpError(404, 'List not found.');
  res.json({ ok: true });
}));

router.post('/lists/:name/items', requireLogin, wrap(async (req, res) => {
  const uid = req.session.user.user_ID;
  const [[list]] = await pool.execute('SELECT 1 AS ok FROM `List` WHERE user_ID=? AND list_name=?', [uid, req.params.name]);
  if (!list) throw new HttpError(404, 'List not found.');
  const rid = toInt((req.body || {}).release_id, 'release_id');
  try {
    await pool.execute('INSERT INTO `List_Items` (user_ID, list_name, release_ID) VALUES (?,?,?)', [uid, req.params.name, rid]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That release is already in the list.');
    if (e.code === 'ER_NO_REFERENCED_ROW_2') throw new HttpError(404, 'Release not found.');
    throw e;
  }
  res.status(201).json({ ok: true });
}));

router.delete('/lists/:name/items/:releaseId', requireLogin, wrap(async (req, res) => {
  const [r] = await pool.execute('DELETE FROM `List_Items` WHERE user_ID=? AND list_name=? AND release_ID=?',
    [req.session.user.user_ID, req.params.name, toInt(req.params.releaseId, 'releaseId')]);
  if (!r.affectedRows) throw new HttpError(404, 'Item not found in that list.');
  res.json({ ok: true });
}));

/* ---------- Follows ---------- */
router.get('/follows', requireLogin, wrap(async (req, res) => {
  const uid = req.session.user.user_ID;
  const [following] = await pool.execute(
    `SELECT u.username, u.first_name, u.last_name FROM \`Follows\` f JOIN \`User\` u ON u.user_ID = f.following_userID
      WHERE f.follower_userID = ? ORDER BY u.username`, [uid]);
  const [followers] = await pool.execute(
    `SELECT u.username, u.first_name, u.last_name FROM \`Follows\` f JOIN \`User\` u ON u.user_ID = f.follower_userID
      WHERE f.following_userID = ? ORDER BY u.username`, [uid]);
  res.json({ following, followers });
}));

router.post('/follows/:username', requireLogin, wrap(async (req, res) => {
  const [[target]] = await pool.execute('SELECT user_ID FROM `User` WHERE username=?', [req.params.username]);
  if (!target) throw new HttpError(404, 'User not found.');
  if (target.user_ID === req.session.user.user_ID) throw new HttpError(400, 'You cannot follow yourself.');
  try {
    await pool.execute('INSERT INTO `Follows` (follower_userID, following_userID) VALUES (?,?)', [req.session.user.user_ID, target.user_ID]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'You already follow that user.');
    throw e;
  }
  res.status(201).json({ ok: true });
}));

router.delete('/follows/:username', requireLogin, wrap(async (req, res) => {
  const [r] = await pool.execute(
    `DELETE f FROM \`Follows\` f JOIN \`User\` u ON u.user_ID = f.following_userID
      WHERE f.follower_userID = ? AND u.username = ?`, [req.session.user.user_ID, req.params.username]);
  if (!r.affectedRows) throw new HttpError(404, 'You do not follow that user.');
  res.json({ ok: true });
}));

// Reviews written by people I follow
router.get('/feed', requireLogin, wrap(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT rv.review_ID, rv.rating, rv.comment, rv.date_created, u.username, r.release_ID, r.name AS release_name
       FROM \`Follows\` f JOIN \`Review\` rv ON rv.user_ID = f.following_userID
       JOIN \`User\` u ON u.user_ID = rv.user_ID JOIN \`Release\` r ON r.release_ID = rv.release_ID
      WHERE f.follower_userID = ? ORDER BY rv.date_created DESC LIMIT 50`, [req.session.user.user_ID]);
  res.json(rows);
}));

module.exports = router;
