const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { wrap, HttpError, requireLogin, isAdmin, cleanStr } = require('../util');

const router = express.Router();
const regen = (req) => new Promise((ok, no) => req.session.regenerate((e) => (e ? no(e) : ok())));

// Crude per-IP+username login throttle (in memory, fine for a class project)
const attempts = new Map();
const MAX_TRIES = 8, WINDOW_MS = 10 * 60 * 1000;
const throttled = (key) => {
  const now = Date.now();
  const rec = (attempts.get(key) || []).filter((t) => now - t < WINDOW_MS);
  attempts.set(key, rec);
  return rec.length >= MAX_TRIES;
};
const noteFail = (key) => attempts.set(key, [...(attempts.get(key) || []), Date.now()]);

const publicUser = (u) => ({
  user_ID: u.user_ID, username: u.username, first_name: u.first_name,
  last_name: u.last_name, rank: u.rank, is_admin: isAdmin(u),
});

const checkPassword = (pw) => {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 72)
    throw new HttpError(400, 'Password must be 8 to 72 characters.');
  return pw;
};

router.post('/register', wrap(async (req, res) => {
  const b = req.body || {};
  const username = cleanStr(b.username, 'username', { max: 50 });
  if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username))
    throw new HttpError(400, 'Username: 3 to 50 letters, numbers, dot, dash or underscore.');
  const email = cleanStr(b.email, 'email', { max: 255 });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Email is not valid.');
  const hash = await bcrypt.hash(checkPassword(b.password), 10);
  const first = cleanStr(b.first_name, 'first_name', { max: 50 });
  const last = cleanStr(b.last_name, 'last_name', { max: 50 });
  const phone = cleanStr(b.phone_number, 'phone_number', { max: 20, required: false });
  try {
    const [r] = await pool.execute(
      'INSERT INTO `User` (username, password, email, phone_number, first_name, last_name) VALUES (?,?,?,?,?,?)',
      [username, hash, email, phone, first, last]);
    const [[u]] = await pool.execute('SELECT * FROM `User` WHERE user_ID = ?', [r.insertId]);
    await regen(req);
    req.session.user = { user_ID: u.user_ID, username: u.username };
    res.status(201).json(publicUser(u));
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That username or email is already taken.');
    throw e;
  }
}));

router.post('/login', wrap(async (req, res) => {
  const username = String((req.body || {}).username || '');
  const password = String((req.body || {}).password || '');
  const key = `${req.ip}|${username.toLowerCase()}`;
  if (throttled(key)) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
  const [[u]] = await pool.execute('SELECT * FROM `User` WHERE username = ?', [username]);
  // Only bcrypt hashes are accepted. Run `npm run hash-passwords` once to convert the seed users.
  const ok = u && u.password.startsWith('$2') && (await bcrypt.compare(password, u.password));
  if (!ok) { noteFail(key); throw new HttpError(401, 'Wrong username or password.'); }
  attempts.delete(key);
  await regen(req);
  req.session.user = { user_ID: u.user_ID, username: u.username };
  res.json(publicUser(u));
}));

router.post('/logout', (req, res) => {
  req.session.destroy(() => { res.clearCookie('music.sid'); res.json({ ok: true }); });
});

router.get('/me', requireLogin, wrap(async (req, res) => {
  const [[u]] = await pool.execute('SELECT * FROM `User` WHERE user_ID = ?', [req.session.user.user_ID]);
  if (!u) throw new HttpError(401, 'Please log in.');
  res.json({ ...publicUser(u), email: u.email, phone_number: u.phone_number });
}));

// Update my own profile (name, email, phone) and optionally change password
router.put('/me', requireLogin, wrap(async (req, res) => {
  const b = req.body || {};
  const id = req.session.user.user_ID;
  const email = cleanStr(b.email, 'email');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Email is not valid.');
  await pool.execute(
    'UPDATE `User` SET first_name=?, last_name=?, email=?, phone_number=? WHERE user_ID=?',
    [cleanStr(b.first_name, 'first_name', { max: 50 }), cleanStr(b.last_name, 'last_name', { max: 50 }),
     email, cleanStr(b.phone_number, 'phone_number', { max: 20, required: false }), id]);
  if (b.new_password) {
    const [[u]] = await pool.execute('SELECT password FROM `User` WHERE user_ID=?', [id]);
    if (!(await bcrypt.compare(String(b.current_password || ''), u.password)))
      throw new HttpError(403, 'Current password is wrong.');
    await pool.execute('UPDATE `User` SET password=? WHERE user_ID=?', [await bcrypt.hash(checkPassword(b.new_password), 10), id]);
  }
  res.json({ ok: true });
}));

// Delete my own account (reviews, lists and follows go with it via ON DELETE CASCADE)
router.delete('/me', requireLogin, wrap(async (req, res) => {
  const [[u]] = await pool.execute('SELECT password FROM `User` WHERE user_ID=?', [req.session.user.user_ID]);
  if (!(await bcrypt.compare(String((req.body || {}).password || ''), u.password)))
    throw new HttpError(403, 'Password is wrong.');
  await pool.execute('DELETE FROM `User` WHERE user_ID=?', [req.session.user.user_ID]);
  req.session.destroy(() => { res.clearCookie('music.sid'); res.json({ ok: true }); });
}));

module.exports = router;
