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

Ubuntu 服务器使用 Docker Compose。Caddy 为 `https://qllq.online` 提供 HTTPS，转发到本机的 3010 端口。管理员先在首页登录，再打开 `/admin`。未登录时后台会跳转到首页。

首次部署到空目录时，上传 compose.yaml、Caddyfile、server.js、database.js、init-admin.js 和 public 目录。在服务器项目目录运行以下命令，首次创建管理员时在私人终端中输入暗号。

```sh
sudo install -d -m 700 -o 1000 -g 1000 data
sudo docker compose run --rm -it app node init-admin.js
sudo docker compose up -d
sudo docker compose ps
```

更新代码后运行 `sudo docker compose up -d --force-recreate`，让容器重新挂载文件。保留服务器上的 data 目录和 Caddy 证书卷。不要用本地数据库覆盖服务器数据。

## 查看数据库

管理员登录后进入「数据库管理」。每张卡片显示整表记录数，下方显示匹配的记录数。关键词搜索覆盖所有可见字段，可同时按指定字段精确匹配。账号状态 1 为启用，0 为停用。该页面只读，不返回密码哈希或盐值。

VS Code 远程工作区使用 SQLite Viewer 打开服务器上的 `data/preview.sqlite`。它是独立快照，仍包含私人信息。上传 `preview-db.js` 到服务器的项目根目录后，可在该目录执行下列命令刷新，随后关闭并重新打开快照。

```sh
sudo -n docker compose exec -T app node - < preview-db.js
```

## 项目结构

- `public/`：前端 HTML、样式和浏览器交互
- `server.js`：后端 HTTP 路由、登录验证和 API
- `database.js`：SQLite 表结构、旧数据导入和数据访问
- `data/site.db`：运行时数据库（不提交 Git）
- `data/media/`：上传图片（不提交 Git）
