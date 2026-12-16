# 情侣空间 · React 独立预览

此目录是原项目里的分阶段迁移入口，不会替换上一级 Node.js 网站。开发监听仅 `127.0.0.1:3012`。默认只显示合成数据，不连接 3010、不读/写 SQLite 或相册数据、不代理认证或 API。预览禁用真实站点接口、跨源加载和任何表单提交。需要避开旧站同主机 Cookie 的浏览器可试用 `http://glass-preview.localhost:3012/`（浏览器支持 .localhost 时），测试使用干净的独立会话。

首个模块：原情侣空间的顶栏、用官方 GlassButton / GlassCard 实现的首页交互、打开一组合成相册。不是原站全功能、新会话入口或发布版本。

原项目账号、角色权限、照片与合页动画、时间线、日常工具、心情及确认流程只是后续兼容清单，本次没有授权绑到真实数据边界或切换默认。

运行：`npm ci --ignore-scripts --no-audit --no-fund` → `npm run dev`。独立构建：`npm run build`。可使用本目录合成浏览器检查 `npm run test:preview`。版本和官方原样组件哈希见 `package-lock.json` / `src/vendor/liquid-glass/registry-lock.json`。

## 原网站：只增强相册的两枚按钮

整页 React 试验留在独立预览，不取代现用站。相册底栏只给「上一页」「下一页」接入官方完整 GlassButton；旧站仍处理翻页、首跨收合、最后一页禁用及焦点。

- 从项目根运行 `node frontend-react/build-album-glass-full.mjs`。验收并校对 `frontend-react/dist-album-glass-full/album-glass-full.js` 后，可只更新已注册的 `public/album-glass.js`，同步原 HTML 的静态指纹，并将 `src/album-full-button.css` 的同一段样式带进原 `public/space.css`。不新增服务器路由或端口。
- 官方 Button、两种箭头和 GLSL 不变。相册构建拒绝 DOM 快照模块并只输入生成的中性纸色，初始化异步等待 WebGL 着色器，准备期间或硬件不可用时翻页按钮仍可用。减少动态或系统强制配色使用原生版本。
- 隔离合成对照：`http://glass-preview.localhost:3012/classic-preview/?glass=album-full#memories`（`album-full-off` 为关闭官方按钮的对照）。旧 `album` / `album-off` 保留为“曾只有玻璃层”的负控。它们都不代理正式后端。

## 现用站顶栏的 GlassLens

现用站继续保留原生 `nav` 和五个原有链接。导航只借用官方 `GlassLens` 的视觉游标，不引入 radio Tabs 或数字 GlassCounter。游标的两路取样只画预制轨道和五组公共固定字/矢量，不读取页面内容或真实图片。

从项目根运行 `node frontend-react/build-space-glass.mjs`。组合产物 `frontend-react/dist-space-glass/space-glass.js` 同时包含已经验收的官方相册按钮，共用异步 WebGL 引擎。验收后可只更新已注册的 `public/album-glass.js`，同步 HTML 静态指纹，并将 `src/space-nav-glass.css` 的样式同步到原 `public/space.css`。

合成对照 `http://glass-preview.localhost:3012/classic-preview/?glass=nav#overview` 与 `glass=nav-off` 保留同一相册版本。运行 `node frontend-react/check-top-nav.cjs` 可检查原链接、触屏、键盘、历史和真实游标绘制。
