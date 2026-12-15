'use strict';
// Run locally or inside the app container via stdin.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const data = path.resolve(__dirname, 'data');
const target = path.join(data, 'preview.sqlite');
const temp = target + '.' + process.pid;
process.umask(0o077);
const source = new DatabaseSync(path.join(data, 'site.db'), { readOnly: true });
const output = new DatabaseSync(temp);
try {
  source.exec('BEGIN');
  output.exec('BEGIN');
  for (const [table, fields] of Object.entries({
    users: 'id, username, display_name, role, active',
    anniversaries: 'id, title, date, note, sort_order',
    photos: 'id, name, mime, created_at, sort_order',
    site_settings: 'id, title, welcome, subtitle, logo_ext',
    app_migrations: 'name, applied_at',
  })) {
    const query = source.prepare('SELECT ' + fields + ' FROM ' + table);
    const columns = query.columns();
    output.exec('CREATE TABLE ' + table + '(' + columns.map(c => c.name + ' ' + c.type).join(',') + ')');
    const insert = output.prepare('INSERT INTO ' + table + ' VALUES (' + columns.map(() => '?').join(',') + ')');
    for (const row of query.iterate()) insert.run(...columns.map(c => row[c.name]));
  }
  output.exec('COMMIT');
} finally {
  source.close();
  output.close();
}
if (process.platform !== 'win32') fs.chmodSync(temp, 0o400);
fs.renameSync(temp, target);
console.log('已更新 data/preview.sqlite，重新打开文件即可查看。');
