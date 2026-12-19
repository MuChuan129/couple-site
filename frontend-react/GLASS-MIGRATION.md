# Liquid Glass 接入与维护

适用于原项目本机 3010 的登录、前台和后台。没有新增路由、改数据库或替换框架。隔离预览 3012 只使用合成资料。

**三种状态要分开**：完整官方组件直接用锁定上游源码；官方光学层保留其它原生语义；外观适配不声称是完整官方组件。未对应到现有功能的组件不凭空添加。

| 上游目录 | 本站对应及当前方式 |
|---|---|
| Button | 相册上/下一页、三个游戏入口（match / arcade / talk，与三消、拳皇、转盘一一对应），以及打开出行弹窗时的「管理清单」，均可增强为官方 GlassButton。管理按钮的原生版本保留权限和业务动作。编辑/删除/取消/移动端返回等外层控件只采用共享静态外壳，不改游戏核心。 |
| Action Button | 登录为完整 GlassActionButton，Promise 等原两阶段验证和授权读取；其它保存、发送与上传保留原原生表单/按钮。 |
| Tabs | 顶栏官方 GlassLens 保留 5 个原生链接与历史；后台真栏目原生按钮使用静态当前项，不在数据区加载 Lens。 |
| Badge | 后台账号状态、纪念日日期、心情时效采用共享徽标外观；头像在线文字、绿光/灰黑点不改含义。 |
| Slide to Confirm | 不适用。本站现有的是明确的二次确认；不把真正删除、认证或授权变成滑动操作。 |
| Card | 后台概览的用户／照片／纪念日三张统计卡是完整官方 GlassCard，其他合适卡片使用现有原生表面与相同主题；不为每张卡常驻 GPU，不包真实相册照片。 |
| Slider | 目前无连续取值范围控件。上传进度、页码、日期与时间记录不是可拖滑块。 |
| Switch | 现有心情分享、隐私等动作按原接口确认后才更新；保留真实按钮及已授权状态，使用静态开关外观。 |
| Checkbox | 永久弹幕是真原生复选框，保留 label/disabled/checked 和浏览器强制颜色。单选心情不是复选。 |
| Select | 相册月份、纪念日排序、出行清单展示和管理两处行程选择器使用同一个官方 GlassSelect 桥，值和 change 仍属于原生 select；弹窗内的选项列表挂在该 dialog 内，减动、强制颜色、无 WebGL2 或脚本未加载时用原生。其余原生选择不因此改成菜单。 |
| Button Group | 相邻导航/操作保持原布局和功能。相册“上一页 / 页码 / 下一页”不是工具栏选项组，不新造焦点组。 |
| Dropdown Menu | 顶栏、后台已有展开控件保留原路由、悬停/触屏、权限及焦点；不添加新菜单入口。 |
| Popover | 原顶栏心情与资料浮层沿用现有 open/inert/草稿机制，静态玻璃外壳。 |
| Menu | 现有菜单动作保留真按钮/链接；个人资料、后台、退出不因视觉增加第二次动作。 |
| Search | 足迹与数据库原检索保留既有数据源、键盘、限制和服务端过滤，不增加搜索 API。 |
| Input | 原生字段保留 IME/表单校验；相册重命名、纪念日和后台转盘主题/题面只接入静态字段与错误样式。公开盘面与结果仍读同一题面，光学层不读输入。 |
| Dialog | 原生对话框沿用焦点回归、Esc、默认取消、内滚和确认状态。大图和认证框保持原信任边界，不加全页玻璃采样。 |
| Accordion | 既有经期、足迹、后台结构等 details/summary 可折叠区域保留原非脚本键盘语义。 |
| Toast | 原独立 live-region 和位置保留；不导入扫屏截图的 Gather。头像跟手浮字不并入全局提示。 |
| Date Reel | 日期、时区与全天日期沿用原生输入。未将隐私日期与原浏览器键盘校验换成滚筒。 |
| Sweep | 登录通过后使用官方圆波数学，CSS 揭开实时页面；官方会复制整个文档的 renderer 未打包。 |

## 只维护一份

- 各域匹配与相应保留约束在 `src/glass-inventory-{header,space,admin}.js`。这些文件没有运行时副作用。
- `src/glass-system.css` 是组件样式与主题令牌。运行 `node frontend-react/build-glass-system.mjs --stdout` 可重建 `public/space.css` 中的单一生成区间。动态对话、按钮和输入的外观适配由精确 CSS 选择器命中，无该适配的运行时监听器或额外网络。实际官方局部组件只用同一引擎：主页三个游戏按钮与后台三个统计卡在可见后挂载，强制颜色、减动或不支持时保留原生。
- 官方现用代码及唯一引擎走 `build-space-glass.mjs`，追踪官方清单与源哈希在 `src/vendor/liquid-glass/registry-lock.json`。构建必须拒绝引入 `dom-snapshot`、`glass-sweep` 或 Gather 图像逻辑。不要在真实登录、相册或后台使用上游默认全页面采样。
- 合成回归：`node frontend-react/check-glass-system.cjs`；原厂边界 `node frontend-react/check-glass-boundaries.cjs --graph --browser`；已监听的 3010 静态核验 `node frontend-react/check-glass-system.cjs --live`。另外可运行 `node frontend-react/check-play-glass-buttons.cjs --live` 与 `node frontend-react/check-admin-glass-cards.cjs --live` 检测真实静态包的官方局部组件。后台文档在浏览器合成，所有测试均不读取真实账号或媒体。

- 本轮静态变体使用 `data-ui-button="primary|secondary|icon|danger"`、`data-ui-field`、`data-ui-error`；后台保留自身最终一层静态材质与原生弹窗（包括转盘编辑器）。日记本和出行清单入口沿用四卡布局，但清单 A4 纸面、日记页面、游戏盘面不是通用按钮，不为它们增加 WebGL。测试说明：`node frontend-react/check-shared-controls.cjs` 使用独立合成页面验证，绝不访问实际成员、留言、图片或数据库。

## 新页面复用入口

- 原生按钮、字段、错误和玻璃表面使用 `data-ui-button`（primary/secondary/icon/danger）、`data-ui-field`、`data-ui-error`、`data-ui-surface="glass-form"`；样式只在 `src/glass-system.css` 维护。`/register` 的 `#registrationGlassStyles` 用 `--register-inline` 重新生成，继续遵守只许内联样式的现有 CSP。
- 纪念日继续用原厂 `GlassPopover` 和原表单，`SpaceConfirm` 与它共用表面/按钮，不共用提交逻辑。通知继续用原厂 `GlassToaster` / `GlassToast`，详情和可执行操作由业务选择，未提供操作不画按钮；`gather={false}`。
