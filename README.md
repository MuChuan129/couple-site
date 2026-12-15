# 小小的我们

一个供情侣共同使用的私密网站，前端负责展示和交互，Node.js 后端提供 API、登录校验和数据管理。内容、账号和设置保存在 SQLite；上传的图片文件保存在 `data/media/`。

## 功能

- 共享相册、纪念日和互动小游戏
- `/admin` 内容管理后台
- 管理员维护首页信息、账号、照片和纪念日
- 密码使用 scrypt 哈希；登录使用 HttpOnly、Secure、SameSite Cookie
- 后端所有数据库写入使用参数化 SQL

## 本地运行

需要 Node.js 24.15 或更新版本。SQLite 由 Node.js 内置支持，不需要安装数据库服务或额外 npm 依赖。

1. 首次创建本地管理员：`node init-admin.js`。已有管理员时不会修改账号。
2. 启动并打开本地预览：`npm start`。
3. 打开 `http://localhost:3010`，管理后台地址为 `/admin`。

`npm start` 是本地开发入口，会在服务器就绪后打开浏览器。部署到 Windows 服务器时，由服务任务运行 `node server.js`，避免在服务器上自动打开浏览器。

## 数据库和旧数据迁移

- SQLite 数据库文件：`data/site.db`。
- 首次启动时，程序会把已有的 `data/state.json`、`data/users.json` 和 `data/config.json` 导入数据库，并用迁移标记避免重复导入。
- 旧 JSON 文件不会自动删除。确认数据库中的账号和内容无误后，再决定是否清理旧文件。
- 图片仍以文件形式保存在 `data/media/`，数据库保存图片信息和文件名。
- 本地开发数据库与腾讯云轻量服务器上的数据库是两份独立数据；部署代码不会把本地账号或照片传到服务器。
- `data/` 下的数据库、旧 JSON 文件和媒体文件都已加入 Git 忽略规则，不应提交到代码仓库。
- SQLite 文件本身不加密。保护它需要依靠服务器 Windows 账户权限、HTTPS 和安全的服务器访问凭据。正式上线前应配置数据目录备份。

## 部署

网站通过 Caddy 提供 HTTPS，公网域名为 `https://qllq.online`。部署前需确认 Windows 服务器安装了 Node.js 24.15 或更新版本。服务器启动新版程序后，会在服务器自己的 `data/` 目录创建 SQLite 数据库，并导入服务器原有 JSON 数据。

## 项目结构

- `public/`：前端 HTML、样式和浏览器交互
- `server.js`：后端 HTTP 路由、登录验证和 API
- `database.js`：SQLite 表结构、旧数据导入和数据访问
- `data/site.db`：运行时数据库（不提交 Git）
- `data/media/`：上传图片（不提交 Git）
