// Run ONCE after loading seed.sql: replaces the plaintext sample passwords with bcrypt hashes
// so the seeded users can log in through the app. Safe to run again (skips rows already hashed).
require('dotenv').config();
const bcrypt = require('bcryptjs');
const pool = require('../db');

(async () => {
  const [rows] = await pool.execute('SELECT user_ID, password FROM `User` WHERE password NOT LIKE ?', ['$2%']);
  for (const u of rows) {
    await pool.execute('UPDATE `User` SET password = ? WHERE user_ID = ?', [await bcrypt.hash(u.password, 10), u.user_ID]);
  }
  console.log(`Hashed ${rows.length} password(s).`);
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
