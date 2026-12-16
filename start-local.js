'use strict';

const { spawn } = require('node:child_process');
const os = require('node:os');

const url = 'http://localhost:' + Number(process.env.COUPLE_PORT || 3010);
const server = spawn(process.execPath, ['server.js'], { stdio: 'inherit' });
let stopping = false;

server.on('error', error => {
  console.error('无法启动网站服务器：', error.message);
  process.exitCode = 1;
});
server.on('exit', (code, signal) => {
  if (!stopping) process.exitCode = code ?? (signal ? 1 : 0);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stopping = true;
    if (server.exitCode === null) server.kill(signal);
  });
}

async function waitUntilReady() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && server.exitCode === null) {
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) return true;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  return false;
}

function openBrowser() {
  const platform = os.platform();
  const command = platform === 'win32' ? 'cmd' : platform === 'darwin' ? 'open' : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  const browser = spawn(command, args, { detached: true, stdio: 'ignore' });
  browser.on('error', error => console.error('无法自动打开浏览器：', error.message));
  browser.unref();
}

waitUntilReady().then(ready => {
  if (ready) openBrowser();
  else if (server.exitCode === null) console.error('服务器尚未就绪，请检查上方错误信息。');
});
