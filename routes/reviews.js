const express = require('express');
const pool = require('../db');
const { wrap, HttpError, requireLogin, toInt, cleanStr, pageParams, sortParams } = require('../util');

const router = express.Router();

const ratingOf = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new HttpError(400, 'rating must be a whole number from 1 to 5.');
  return n;
};

const REVIEW_SORT = { date: 'rv.date_created', rating: 'rv.rating' };

// Everyone can read reviews of a release
router.get('/releases/:id/reviews', wrap(async (req, res) => {
  const id = toInt(req.params.id);
  const { limit, offset } = pageParams(req.query);
  const { col, dir } = sortParams({ sort: req.query.sort || 'date', order: req.query.order || 'desc' }, REVIEW_SORT, 'date');
  const [rows] = await pool.query(
    `SELECT rv.review_ID, rv.rating, rv.comment, rv.date_created, u.username
       FROM \`Review\` rv JOIN \`User\` u ON u.user_ID = rv.user_ID
      WHERE rv.release_ID = ? ORDER BY ${col} ${dir}, rv.review_ID LIMIT ? OFFSET ?`, [id, limit, offset]);
  res.json(rows);
}));

// Add a review. The author is always the logged-in user, never taken from the request body.
router.post('/releases/:id/reviews', requireLogin, wrap(async (req, res) => {
  const releaseId = toInt(req.params.id);
  const b = req.body || {};
  const [[rel]] = await pool.execute('SELECT release_ID FROM `Release` WHERE release_ID=?', [releaseId]);
  if (!rel) throw new HttpError(404, 'Release not found.');
  const [r] = await pool.execute(
    'INSERT INTO `Review` (comment, rating, date_created, release_ID, user_ID) VALUES (?,?,NOW(),?,?)',
    [cleanStr(b.comment, 'comment', { max: 5000, required: false }), ratingOf(b.rating), releaseId, req.session.user.user_ID]);
  res.status(201).json({ review_ID: r.insertId });
}));

// My reviews, with search and sort
router.get('/reviews/mine', requireLogin, wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT rv.review_ID, rv.rating, rv.comment, rv.date_created, r.release_ID, r.name AS release_name
       FROM \`Review\` rv JOIN \`Release\` r ON r.release_ID = rv.release_ID
      WHERE rv.user_ID = ? ORDER BY rv.date_created DESC, rv.review_ID DESC`, [req.session.user.user_ID]);
  res.json(rows);
}));

// Only the author can change or delete a review: the user_ID is part of the WHERE clause.
router.put('/reviews/:id', requireLogin, wrap(async (req, res) => {
  const b = req.body || {};
  const [r] = await pool.execute(
    'UPDATE `Review` SET rating=?, comment=? WHERE review_ID=? AND user_ID=?',
    [ratingOf(b.rating), cleanStr(b.comment, 'comment', { max: 5000, required: false }), toInt(req.params.id), req.session.user.user_ID]);
  if (!r.affectedRows) throw new HttpError(404, 'Review not found, or it is not yours.');
  res.json({ ok: true });
}));

router.delete('/reviews/:id', requireLogin, wrap(async (req, res) => {
  const [r] = await pool.execute('DELETE FROM `Review` WHERE review_ID=? AND user_ID=?',
    [toInt(req.params.id), req.session.user.user_ID]);
  if (!r.affectedRows) throw new HttpError(404, 'Review not found, or it is not yours.');
  res.json({ ok: true });
}));

module.exports = router;
