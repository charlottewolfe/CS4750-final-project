// Small helpers shared by the routes.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const requireLogin = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Please log in.' });
  next();
};

const adminNames = () =>
  (process.env.ADMIN_USERNAMES || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

const isAdmin = (user) => !!user && adminNames().includes(user.username.toLowerCase());

const requireAdmin = (req, res, next) => {
  if (!req.session.user) return res.status(401).json({ error: 'Please log in.' });
  if (!isAdmin(req.session.user)) return res.status(403).json({ error: 'Admins only.' });
  next();
};

const toInt = (v, name = 'id') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, `${name} must be a positive whole number.`);
  return n;
};

const cleanStr = (v, name, { max = 255, required = true } = {}) => {
  if (v === undefined || v === null || String(v).trim() === '') {
    if (required) throw new HttpError(400, `${name} is required.`);
    return null;
  }
  const s = String(v).trim();
  if (s.length > max) throw new HttpError(400, `${name} must be at most ${max} characters.`);
  return s;
};

// Escape LIKE wildcards so user text is matched literally.
const likeTerm = (q) => `%${String(q).replace(/[\\%_]/g, (c) => '\\' + c)}%`;

const pageParams = (query) => {
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 25, 1), 100);
  const offset = Math.max(parseInt(query.offset, 10) || 0, 0);
  return { limit, offset };
};

const sortParams = (query, allowed, fallback) => {
  const col = allowed[query.sort] || allowed[fallback];
  const dir = String(query.order).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  return { col, dir };
};

const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

module.exports = { wrap, HttpError, requireLogin, requireAdmin, isAdmin, toInt, cleanStr, likeTerm, pageParams, sortParams, csvCell };
