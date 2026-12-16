'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./database');

const ROOT = __dirname;
const MEDIA = store.MEDIA_DIR;
const PORT = Number(process.env.COUPLE_PORT || 3010);
const sessions = new Map();
const attempts = new Map();
const pendingLogins = new Map();
const assets = new Map([
  ['/space.css', 'text/css'], ['/together.js', 'text/javascript'],
  ['/motion.js', 'text/javascript'], ['/lake.svg', 'image/svg+xml'],
]);
// Base64 adds about one third to an upload. Keep this above the 30 MB media limit.
const MAX_BODY = 42 * 1024 * 1024;
const MIME_EXT = store.IMAGE_EXTENSIONS;
const BACKGROUND_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'video/mp4': '.mp4', 'video/webm': '.webm' };

function json(res, status, value, extra = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => { size += chunk.length; if (size > MAX_BODY) { reject(Object.assign(new Error('内容太大，单张图片请小于 6 MB'), { status: 413 })); req.destroy(); } else chunks.push(chunk); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('请求内容格式错误'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function passwordRecord(password) { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') }; }
function cookie(res, value, maxAge) { res.setHeader('Set-Cookie', `couple_session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`); }
function session(req) {
  const raw = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('couple_session='));
  const id = raw?.slice('couple_session='.length);
  const item = id && sessions.get(id);
  if (!item || item.expires < Date.now()) { if (id) sessions.delete(id); return null; }
  item.expires = Date.now() + 12 * 60 * 60 * 1000;
  return id;
}
function currentUser(req) { const id = session(req); const user = id ? store.getUserById(sessions.get(id)?.userId) : null; return user?.active ? user : null; }
function isAuthed(req) { return Boolean(currentUser(req)); }
function isAdmin(req) { return currentUser(req)?.role === 'admin'; }
function safeEqual(a, b) { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function createLoginChallenge(userId) {
  const icons = ['🐱', '🐶', '🐻', '🐰', '🐼', '🦊', '🐸', '🐵', '🐯'];
  const target = icons[crypto.randomInt(icons.length)];
  const tiles = icons.slice();
  for (let i = tiles.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [tiles[i], tiles[j]] = [tiles[j], tiles[i]]; }
  const id = crypto.randomBytes(32).toString('hex');
  pendingLogins.set(id, { userId, correctIndex: tiles.indexOf(target), expires: Date.now() + 3 * 60 * 1000 });
  return { id, target, tiles };
}
function mimeFromBytes(buf) {
  if (buf.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) return 'image/jpeg';
  if (buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (buf.subarray(0,4).toString() === 'RIFF' && buf.subarray(8,12).toString() === 'WEBP') return 'image/webp';
  if (buf.subarray(0,3).toString() === 'GIF') return 'image/gif';
  return null;
}
function fail(res, error) { json(res, error.status || 500, { error: error.status ? error.message : '服务器暂时无法处理请求' }); }

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && assets.has(url.pathname)) {
      res.writeHead(200, { 'Content-Type': assets.get(url.pathname) + '; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(path.join(ROOT, 'public', url.pathname.slice(1))).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });
    if (req.method === 'GET' && url.pathname === '/api/site-logo') {
      const ext = store.getSettings().logoExt;
      if (!Object.values(MIME_EXT).includes(ext)) return json(res, 404, { error: '尚未设置首页图片' });
      const imagePath = path.join(MEDIA, `site-logo${ext}`);
      if (!fs.existsSync(imagePath)) return json(res, 404, { error: '首页图片文件不存在' });
      res.writeHead(200, { 'Content-Type': Object.keys(MIME_EXT).find(type => MIME_EXT[type] === ext), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(imagePath).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/api/login-background') {
      const settings = store.getSettings();
      if (!settings.backgroundExt || !settings.backgroundType) return json(res, 404, { error: '尚未设置登录背景' });
      const filePath = path.join(MEDIA, `login-background${settings.backgroundExt}`);
      if (!fs.existsSync(filePath)) return json(res, 404, { error: '登录背景文件不存在' });
      res.writeHead(200, { 'Content-Type': settings.backgroundType, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(filePath).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      return fs.createReadStream(path.join(ROOT, 'public', 'index.html')).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/admin') {
      if (!isAdmin(req)) { res.writeHead(302, { Location: '/' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(path.join(ROOT, 'public', 'admin.html')).pipe(res);
    }
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const ip = req.socket.remoteAddress || 'unknown'; const now = Date.now();
      const recent = (attempts.get(ip) || []).filter(t => now - t < 15 * 60 * 1000);
      if (recent.length >= 8) return json(res, 429, { error: '尝试次数太多，请稍后再试' });
      const body = await readBody(req); const username = String(body.username || 'admin').trim().toLowerCase(); const user = store.findUserByUsername(username);
      const salt = user?.salt || 'unknown-user-salt'; const candidate = crypto.scryptSync(String(body.password || ''), salt, 64).toString('hex');
      if (!user?.active || !safeEqual(candidate, user.hash)) { recent.push(now); attempts.set(ip, recent); return json(res, 401, { error: '账号或暗号不正确' }); }
      attempts.delete(ip);
      for (const [id, item] of pendingLogins) if (item.expires < now) pendingLogins.delete(id);
      return json(res, 200, { challenge: createLoginChallenge(user.id) });
    }
    if (req.method === 'POST' && url.pathname === '/api/login/verify') {
      const body = await readBody(req); const id = String(body.challengeId || ''); const pending = pendingLogins.get(id);
      if (!pending || pending.expires < Date.now()) { pendingLogins.delete(id); return json(res, 401, { error: '验证已过期，请重新登录' }); }
      const selected = Number(body.selectedIndex);
      if (!Number.isInteger(selected) || selected !== pending.correctIndex) {
        pendingLogins.delete(id);
        return json(res, 400, { error: '没有选对，方格已重新打乱，请再试一次', challenge: createLoginChallenge(pending.userId) });
      }
      pendingLogins.delete(id);
      const confirmedUser = store.getUserById(pending.userId);
      if (!confirmedUser) return json(res, 401, { error: '账号已停用，请联系管理员' });
      const sessionId = crypto.randomBytes(32).toString('hex'); sessions.set(sessionId, { userId: confirmedUser.id, expires: Date.now() + 12 * 60 * 60 * 1000 }); cookie(res, sessionId, 12 * 60 * 60);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') { const id = session(req); if (id) sessions.delete(id); cookie(res, '', 0); return json(res, 200, { ok: true }); }
    if (!isAuthed(req)) return json(res, 401, { error: '请先登录' });
    if (url.pathname === '/api/together' && ['GET', 'POST'].includes(req.method)) {
      const body = req.method === 'POST' ? await readBody(req) : undefined;
      const user = currentUser(req);
      if (!user) return json(res, 401, { error: '请先登录' });
      return json(res, 200, store.together(user.id, body, url.searchParams.get('view')));
    }
    if (req.method === 'GET' && url.pathname === '/api/me') { const u = currentUser(req); return json(res, 200, { username: u.username, displayName: u.displayName, role: u.role }); }
    if (url.pathname.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return json(res, 403, { error: '只有管理员可以使用后台' });
      if (req.method === 'GET' && url.pathname === '/api/admin/database') {
        return json(res, 200, store.browseDatabase(url.searchParams));
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/overview') return json(res, 200, { users: store.listUsers().map(({ id, username, displayName, role, active }) => ({ id, username, displayName, role, active })), ...store.readState() });
      if (req.method === 'POST' && url.pathname === '/api/admin/logo') {
        const body = await readBody(req); const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP 或 GIF 图片' });
        const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 6 * 1024 * 1024) return json(res, 413, { error: '图片不能超过 6 MB' });
        const mime = mimeFromBytes(bytes); if (!mime || mime !== match[1]) return json(res, 400, { error: '图片格式校验失败' });
        const ext = MIME_EXT[mime]; const oldExt = store.getSettings().logoExt;
        fs.writeFileSync(path.join(MEDIA, `site-logo${ext}`), bytes);
        if (oldExt && oldExt !== ext && Object.values(MIME_EXT).includes(oldExt)) { try { fs.unlinkSync(path.join(MEDIA, `site-logo${oldExt}`)); } catch {} }
        store.updateSettings({ logoExt: ext });
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/login-background') {
        const body = await readBody(req); const match = /^data:(image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
        if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP、GIF、MP4 或 WebM 文件' });
        const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 30 * 1024 * 1024) return json(res, 413, { error: '背景文件不能超过 30 MB' });
        const mime = match[1];
        if (mime.startsWith('image/') && (!mimeFromBytes(bytes) || mimeFromBytes(bytes) !== mime)) return json(res, 400, { error: '图片格式校验失败' });
        if (mime === 'video/mp4' && bytes.subarray(4, 8).toString() !== 'ftyp') return json(res, 400, { error: 'MP4 文件格式校验失败' });
        const ext = BACKGROUND_EXT[mime]; const oldExt = store.getSettings().backgroundExt;
        fs.writeFileSync(path.join(MEDIA, `login-background${ext}`), bytes);
        if (oldExt && oldExt !== ext) { try { fs.unlinkSync(path.join(MEDIA, `login-background${oldExt}`)); } catch {} }
        store.updateSettings({ backgroundExt: ext, backgroundType: mime });
        return json(res, 200, { ok: true, type: mime });
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/users') {
        const body = await readBody(req); const username = String(body.username || '').trim().toLowerCase(); const displayName = String(body.displayName || username).trim().slice(0, 60); const password = String(body.password || '');
        if (!/^[a-z0-9_-]{3,32}$/.test(username)) return json(res, 400, { error: '账号使用 3–32 位英文字母、数字、下划线或短横线' });
        if (password.length < 10) return json(res, 400, { error: '初始暗号至少 10 位' });
        if (store.findUserByUsername(username)) return json(res, 409, { error: '这个账号已存在' });
        const auth = passwordRecord(password); const user = { id: crypto.randomUUID(), username, displayName, role: 'user', active: true, ...auth }; store.addUser(user); return json(res, 201, { id: user.id, username, displayName, role: user.role, active: user.active });
      }
      const match = /^\/api\/admin\/users\/([^/]+)$/.exec(url.pathname);
      if (match && req.method === 'PATCH') {
        const body = await readBody(req); const user = store.getUserById(match[1]); if (!user) return json(res, 404, { error: '账号不存在' });
        const updates = {};
        if (typeof body.active === 'boolean') updates.active = body.active;
        if (body.displayName !== undefined) updates.displayName = String(body.displayName).trim().slice(0, 60);
        if (body.password !== undefined) { const password = String(body.password); if (password.length < 10) return json(res, 400, { error: '新暗号至少 10 位' }); Object.assign(updates, passwordRecord(password)); }
        const updated = store.updateUser(user.id, updates); if (!updated.active) for (const [sid, item] of sessions) if (item.userId === user.id) sessions.delete(sid);
        return json(res, 200, { id: updated.id, username: updated.username, displayName: updated.displayName, role: updated.role, active: updated.active });
      }
      if (match && req.method === 'DELETE') {
        const me = currentUser(req); if (match[1] === me.id) return json(res, 400, { error: '不能删除当前管理员账号' });
        const user = store.getUserById(match[1]); if (!user) return json(res, 404, { error: '账号不存在' });
        store.deleteUser(user.id); for (const [sid, item] of sessions) if (item.userId === user.id) sessions.delete(sid); return json(res, 200, { ok: true });
      }
      if (req.method === 'PATCH' && url.pathname === '/api/admin/settings') {
        const body = await readBody(req); const settings = store.updateSettings({ title: String(body.title || '小小的我们').trim().slice(0, 60), welcome: String(body.welcome || '').trim().slice(0, 120), subtitle: String(body.subtitle || '').trim().slice(0, 180) }); return json(res, 200, settings);
      }
      return json(res, 404, { error: '没有找到这个后台接口' });
    }
    if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, store.readState());
    if (req.method === 'POST' && url.pathname === '/api/anniversaries') {
      const body = await readBody(req); const title = String(body.title || '').trim().slice(0, 80); const date = String(body.date || ''); const note = String(body.note || '').trim().slice(0, 300);
      if (!title || !/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) return json(res, 400, { error: '请填写名称和有效日期' });
      const item = { id: crypto.randomUUID(), title, date, note }; store.addAnniversary(item); return json(res, 201, item);
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/anniversaries/')) {
      const id = url.pathname.split('/').pop(); store.deleteAnniversary(id); return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/photos') {
      const body = await readBody(req); const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
      if (!match) return json(res, 400, { error: '请选择 JPG、PNG、WebP 或 GIF 图片' });
      const bytes = Buffer.from(match[2], 'base64'); if (bytes.length > 6 * 1024 * 1024) return json(res, 413, { error: '单张图片不能超过 6 MB' });
      const mime = mimeFromBytes(bytes); if (!mime || mime !== match[1]) return json(res, 400, { error: '图片格式校验失败' });
      const id = crypto.randomUUID(); fs.writeFileSync(path.join(MEDIA, id + MIME_EXT[mime]), bytes, { flag: 'wx' });
      const item = { id, name: String(body.name || '我们的照片').slice(0, 100), mime, createdAt: new Date().toISOString() };
      try { store.addPhoto(item); } catch (error) { try { fs.unlinkSync(path.join(MEDIA, id + MIME_EXT[mime])); } catch {} throw error; }
      return json(res, 201, item);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/photos/')) {
      const id = url.pathname.split('/').pop(); const item = store.getPhoto(id); if (!item) return json(res, 404, { error: '照片不存在' });
      res.writeHead(200, { 'Content-Type': item.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }); return fs.createReadStream(path.join(MEDIA, item.id + MIME_EXT[item.mime])).pipe(res);
    }
    if (req.method === 'DELETE' && url.pathname.startsWith('/api/photos/')) {
      const id = url.pathname.split('/').pop(); const item = store.getPhoto(id);
      if (item) {
        try { fs.unlinkSync(path.join(MEDIA, item.id + MIME_EXT[item.mime])); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        store.deletePhoto(id);
      }
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: '没有找到这个页面' });
  } catch (error) { if (!res.headersSent) fail(res, error); else res.destroy(); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`Couple site listening on 127.0.0.1:${PORT}`));
