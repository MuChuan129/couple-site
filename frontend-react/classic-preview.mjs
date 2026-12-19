import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateLoginPage } from './patch-login-page.mjs';

const BASE = '/classic-preview';
const ALBUM_ASSET = fileURLToPath(new URL('./dist-album-glass/album-glass.js', import.meta.url));
const PREVIEW_RIBBON = '<style>.classic-preview-strip{position:fixed;z-index:15;inset:auto 8px 8px auto;display:flex;gap:.55rem;align-items:center;padding:.32rem .6rem;border:1px solid #d8cbb7;border-radius:8px;color:#394745;background:#fbf7eb;font:12px/1.25 system-ui,sans-serif}.classic-preview-strip a{color:#28554c;text-underline-offset:2px;padding:.3em 0}.classic-preview-strip a:focus-visible{outline:2px solid #28554c;outline-offset:1px}</style>';
const ALBUM_FULL_ASSET = fileURLToPath(new URL('./dist-album-glass-full/album-glass-full.js', import.meta.url));
const ALBUM_FULL_CSS = fileURLToPath(new URL('./src/album-full-button.css', import.meta.url));
const NAV_ASSET = fileURLToPath(new URL('./dist-space-glass/album-glass.js', import.meta.url));
const NAV_CSS = fileURLToPath(new URL('./src/space-nav-glass.css', import.meta.url));
const LOGIN_CSS = fileURLToPath(new URL('./src/login-action-style.css', import.meta.url));
const API = BASE + '/api';
const ASSETS = new Map([
  ['space.css', 'text/css; charset=utf-8'],
  ['motion.js', 'text/javascript; charset=utf-8'],
  ['together.js', 'text/javascript; charset=utf-8'],
  ['lake.svg', 'image/svg+xml'],
]);
const FIXTURE = Object.freeze({
  id: 'classic-sample-user',
  username: 'sample-user',
  name: '合成测试',
  displayName: '合成测试',
  role: 'member',
  gender: 'female',
  active: true
});
const COLORS = ['#b96868','#d88f60','#e2bd78','#9e6749','#a76982','#bc9566','#c98173','#b4875b','#847260','#cc786a','#e2b18d'];
const base = new Date('2026-04-01T00:00:00Z').getTime();
const PHOTOS = COLORS.map((_,i) => ({
  id: 'classic-photo-' + (i+1),
  name: '合成照片 ' + (i+1),
  mime: 'image/svg+xml',
  createdAt: new Date(base + i * 86400000).toISOString(),
}));
const FIXTURE_STATE = Object.freeze({ settings: {}, photos: PHOTOS, anniversaries: [] });
function syntheticPhoto(index) {
  const swatch = COLORS[index];
  return '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">' +
    '<rect width="480" height="360" fill="' + swatch + '"/><circle cx="352" cy="95" r="42" fill="#f6daae"/>' +
    '<path d="M0 360V285l134-107 82 91 109-91 155 126v56Z" fill="#f3ddc8"/></svg>';
}
const READING = new Map([
  ['/me', FIXTURE], ['/state', FIXTURE_STATE], ['/profile', FIXTURE],
  ['/together', { me: FIXTURE, pair: null, partner: null, pairEligibility: 'unpaired', mutual: false }],
  ['/danmaku', { paired: false, messages: [], permanent: null }],
]);

const scopedApi = source => source.replace(/(["'\x60])\/api\//g, '$1' + API + '/');
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const policy = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

export function classicPreview(legacyPublic) {
  const read = name => readFileSync(resolve(legacyPublic, name), 'utf8');
  return {
    name: 'classic-site-synthetic-view',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        let url;
        try { url = new URL(request.url, 'http://127.0.0.1:3012'); }
        catch { next(); return; }
        const name = url.pathname;
        if (name !== BASE && !name.startsWith(BASE + '/')) return next();
        const send = (code, body, mime = 'text/plain; charset=utf-8', pageHeaders = {}) => {
          response.writeHead(code, { ...headers, 'Content-Type': mime, ...pageHeaders });
          response.end(request.method === 'HEAD' ? undefined : body);
        };
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return send(405, '合成预览不写入数据。', undefined, { Allow: 'GET, HEAD' });
        }
        if (name.startsWith(API + '/')) {
          const photo = /^\/photos\/classic-photo-(\d{1,2})$/.exec(name.slice(API.length));
          if (photo && Number(photo[1]) >= 1 && Number(photo[1]) <= COLORS.length) {
            return send(200, syntheticPhoto(Number(photo[1])-1), 'image/svg+xml; charset=utf-8');
          }
          const fixture = READING.get(name.slice(API.length));
          return fixture ? send(200, JSON.stringify(fixture), 'application/json; charset=utf-8') : send(404, '无合成记录。');
        }
        if (name.startsWith(BASE + '/assets/')) {
          const file = name.slice((BASE + '/assets/').length);
          if (file === 'album-glass.js') {
            try { return send(200, readFileSync(ALBUM_ASSET), 'text/javascript; charset=utf-8'); }
            catch { return send(404, '按钮脚本尚未构建。'); }
          }
          if (file === 'album-glass-full.js' || file === 'album-glass-full.css') {
            const script = file.endsWith('.js');
            try { return send(200, readFileSync(script ? ALBUM_FULL_ASSET : ALBUM_FULL_CSS), script ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8'); }
            catch { return send(404, '完整按钮资源尚未生成。'); }
          }
          if (['glass-extra-controls.js','glass-runtime.js','glass-sheet-presentation.js'].includes(file)) {
            const fileUrl=new URL('./dist-space-glass/'+file,import.meta.url);
            // The preview reserves album-glass.js for the standalone album.
            return send(200,readFileSync(fileUrl,'utf8').replaceAll('"./album-glass.js"','"./space-glass.js"'),'text/javascript; charset=utf-8');
          }
          if (file === 'space-glass.js' || file === 'space-nav-glass.css') {
            const script = file.endsWith('.js');
            try { return send(200, readFileSync(script ? NAV_ASSET : NAV_CSS), script ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8'); }
            catch { return send(404, '导航玻璃资源尚未生成。'); }
          }
          if(file === 'login-action-style.css'){
            try{return send(200,readFileSync(LOGIN_CSS), 'text/css; charset=utf-8');}
            catch{return send(404, '登录按钮样式尚未生成。');}
          }
          const mime = ASSETS.get(file);
          if (!mime) return send(404, '没有此预览文件。');
          try { return send(200, scopedApi(read(file)), mime); }
          catch { return send(404, '无法读取此预览文件。'); }
        }
        if (name !== BASE && name !== BASE + '/') return send(404, '没有此预览页面。');

        const mode = url.searchParams.get('glass');
        const full = mode === 'album-full' || mode === 'album-full-off';
        const album = full || mode === 'album' || mode === 'album-off';
        const nav = mode === 'nav' || mode === 'nav-off';
        const login = mode === 'login';
        const on = mode !== 'off' && mode !== 'album-off' && mode !== 'album-full-off' && mode !== 'nav-off';
        try {
          const publicPage = read('index.html');
          const template = login && !publicPage.includes('id="loginActionSlot"') ? updateLoginPage(publicPage,'fixture') : publicPage;
          let html = scopedApi(template).replace(/ data-album-glass-src="[^"\r\n]*"/, '').replace(' data-space-nav-glass=""','');
          if((nav || login) && on) html=html.replace('<nav class="space-nav"','<nav class="space-nav" data-space-nav-glass=""');
          html = html.replace(/(["'])\/(space\.css|motion\.js|together\.js|lake\.svg)(?=[?"'])/g, '$1' + BASE + '/assets/$2');
          html = html.replace('</head>', '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22%3E%3Cpath fill=%22%23b85f77%22 d=%22M12 21 3.7 13.6C-1 9.3 4.7 1.7 9.7 5.6L12 7.5l2.3-1.9c5-3.9 10.7 3.7 6 8L12 21Z%22/%3E%3C/svg%3E">' + PREVIEW_RIBBON + (full ? '<link rel="stylesheet" href="' + BASE + '/assets/album-glass-full.css">' : '') + (nav && on ? '<link rel="stylesheet" href="' + BASE + '/assets/space-nav-glass.css">' : '') + (login ? '<link rel="stylesheet" href="' + BASE + '/assets/login-action-style.css">' : '') + '\n</head>');
          html = html.replace(/<title>[^<]*<\/title>/, '<title>' + (login ? '合成登录过场' : nav ? '玻璃导航' : album ? '相册翻页按钮' : '一起玩') + ' · 原站按钮对照</title>');
          const strip = '<aside class="classic-preview-strip" aria-label="合成预览说明"><span><strong>旧站按钮试用</strong> · 合成数据 · ' +
            (on ? '官方玻璃' : '原版效果') + '</span><a href="/classic-preview/?glass=' +
            (nav ? (on ? 'nav-off' : 'nav') + '#overview' : full ? (on ? 'album-full-off' : 'album-full') + '#memories' : album ? (on ? 'album-off' : 'album') + '#memories' : (on ? 'off' : 'on') + '#play') +
            '">' + (on ? '关闭玻璃层' : '查看官方玻璃') + '</a></aside>';
          const script = (nav || login) ? '<script type="module" src="' + BASE + '/assets/space-glass.js"></script>' : !on ? '' : album ? '<script defer src="' + BASE + (full ? '/assets/album-glass-full.js' : '/assets/album-glass.js') + '"></script>' : '<script type="module" src="/src/native-glass-island.jsx"></script>';
          html = html.replace('</body>', strip + script + '\n</body>');
          return send(200, html, 'text/html; charset=utf-8', { 'Content-Security-Policy': policy });
        } catch {
          return send(500, '原站布局预览暂不可用。');
        }
      });
    }
  };
}
