const express = require('express');
const pool = require('../db');
const { wrap, HttpError, requireLogin, csvCell } = require('../util');

const router = express.Router();

// Download my own reviews as CSV or JSON: /api/export/my-reviews?format=csv|json
router.get('/export/my-reviews', requireLogin, wrap(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT r.name AS release_name, rv.rating, rv.comment, rv.date_created
       FROM \`Review\` rv JOIN \`Release\` r ON r.release_ID = rv.release_ID
      WHERE rv.user_ID = ? ORDER BY rv.date_created DESC`, [req.session.user.user_ID]);
  const format = String(req.query.format || 'csv').toLowerCase();
  if (format === 'json') {
    res.setHeader('Content-Disposition', 'attachment; filename="my-reviews.json"');
    return res.json(rows);
  }
  if (format !== 'csv') throw new HttpError(400, "format must be 'csv' or 'json'.");
  const head = ['release_name', 'rating', 'comment', 'date_created'];
  const lines = [head.join(','), ...rows.map((r) => head.map((h) => csvCell(r[h])).join(','))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="my-reviews.csv"');
  res.send(lines.join('\r\n') + '\r\n');
}));

module.exports = router;
