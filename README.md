<div align="center">

# 小小的我们

**一个可自托管的情侣空间，用来记录共同生活，也为彼此保留独立的私人空间。**

[功能概览](#功能概览) · [快速开始](#快速开始) · [隐私与数据](#隐私与数据) · [开发与测试](#开发与测试) · [微信小程序](MINIPROGRAM-SETUP.md)

</div>

## 功能概览

每个人都有独立账号。双方确认配对后，可以一起整理照片、记录纪念日、规划旅行。个人日记、心情和健康记录各有独立的分享设置，配对不会自动公开这些内容。

| 模块 | 主要功能 |
| --- | --- |
| 情侣主页 | 查看纪念日，在时间线上回顾共同经历，互相发送弹幕 |
| 双页相册 | 在手机和桌面上翻阅照片，支持触屏滑动、页角翻页和键盘操作 |
| 日记 | 在个人空间逐篇分享，或在情侣主页写下延时解锁的日记 |
| 旅行与日常 | 点亮旅行足迹，共同整理出行清单，分别填写个人备注 |
| 一起玩 | 三消、双人街机对战和可自定义题目的情侣大转盘 |
| 管理后台 | 管理站点设置、账号资料、照片、纪念日和转盘题目 |

## 快速开始

需要 **Node.js 24.15.0 或更高版本**、npm 和 Git。应用使用 Node.js 内置的 SQLite，无需单独安装数据库服务。

### 1. 获取代码并安装依赖

```sh
git clone https://github.com/MuChuan129/couple-site.git
cd couple-site
npm ci
```

### 2. 初始化管理员

首次运行时，在私人终端执行以下命令，按提示为 `admin` 设置暗号。已有管理员的实例可跳过此步。

```sh
node init-admin.js
```

### 3. 启动网站

```sh
npm start
```

服务就绪后会自动打开[网站首页](http://localhost:3010/)。也可以运行 `node server.js`，仅启动服务。

- **管理员**在首页登录后，可进入[管理后台](http://localhost:3010/admin)。
- **已有普通账号**可在本机直接登录，不需要开启自助注册。

### 4. （可选）在本机启用自助注册

网页自助注册默认关闭。需要在本机测试新账号时，先停止自己先前启动的本机实例，另开终端，在项目根目录按系统选择以下命令启动：

Windows PowerShell：

```powershell
$env:COUPLE_WEB_REGISTRATION = 'local'
npm start
```

macOS / Linux（POSIX shell）：

```sh
COUPLE_WEB_REGISTRATION=local npm start
```

仅在未登录、非生产环境、未设置 `COUPLE_PUBLIC_ORIGIN` 且直接访问本机回环地址时，才开放[注册页](http://localhost:3010/register)。不要为公网注册改动这项开发配置；未满足条件时，注册页会返回首页。Windows 测试结束后关闭该终端，避免沿用临时环境变量。

注册后在「另一半」中邀请对方。当前配对要求双方均未配对，且资料中的性别分别为男、女。双方确认后，选择「进入情侣主页」。详见[站内使用指南](http://localhost:3010/user-guide)。

以上链接均指向本机。网页可独立运行，无需配置微信小程序或启动 React 开发预览。部分街机角色素材及「跟着小猫逛家」的专用 3D 模型未随仓库分发；全新安装时相应动画或场景可能无法加载，见下方「维护工具与游戏资源」。

## 隐私与数据

### 两个人能看到什么

| 场景 | 可见范围 |
| --- | --- |
| 个人日记与心情 | 默认仅本人可见。个人日记逐篇授权，心情另行分享。 |
| 情侣主页日记 | 按北京时间计算，当天及此前三个自然日保持锁定。例如 6 月 1 日写下的日记，6 月 5 日零点起解锁。 |
| 出行清单 | 草稿仅创建者可见。分享后，当前双方可共同编辑条目，各自维护自己的备注。 |
| 经期记录 | 默认仅本人可见。主动分享后，当前伴侣可只读查看历史和后续记录。 |
| 在线明细 | 需双方同意。撤回同意或解除配对后，系统会清除相关明细。 |

**解除配对后**，新伴侣无法访问上一段关系的共同空间。原双方再次配对时，可恢复已确认归属的相册、纪念日等内容。无法确认归属的历史记录不会自动合并。经期、在线明细和个人日记的旧授权不会自动恢复。

### 自托管须知

> [!IMPORTANT]
> SQLite 数据库默认未加密。应用内的可见范围由服务端控制，能够直接读取服务器文件的人仍可能看到私人内容。

- **存储与备份**：数据库位于 `data/site.db`，上传文件位于 `data/media/`。备份时请使用 SQLite 一致性备份方式，并一并保存媒体文件。请勿公开 `data/`、WAL/SHM 文件、旧版 JSON、预览快照或备份。
- **环境隔离**：服务默认仅监听本机。`COUPLE_PORT` 只改变端口，同一目录下的实例仍使用同一份数据。测试请使用独立的临时数据目录或下方的合成预览。
- **部署与升级**：对外提供服务时请配置 HTTPS。[Docker Compose](compose.yaml) 和 [Caddyfile](Caddyfile) 为原站配置示例；自托管时需要把 `COUPLE_PUBLIC_ORIGIN` 和 Caddy 站点地址改成自己实际使用的 HTTPS 来源和对应域名。先建好容器内应用用户 `node` 有权读写的私有 `./data` 目录（Compose 将其挂载为 `/app/data`，不会自动创建宿主目录）。核对运行依赖与挂载路径，保留数据、证书卷和备份，避免以本地文件覆盖线上数据。

## 开发与测试

网页由 Node.js 直接提供 HTML、CSS 和 JavaScript。React 用于部分界面组件和独立预览。微信小程序为可选接入，支持范围与配置见[微信接入说明](MINIPROGRAM-SETUP.md)。

| 入口 | 职责 |
| --- | --- |
| [server.js](server.js) · [database.js](database.js) | HTTP 服务、会话、静态资源访问控制、SQLite 初始化与迁移 |
| [space-membership.js](space-membership.js) · [space-content.js](space-content.js) | 配对身份、历史空间映射及内容读写 |
| [couple-routes.js](couple-routes.js) · [game-routes.js](game-routes.js) | 情侣空间与游戏接口 |
| [public/](public/) · [界面规范](DESIGN.md) | 网站页面、管理后台、样式与交互 |
| [frontend-react/](frontend-react/README.md) · [Liquid Glass 接入说明](frontend-react/GLASS-MIGRATION.md) | 合成预览、组件适配与静态资源构建 |
| [test/](test/) · [tools/](tools/) | 自动化测试、浏览器回归与本地维护工具 |

在仓库根目录运行 `npm test` 执行 Node.js 测试。只验证配对恢复和日记权限时，可运行：

```sh
node --test test/space-recovery.test.js test/diary.test.js test/miniprogram-diary.test.js
```

<details>
<summary><strong>前端预览与组件构建</strong></summary>

```sh
cd frontend-react
npm ci --ignore-scripts --no-audit --no-fund
npm run dev
```

使用独立浏览器会话访问[合成预览](http://glass-preview.localhost:3012/)。预览仅使用合成数据，禁止代理到 3010、传递真实会话或加载私人媒体。

默认页面只提供合成首页和相册。原版布局合成对照包括 [导航](http://glass-preview.localhost:3012/classic-preview/?glass=nav#overview)、[相册](http://glass-preview.localhost:3012/classic-preview/?glass=album-full#memories) 和 [登录过场](http://glass-preview.localhost:3012/classic-preview/?glass=login)。对照不是登录入口。

在 `frontend-react/` 中运行 `npm run build` 构建预览。维护网站的玻璃组件时，在仓库根目录执行以下命令：

- `node frontend-react/build-glass-system.mjs --stdout` 输出共享样式，更新 `public/space.css` 中唯一的生成区间。
- `node frontend-react/build-space-glass.mjs` 生成组件包，验证后再同步到 `public/album-glass.js` 并更新相关缓存版本。

保留原生控件语义、键盘操作以及减动、强制配色和无 WebGL 环境下的降级行为。渲染器不得采样真实页面、表单或私人媒体。

</details>

<details>
<summary><strong>浏览器回归测试</strong></summary>

根目录的开发依赖包含 Playwright。按脚本要求准备 Chrome 或 Playwright 浏览器。只运行合成数据用例；需要真实 HTTP 服务的脚本应另建隔离实例，不连接正在使用的 3010/3012。部分旧脚本（例如 `test:profile`、`test:album:legacy`）仍需一个隔离服务；确认所有入口均已隔离后，才运行聚合命令 `test:ui`。

| 在项目根执行 | 验证内容 |
| --- | --- |
| `npm test` | Node 测试；部分在内存数据库，部分使用隔离的临时服务与测试目录 |
| `node tools/check-travel-checklist.cjs` | 两账号临时服务：分享、备注合并与拆分、双方同步和手机布局 |
| `npm run test:login` | 合成登录页和验证界面 |
| `npm run test:hero`、`npm run test:bubbles`、`npm run test:profile`、`npm run test:together` | 本机网站的主页、泡泡、个人资料/弹幕、日常工具 |
| `npm run test:album` | 当前双页相册；直接运行 `node tools/check-album-compact-spread.cjs --width=320` 可聚焦窄屏 |
| `node frontend-react/check-glass-system.cjs --live` | 静态共享皮肤，后台在测试中使用合成页面/API |
| `node frontend-react/check-glass-boundaries.cjs --graph --browser` | 官方组件构建边界和 3012 合成浏览器回归；去掉 `--browser` 可只校源码与构建图 |
| `node frontend-react/check-top-nav.cjs` | 3012 的原始五链接、键盘、历史和玻璃游标 |
| `node frontend-react/check-play-glass-buttons.cjs --live`、`node frontend-react/check-admin-glass-cards.cjs --live` | 游戏按钮和后台数字卡 |
| `npm --prefix frontend-react run test:preview` | 3012 React 合成首页与相册 |
| `node tools/check-space-recovery.cjs` | 桌面与手机端的配对入口、关系变化后的页面清理 |
| `node tools/check-header-status-mood.cjs` | 合成身份的另一半在线/心情、权限撤回与过期、换配对及移动／桌面头部布局（无需启动网站） |
| `node tools/check-couple-wheel-integrated.cjs` | 情侣大转盘的临时服务与浏览器集成测试 |

`npm run test:ui` 的相册部分使用当前双页测试。`npm run test:album:legacy` 保留包含旧版单页断言的历史测试，仅用于定向诊断，不作为双页验收；尚未迁移的旧相册操作和动画断言不能算作当前测试覆盖。

</details>

<details>
<summary><strong>维护工具与游戏资源</strong></summary>

- `npm run db` 使用 Python 3、tkinter 和 sqlite3 在本地只读查看数据库。查询结果和 `preview-db.js` 生成的过滤快照仍可能含有私人资料，请勿公开。
- 新增服务端模块时，同步检查 `.dockerignore`、`compose.yaml` 与 `tools/test-server-sources.cjs`，确保容器及隔离测试均能加载依赖。
- 街机对战逻辑见 [arcade-engine.js](public/arcade-engine.js) 和 [arcade-online.js](arcade-online.js)。角色素材放在 `data/arcade-art/`，仅供登录用户访问。联机房间和战况不写入数据库。
- 「跟着小猫逛家」的源码随仓库提供，专用场景与角色模型单独保存在 `data/home-game/`（`WalkHomeSun.glb`、`WalkHome.glb`、`HomeQiuqiu.glb`、`Cat.glb`）。缺少模型可能导致游戏无法加载，或退回旧素材。街机与逛家素材目录均排除在 Git 和 Docker 构建之外，自托管时请单独准备具有合法使用权的对应素材并妥善备份。不要向公开仓库上传私人照片、原始影片或未经授权的素材。
- 情侣大转盘由管理员维护题面与顺序，不保存抽取历史。背景来源见[素材记录](COUPLE-WHEEL-ART.md)。

</details>

## 反馈问题

提交 [Issue](https://github.com/MuChuan129/couple-site/issues) 时，请注明运行环境、复现步骤、预期结果和实际表现。请使用虚构数据复现，避免上传真实照片、账号凭据、Cookie、数据库或未经脱敏的日志。
