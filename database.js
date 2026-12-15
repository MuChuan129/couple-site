'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DATABASE_PATH = path.join(DATA_DIR, 'site.db');
const IMAGE_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

fs.mkdirSync(MEDIA_DIR, { recursive: true });

const db = new DatabaseSync(DATABASE_PATH, { timeout: 5000 });
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
db.exec(`
  CREATE TABLE IF NOT EXISTS app_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS site_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    title TEXT NOT NULL DEFAULT '小小的我们',
    welcome TEXT NOT NULL DEFAULT '今天也要记得，喜欢你这件事。',
    subtitle TEXT NOT NULL DEFAULT '',
    logo_ext TEXT
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS anniversaries (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    date TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS anniversaries_date_idx ON anniversaries(date);
  CREATE INDEX IF NOT EXISTS photos_sort_idx ON photos(sort_order);
  INSERT OR IGNORE INTO site_settings (id) VALUES (1);
  PRAGMA user_version = 1;
`);

function readJsonIfPresent(filename, fallback) {
  const filePath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function inTransaction(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    callback();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function migrateLegacyJsonOnce() {
  const migrationName = 'import_legacy_json_v1';
  if (db.prepare('SELECT 1 FROM app_migrations WHERE name = ?').get(migrationName)) return;

  const state = readJsonIfPresent('state.json', {});
  const legacyConfig = readJsonIfPresent('config.json', null);
  let legacyUsers = readJsonIfPresent('users.json', null);
  if (!Array.isArray(legacyUsers)) {
    legacyUsers = legacyConfig?.salt && legacyConfig?.hash
      ? [{ id: 'admin', username: 'admin', displayName: '管理员', role: 'admin', active: true, ...legacyConfig }]
      : [];
  }

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (id, username, display_name, role, active, salt, password_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertAnniversary = db.prepare(`
    INSERT OR IGNORE INTO anniversaries (id, title, date, note, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertPhoto = db.prepare(`
    INSERT OR IGNORE INTO photos (id, name, mime, created_at, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);

  inTransaction(() => {
    const settings = state.settings && typeof state.settings === 'object' ? state.settings : {};
    updateSettings(settings);

    for (const [index, user] of legacyUsers.entries()) {
      if (!user?.id || !user.username || !user.salt || !user.hash) continue;
      const role = user.role === 'admin' ? 'admin' : 'user';
      insertUser.run(
        String(user.id), String(user.username).trim().toLowerCase(),
        String(user.displayName || user.username), role, user.active === false ? 0 : 1,
        String(user.salt), String(user.hash),
      );
    }

    if (Array.isArray(state.anniversaries)) {
      state.anniversaries.forEach((item, index) => {
        if (!item?.id || !item.title || !item.date) return;
        insertAnniversary.run(String(item.id), String(item.title), String(item.date), String(item.note || ''), index);
      });
    }

    if (Array.isArray(state.photos)) {
      state.photos.forEach((item, index) => {
        const extension = IMAGE_EXTENSIONS[item?.mime];
        if (!item?.id || !extension) return;
        if (!fs.existsSync(path.join(MEDIA_DIR, `${item.id}${extension}`))) return;
        insertPhoto.run(String(item.id), String(item.name || '我们的照片'), item.mime, String(item.createdAt || new Date(0).toISOString()), index);
      });
    }

    db.prepare('INSERT INTO app_migrations (name, applied_at) VALUES (?, ?)')
      .run(migrationName, new Date().toISOString());
  });
}

function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    active: Boolean(row.active),
    salt: row.salt,
    hash: row.password_hash,
  };
}

function mapAnniversary(row) {
  return { id: row.id, title: row.title, date: row.date, note: row.note };
}

function mapPhoto(row) {
  return { id: row.id, name: row.name, mime: row.mime, createdAt: row.created_at };
}

function getSettings() {
  const row = db.prepare('SELECT title, welcome, subtitle, logo_ext FROM site_settings WHERE id = 1').get();
  return {
    title: row.title,
    welcome: row.welcome,
    subtitle: row.subtitle,
    ...(row.logo_ext ? { logoExt: row.logo_ext } : {}),
  };
}

function updateSettings(values) {
  const current = getSettings();
  const next = {
    title: values.title === undefined ? current.title : String(values.title),
    welcome: values.welcome === undefined ? current.welcome : String(values.welcome),
    subtitle: values.subtitle === undefined ? current.subtitle : String(values.subtitle),
    logoExt: values.logoExt === undefined ? current.logoExt : values.logoExt,
  };
  db.prepare(`
    UPDATE site_settings SET title = ?, welcome = ?, subtitle = ?, logo_ext = ? WHERE id = 1
  `).run(next.title, next.welcome, next.subtitle, next.logoExt || null);
  return getSettings();
}

function listUsers() {
  return db.prepare('SELECT id, username, display_name, role, active, salt, password_hash FROM users ORDER BY rowid')
    .all().map(mapUser);
}

function getUserById(id) {
  return mapUser(db.prepare('SELECT id, username, display_name, role, active, salt, password_hash FROM users WHERE id = ?').get(id));
}

function findUserByUsername(username) {
  return mapUser(db.prepare('SELECT id, username, display_name, role, active, salt, password_hash FROM users WHERE username = ? COLLATE NOCASE').get(username));
}

function addUser(user) {
  db.prepare(`
    INSERT INTO users (id, username, display_name, role, active, salt, password_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(user.id, user.username, user.displayName, user.role, user.active ? 1 : 0, user.salt, user.hash);
  return getUserById(user.id);
}

function updateUser(id, values) {
  const user = getUserById(id);
  if (!user) return null;
  db.prepare(`
    UPDATE users SET display_name = ?, active = ?, salt = ?, password_hash = ? WHERE id = ?
  `).run(
    values.displayName === undefined ? user.displayName : values.displayName,
    values.active === undefined ? (user.active ? 1 : 0) : (values.active ? 1 : 0),
    values.salt === undefined ? user.salt : values.salt,
    values.hash === undefined ? user.hash : values.hash,
    id,
  );
  return getUserById(id);
}

function deleteUser(id) {
  return db.prepare('DELETE FROM users WHERE id = ?').run(id).changes > 0;
}

function readState() {
  return {
    settings: getSettings(),
    anniversaries: db.prepare('SELECT id, title, date, note FROM anniversaries ORDER BY sort_order, rowid').all().map(mapAnniversary),
    photos: db.prepare('SELECT id, name, mime, created_at FROM photos ORDER BY sort_order, rowid').all().map(mapPhoto),
  };
}

function addAnniversary(item) {
  const sortOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS value FROM anniversaries').get().value;
  db.prepare('INSERT INTO anniversaries (id, title, date, note, sort_order) VALUES (?, ?, ?, ?, ?)')
    .run(item.id, item.title, item.date, item.note, sortOrder);
  return item;
}

function deleteAnniversary(id) {
  return db.prepare('DELETE FROM anniversaries WHERE id = ?').run(id).changes > 0;
}

function getPhoto(id) {
  return mapPhoto(db.prepare('SELECT id, name, mime, created_at FROM photos WHERE id = ?').get(id));
}

function addPhoto(item) {
  const sortOrder = db.prepare('SELECT COALESCE(MIN(sort_order), 0) - 1 AS value FROM photos').get().value;
  db.prepare('INSERT INTO photos (id, name, mime, created_at, sort_order) VALUES (?, ?, ?, ?, ?)')
    .run(item.id, item.name, item.mime, item.createdAt, sortOrder);
  return item;
}

function deletePhoto(id) {
  return db.prepare('DELETE FROM photos WHERE id = ?').run(id).changes > 0;
}

migrateLegacyJsonOnce();

module.exports = {
  DATA_DIR,
  MEDIA_DIR,
  DATABASE_PATH,
  IMAGE_EXTENSIONS,
  getSettings,
  updateSettings,
  listUsers,
  getUserById,
  findUserByUsername,
  addUser,
  updateUser,
  deleteUser,
  readState,
  addAnniversary,
  deleteAnniversary,
  getPhoto,
  addPhoto,
  deletePhoto,
};
