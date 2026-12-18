# 本项目 AI 协作说明

## 先认清入口和权限

- 这是私密情侣站。修改工作针对**当前在 VS Code 打开的原项目**；没有明确要求时，不在旁边另建站点、替换框架、重启服务或部署。开始前读 [README.md](README.md)、[DESIGN.md](DESIGN.md) 和相关源码实际状态。优先小范围、可现场刷新的改动，并说明查看位置与验证结果。
- 根目录 Node.js 至少 24.15。现用 `npm start` → `start-local.js` → `server.js`，默认 `http://localhost:3010/`；`/admin` 是有角色保护的后台。只换 `COUPLE_PORT` 不隔离数据。开发与测试不默认启动或重启用户正在使用的进程。
- `frontend-react/` 的 `npm run dev` 是另一个固定 3012 的**合成预览**。建议 `http://glass-preview.localhost:3012/` 加干净会话。只接受预先定义的静态资源和合成 GET，禁止代理 3010、复用会话、接真实后台、真实表单/账号/媒体或扫描私有目录；测试请求也要在出站前用白名单和合成替身拦截。

## 快速定位

| 做什么 | 先看哪里 |
| --- | --- |
| 登录、主页、导航、相册双页、时间线、玩家入口 | `public/index.html`；小屏相册几何在该页已有媒体规则 |
| 后台菜单、管理表单和权限交互 | `public/admin.html`，授权以 `server.js` 为准 |
| 共享样式、登录/确认/头部/相册样式 | `public/space.css`（生成段只保留一次） |
| 动画、泡泡、通用对话框辅助 | `public/motion.js`，相册纸页卷曲及输入路由仍在 `public/index.html` |
| 日常功能和权限 | `public/together.js` 是前端，根 `together.js` 是服务端规则；`hero-messages.js` 管弹幕 |
| HTTP、数据库、移植旧数据 | `server.js`、`database.js`；会话和角色权限不交给客户端 |
| 玻璃适配与官方产物 | `frontend-react/GLASS-MIGRATION.md`、`src/glass-inventory-{header,space,admin}.js`、`src/glass-system.css`、`build-space-glass.mjs` |

## 不变的交互与数据边界

- 保留原有原生链接、表单、下拉、复选和对话框语义，键盘焦点、输入法、Esc/默认取消、内层滚动和强制配色。没有批准不要调整登录/验证、账号、上传、删除或权限行为；确有必要先说明影响并保留服务器检查。所有涉及请求值的 SQL 走参数绑定。
- `data/site.db`、WAL/SHM、`data/media/`、旧 JSON、`data/preview.sqlite` 是私人运行数据，不进 Git、UI 夹具、导出、日志或截图；SQLite 未加密。不要借验证去查看真实账户、照片、会话、暗号、哈希、盐值或个人记录。不要用实际数据库给前端预览。测试后台由本地文件和假 API 虚拟提供，不能把真实管理会话透传。
- 经期默认私密、当前配对的另一半只读且须明确分享；在线明细需双方同意。不要将经期、在线明细等加入通用站点状态、后台通用浏览或快照。头像身份卡、现有浅深主题和在线状态含义不能因统合样式改掉；首页图像不加整屏灰罩。
- 相册在手机与桌面都是双页，保留奇数末页、粉色封面、现有页码及纸张翻转。移动卡片在各自纸页上下居中，28px 页角留在纸上且不抢照片操作；主分页、改名和删除保原命中。翻页须有明确意图；照片长按/无惯性微移不能误翻；首跨只有主动上一页才回封面。保持原折页算法，测正反、途中反向及首次/末页焦点。
- 正式环境用 Ubuntu Docker Compose + Caddy/HTTPS。未明确授权，不连接、修改或部署；获准后只同步应用代码与已验的静态产物，保留数据、证书卷及备份。先核对 `compose.yaml` 的运行依赖挂载（包括 `hero-messages.js`），不要用本机数据覆盖服务器。

## 玻璃与验证工作流

- 不把所有静态控件宣称是完整官方组件。现用完整官方为登录 ActionButton、相册二钮、一起玩三钮、后台三张统计 Card；首页五个原生链接只加 Lens。认证成功过场靠数字波形及 CSS 遮罩，不许用页面截图。其它映射是保语义的静态 CSS。锁版本和哈希见 `frontend-react/src/vendor/liquid-glass/registry-lock.json`。不使用整页截图或 DOM 采样，不让副本/窗口绘制私密表单、用户/媒体，不引入上游默认快照或整页 Sweep/Gather。
- 定向视觉优先从现有组件源与精准选择器改一次。共享 CSS 在 `frontend-react/src/glass-system.css` 与三个清单维护，`node frontend-react/build-glass-system.mjs --stdout` 生成单一区间；现用官方合包由 `node frontend-react/build-space-glass.mjs` 生成。先验后同步 `public/album-glass.js`、共享区间及有需要的缓存版本。不要删原生降级、添远程加载或重复挂载 WebGL。兼容减动、强制色、无 GPU。
- 后端用 `npm test`（隔离数据）；现用双页优先 `node tools/check-album-compact-spread.cjs`，旧 `npm run test:album` / `test:ui` 含旧单页断言，不作为当前双页通过依据。按触及范围跑 README 的登录/主页/头像/日常用例、`node frontend-react/check-glass-system.cjs --live` 和 `node frontend-react/check-glass-boundaries.cjs --graph`，需要隔离浏览器才加 `--browser`。正确区分需要已运行的 3010/3012 与纯离线命令。
- 用手机和桌面、鼠标/触屏/键盘、浅深主题及减动校对；检查首帧、过场中、收尾、有无焦点丢失和串触。结果只报告实际跑过、确认过的范围，不静默把旧断言或未启动的服务写成全绿。


## 按任务范围读取代码

- 先按任务定位最相关的模块，从该模块的入口、实现、样式和必要的测试读起。优先用定向文件搜索、关键词和调用链，只读取有用片段；不要默认扫描或通读全仓，也不要反复读取已经确认且未变化的内容。
- 仅在相关调用链、报错或失败测试明确指向共享组件、权限、接口或数据等依赖时，才按需扩大读取范围。把验证限制在本次变更及其直接影响面；用户明确要求全站审查时，按该任务的范围执行。
