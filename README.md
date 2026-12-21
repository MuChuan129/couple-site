# 小小的我们

一个私密情侣网站。现用网站由 **Node.js + SQLite** 提供，包含情侣主页、相册、纪念日、小游戏、日常工具和管理后台。React 是隔离的开发预览及部分官方玻璃组件的构建来源，不是另一个登录入口，也没有替换现用站。

微信原生小程序的同库绑定与最小只读通路见 [微信接入说明](MINIPROGRAM-SETUP.md)。没有配置时默认关闭，不影响网页。

## 本地运行

需要 **Node.js 24.15 或更新版**。后端使用 Node.js 内置的 SQLite，不需要数据库服务。在项目根目录：

1. 新环境且还没有管理员时，在私密终端执行 `node init-admin.js`。不要把暗号粘进命令、源码或聊天；已有管理员时脚本不会修改账号。
2. 运行 `npm start`。它启动 `server.js`，等待 `/health` 就绪后打开浏览器。
3. 访问 [本机网站](http://localhost:3010/)。管理员在首页登录后进入 [管理后台](http://localhost:3010/admin)。

不想自动打开浏览器，可直接运行 `node server.js`。服务器默认只监听本机。设置 `COUPLE_PORT` 只换监听端口，**在同一项目目录启动仍使用同一份数据库，不是数据隔离**。CSS、HTML 和静态脚本保存后可刷新检查；服务端代码或路由变化需要重新加载进程，改文档不用重启。

### 3012：合成预览，不连接现用站

在另一个终端进入 `frontend-react/`，首次执行 `npm ci --ignore-scripts --no-audit --no-fund`，然后 `npm run dev`。监听端口固定 **3012**。建议在干净浏览器会话打开 [React 合成预览](http://glass-preview.localhost:3012/)；该域与现用站的 `localhost` 分开。构建命令是目录内的 `npm run build`。

- 默认页面只提供合成首页和相册。原版布局合成对照包括 [导航](http://glass-preview.localhost:3012/classic-preview/?glass=nav#overview)、[相册](http://glass-preview.localhost:3012/classic-preview/?glass=album-full#memories) 和 [登录过场](http://glass-preview.localhost:3012/classic-preview/?glass=login)。对照不是登录入口。
- 不转发 3010，不使用现用账号、Cookie、SQLite 或上传媒体；`/classic-preview/api/` 只返回允许的合成数据。不要加代理、真实表单提交或私人文件读取。

## 功能、权限与数据

- 首页保留首页、日常、相册、时间线、一起玩五个原生导航链接。改导航视觉不改锚点、历史或键盘行为。
- 相册在手机和桌面均按**双页跨页**展示，奇数末张保留空白对页。手机卡片在各自纸页内上下居中，底角不抢改名/删除命中。底栏上一页/下一页、键盘、页角、滑动仍可用；首跨只有主动按「上一页」才合回封面，不会被返回手势或照片长按误触。保留纸张翻卷、可反向取消和粉色封面。
- 选择「另一半」可邀请已有账号。资料中声明女、男后才能建立当前支持的配对。经期记录默认仅记录者可见；只有记录者主动同意，所配对的另一半才可只读查看已分享的历史及后续记录。旅行记录不采集定位；配对、解除关系、删除和撤回共享时，继续按原权限读取。原星座记录保留；首页入口改为「出行清单」。

- 出行清单按旅程分开，草稿只有创建者可见；主动分享后，仅当前配对的两人可编辑分类与条目，并各自编辑自己的备注。纸面只操作备注，另有管理界面。参考图预设 7 类 54 项，点击「使用这份清单」会复制为私有草稿。选择本列同类连续条目后按住 3 秒打开合并菜单，按住已合并格 3 秒可打开拆分菜单，不会改变另一列。删除时若会清除已有备注，须确认。解除配对后旧共享不扩展至新配对。
- 在线明细需双方同意，失去同意或解除关系会清除相关明细；在线字样反映最近活动，不代表精确下线时刻。个人心情默认自己可见，分享是单独的授权。
- 管理后台可管理站点设置、允许的账号资料、照片和纪念日；数据库栏目仅提供允许范围内的只读排查，不返回密码哈希或盐值。经期及在线等私密明细不加入常用后台视图或预览快照。
- 暗号使用 scrypt 加盐哈希，现用站会话 Cookie 设置 HttpOnly、Secure、SameSite。浏览器外观和登录过场不能跳过服务端验证或权限检查。

**私人数据在 `data/`：** `data/site.db`（包括 WAL/SHM）、`data/media/`、旧 JSON 和 `data/preview.sqlite` 均不应提交、发到聊天、打入前端包或从一套环境拷到另一套。SQLite 文件未加密，使用本机权限和单独受保护的备份。已有 `state.json`、`users.json` 和 `config.json` 会在数据库初始化时一次性导入，原文件不会自动删除。

### 重新配对与隔离验证

- 网页个人空间配对后，点「进入情侣主页」打开完整主页。原家庭继续走原入口。新空间共用相册和纪念日数据，情侣主页的日记本与个人空间中逐篇授权的日记分开保存。主页日记在北京时间写入日期加四天的零点解锁，例如 12 月 14 日的日记到 12 月 18 日零点才可读。
- 当前配对编号只用于校验这一轮关系。首次加载时记录在配双方的固定账号 ID，以后双方重新配对可恢复相册、纪念日等已归属内容。原家庭还需通过不可重分配的保留 ID 和历史身份核对。换伴侣不会打开前一对的空间。解锁时间不会覆盖撤销分享，重新配对不沿用旧经期、在线或日记授权。升级前已解除且没有可靠双方身份的孤立记录不做猜测性合并。
- 入口校验留在 `server.js`，身份和历史空间映射在 `space-membership.js`，空间读写在 `space-content.js`，内容和游戏接口分别在 `couple-routes.js` 和 `game-routes.js`。新增运行模块时同步核对 `.dockerignore` 和 `tools/test-server-sources.cjs`。
- `node --test test/space-recovery.test.js test/diary.test.js test/miniprogram-diary.test.js` 使用内存库和临时目录。安装本机 Chrome 后，`node tools/check-space-recovery.cjs` 用合成请求检查桌面与手机入口和配对变化时的页面清理。

## 只读查看数据库

仅本人本地排查可运行 `npm run db`，或在 VS Code 的运行任务中选择「查看实时数据库 · site.db」。它使用 Python 3、tkinter 和 sqlite3，通过文件权限读取已提交内容，不用启动网站，不能写入或导出。原值可能含私人记录及验证字段，不要共享窗口、截图或日志。单独维护的 `preview-db.js` 生成实际数据库的过滤快照，仍有私人资料，并不是 3012 的合成数据源。

## 代码在哪里

| 路径 | 用途 |
| --- | --- |
| `server.js`、`start-local.js` | HTTP 路由、会话、静态文件白名单和本机启动入口 |
| `database.js`、`together.js`、`hero-messages.js` | SQLite、旧数据迁移、日常权限和弹幕存储 |
| `public/index.html`、`public/admin.html` | 登录/情侣主页及管理后台：现用的 DOM、事件和服务调用 |
| `public/space.css`、`public/motion.js`、`public/together.js` | 共用样式、过渡/泡泡、日常工具；相册跨页结构和弯卷逻辑在 `index.html` |
| `frontend-react/` | 合成预览、锁定官方源码、定向组件接入、共享样式生成与验证 |
| `test/`、`tools/` | 数据权限测试、合成浏览器回归、独立只读数据库工具 |
| [`DESIGN.md`](DESIGN.md) | 界面和交互规范 |

### Liquid Glass：从源维护，不重做整站

完整官方组件用于登录 **GlassActionButton**、相册两枚及一起玩三个 **GlassButton**、后台概览三枚数字 **GlassCard**。首页五个导航链接只借官方 **GlassLens** 光学层；登录成功过场用官方圆波几何加 CSS 遮罩直接露出主页。其余按钮、卡片、输入、选择、菜单和对话框以原生语义加共享静态外观为主，不是完整 React 重写。浏览器减动、强制色或没有 WebGL 时要保留操作和键盘。

改一个功能先定位 [组件清单和边界](frontend-react/GLASS-MIGRATION.md)：
- 原生结构、事件或权限在现用 HTML / 后端改；单点适配优先用该区域自己的样式。
- 通用玻璃颜色/边缘改 `frontend-react/src/glass-system.css` 和相应 `glass-inventory-*.js`，再用 `node frontend-react/build-glass-system.mjs --stdout` 生成共享段。现用 `public/space.css` 只集成一份，不复制到页面各处。
- 完整官方组件从 `frontend-react/src/` 维护，运行 `node frontend-react/build-space-glass.mjs` 生成 `frontend-react/dist-space-glass/space-glass.js`。本机验收后再同步已登记的单一静态文件 `public/album-glass.js`、必要 CSS 和相关页面的静态版本标记；不要直接改生成文件。不让官方渲染器读取整页、真实照片、表单、用户资料或私人数据。查看 [预览细节](frontend-react/README.md)。

## 验证

浏览器回归依赖根目录的 Playwright（先 `npm ci --ignore-scripts --no-audit --no-fund`）；脚本使用 Chrome 或已安装的 Playwright 浏览器。只使用合成资料。现用站/预览的浏览器检查分别依赖已运行的 3010/3012，不会要求使用真实账号登录。

| 在项目根执行 | 验证内容 |
| --- | --- |
| `npm test` | Node 测试；部分在内存数据库，部分使用隔离的临时服务与测试目录 |
| `node tools/check-travel-checklist.cjs` | 两账号临时服务：分享、备注合并与拆分、双方同步和手机布局 |
| `npm run test:login` | 合成登录页和验证界面 |
| `npm run test:hero`、`npm run test:bubbles`、`npm run test:profile`、`npm run test:together` | 现用站的主页、泡泡、个人资料/弹幕、日常工具 |
| `node tools/check-album-compact-spread.cjs` | 现用双页相册（可加 `--width=320` 聚焦窄屏）；复验优先用它 |
| `node frontend-react/check-glass-system.cjs --live` | 现用静态共享皮肤，后台在测试中使用合成页面/API |
| `node frontend-react/check-glass-boundaries.cjs --graph --browser` | 官方组件构建边界和 3012 合成浏览器回归；去掉 `--browser` 可只校源码与构建图 |
| `node frontend-react/check-top-nav.cjs` | 3012 的原始五链接、键盘、历史和玻璃游标 |
| `node frontend-react/check-play-glass-buttons.cjs --live`、`node frontend-react/check-admin-glass-cards.cjs --live` | 现用官方游戏按钮和后台数字卡 |
| `npm --prefix frontend-react run test:preview` | 3012 React 合成首页与相册 |

`npm run test:album` 是包含旧单页断言的综合脚本，`npm run test:ui` 也会调用它。不要把这两个旧入口当作当前双页布局已通过的证明。

## 部署边界

生产由 Docker Compose 和 Caddy/HTTPS 管理，不影响本机 3010/3012。只有明确授权的部署任务才连接服务器；只传应用代码和经验证的静态产物，保留远端的 `data/`、证书卷和备份。部署前核对 `compose.yaml` 的只读挂载与后端依赖，特别是 `database.js` 还会加载 `hero-messages.js`；此依赖需要在容器中可用。不要用本机数据覆盖远程数据。


### 情侣大转盘

「一起玩」第 03 项是情侣大转盘。桌面端为弹窗，手机端和三消、拳皇一样使用独立的游戏画面，左上角返回。手机端三消计时中或拳皇联机对局中离开会确认。

四套主题各预设 20 格。题面及顺序存入 SQLite；只允许管理员从后台「情侣大转盘」发布修改。每格只有一个题面，盘上和停盘结果均使用同一原文。无人必须完成任务，不记录抽取历史。背景来源见 [素材记录](COUPLE-WHEEL-ART.md)。

真实回环服务和合成浏览器验证：`node tools/check-couple-wheel-integrated.cjs`，不读现用站数据。

### 双人街机对战

在「一起玩」点 02「拳皇 PK」。可单人对电脑，或邀请当前已关联的另一半，对方在站内接受后开始在线对战。60 秒一局、三局两胜。资料性别为男时默认粥粥，为女时默认 QQ，未设置不猜测。跨设备使用时，两人需要打开同一个可访问的站点；本机 3010 只用于本地预览。

W 跳、S 蹲、A/D 转身移动，J 出拳、K 踢腿、L 格挡、Q 绝招、I 飞吻。飞吻只播放特效，不改变血量或能量。手机可用画面上的触屏控制。

回合规则在 public/arcade-engine.js，输入和界面在 public/arcade.js，角色动作在 public/arcade-sprites.js，配对联机在 arcade-online.js。两套 18 帧的透明动作 WebP （qq-poses.webp 和 zhou-poses.webp）及原站姿回退素材放在本机 data/arcade-art/，只供登录用户访问，不提交到 Git 或移到 public。联机房间和战况不写库。更新服务端资源路由需要重启。
