'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const project = path.resolve(__dirname, '..');
const serverSources = ['server.js', 'database.js', 'together.js', 'hero-messages.js', 'login-altcha.js', 'match-three.js', 'match-three-leaderboard.js', 'diary.js', 'account-ids.js', 'presence-activity.js', 'arcade-online.js', 'travel-checklist.js', 'couple-wheel.js', 'anniversary-fields.js', 'profile-fields.js', 'miniprogram-auth.js', 'miniprogram-media.js', 'miniprogram-link.js'];
const copyExclusive = (from, to) => fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);

// The integration suites run the real handler from their own new temporary
// fixture. Copy only production source/dependency bytes, never data or secrets.
function copyTestServerSources(target) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.realpathSync(target);
  const relative = path.relative(parent, root);
  if (!/^couple-[\w-]+$/.test(relative)) throw new Error('Expected a couple-site test directory under temporary storage');
  const modules = path.join(root, 'node_modules');
  if (fs.existsSync(modules) || serverSources.some(name => fs.existsSync(path.join(root, name)))) {
    throw new Error('Refusing to overwrite a server test fixture');
  }

  const entry = require.resolve('altcha-lib');
  const installed = path.resolve(path.dirname(entry), '../../..');
  const dependency = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'));
  if (dependency.name !== 'altcha-lib' || dependency.version !== '2.10.0' ||
      entry !== path.join(installed, 'dist', 'cjs', 'v2', 'index.js')) {
    throw new Error('Expected ALTCHA CommonJS bytes from the pinned installation');
  }

  for (const name of serverSources) copyExclusive(path.join(project, name), path.join(root, name));
  const destination = path.join(modules, 'altcha-lib');
  const runtime = path.join('dist', 'cjs');
  fs.mkdirSync(path.join(destination, runtime), { recursive:true });
  for (const name of ['package.json', 'LICENSE.txt', path.join(runtime, 'package.json')]) {
    copyExclusive(path.join(installed, name), path.join(destination, name));
  }
  fs.cpSync(path.join(installed, runtime, 'v2'), path.join(destination, runtime, 'v2'), {
    recursive:true, force:false, errorOnExist:true
  });
}

module.exports = copyTestServerSources;
