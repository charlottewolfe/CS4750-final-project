require('dotenv').config();
const mysql = require('mysql2/promise');

// On Google Cloud Run the app reaches Cloud SQL through a Unix socket (set DB_SOCKET), so no IP list is needed.
const where = process.env.DB_SOCKET
  ? { socketPath: process.env.DB_SOCKET }
  : { host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306) };

const pool = mysql.createPool({
  ...where,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'music_app',
  waitForConnections: true,
  connectionLimit: 10,      // many users share this pool, so simultaneous requests do not interfere
  dateStrings: true,        // return DATE/DATETIME as plain strings
  ssl: process.env.DB_SSL === 'true' && !process.env.DB_SOCKET ? { rejectUnauthorized: false } : undefined,
});

module.exports = pool;
