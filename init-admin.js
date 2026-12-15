'use strict';

const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const store = require('./database');

if (store.listUsers().some(user => user.role === 'admin')) {
  console.log('数据库中已经有管理员账号：admin。没有修改现有账号。');
  process.exit(0);
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
(async () => {
  const password = await rl.question('请设置管理员暗号（至少 5 个字符）：');
  if (Array.from(password).length < 5) throw new Error('暗号至少需要 5 个字符。');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  store.addUser({
    id: 'admin',
    username: 'admin',
    displayName: '管理员',
    role: 'admin',
    active: true,
    salt,
    hash,
  });
  console.log('管理员账号已写入 SQLite 数据库：admin');
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => rl.close());
