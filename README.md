<p align="center">
  <img src="docs/assets/logo-256.png" width="96" alt="墨页 Inkstone Logo">
</p>

# 墨页 Inkstone

**一款本地优先的 Markdown 桌面编辑器。** 打开文档即可阅读排版后的全文，点击任意内容即可编辑对应 Markdown 源码。源码始终是唯一数据源，阅读与编辑不再需要切换模式。

支持 macOS、Windows 和 Linux。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/evidence/inkstone-v1-dark.webp">
    <img src="docs/evidence/inkstone-v1-light.webp" alt="墨页 1.0 的写作台、可编辑示例和本篇目录" width="880">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/shenziggy0/inkstone/releases/latest">下载最新版</a>
  ·
  <a href="https://github.com/shenziggy0/inkstone/issues">反馈问题</a>
  ·
  <a href="https://github.com/shenziggy0/inkstone/releases">版本记录</a>
</p>

## 为什么使用墨页

- **排版态就地编辑**：阅读时看到的是完整排版；点击内容即可编辑对应源码。粗体、链接、行内代码等标记在光标离开后收起。
- **整篇文档一致解析**：标题锚点、脚注、引用式链接、目录、YAML 属性卡片和 GitHub 警示块共享同一份解析上下文。
- **面向技术写作**：支持 GFM 表格、KaTeX 数学公式、Mermaid 图表和代码高亮。
- **文件与工作区**：文件树、全文搜索、最近文件、会话恢复、崩溃恢复、保存历史、逐行 diff 和外部修改提示。
- **主题与专注写作**：支持浅色、深色、纸张和自定义 CSS 主题；提供大纲、命令面板、专注模式与打字机模式。
- **本地导出**：支持自包含 HTML、无样式 HTML、整篇 PNG、PDF，以及复制为 Markdown / HTML。

## 快速上手

1.1.0 默认使用「简洁写作」，文件名居中，正文铺满写作区。点左上角的侧栏按钮查看大纲或文件，多篇文稿同时打开时显示标签栏。需要常驻排版工具时，在「偏好设置 → 外观 → 布局」选择「完整工作台」。两种布局分别记住侧栏的开合状态。

| 想做的事 | 操作 |
| --- | --- |
| 继续昨天的稿子 | 打开「文件 → 写作台」，或按 ⌘⇧Y / Ctrl+Shift+Y。可以看最近文稿、收藏、草稿箱和未完成的续写提示。 |
| 管理多篇稿件 | 右键标签可固定、左右移动或关闭其他未固定标签。在同一组里可直接拖动排序。 |
| 快速插入内容 | 在空行输入 `/`，可用中文或 `/todo`、`/table` 等关键词筛选。方向键选择，回车插入。 |
| 引用另一篇文稿 | 先把文件存到同一个工作目录。输入 `[[` 选择文稿，或输入 `[[文稿名#` 选择标题。补全后写入普通 Markdown 链接。 |
| 整理结构 | 打开「文稿信息与大纲」折叠章节、搜索文件夹内的标题。编辑时折叠内容自动展开。在偏好设置开启段落拖动后，可以在相邻的普通段落间拖放或按 ⌘/Ctrl+Alt+Shift+↑/↓ 移动。 |
| 查找配图和链接 | 打开「文件 → 图片与引用」，查看本地图片、失效引用、反向链接、标签和未引用图片。未扫描完整或资源目录共享时，部分图片只提供定位。 |
| 调整本地图片 | 鼠标停在独占一段、没有自定义标题的本地图片上，拖动右侧手柄。宽度写入 Markdown 图片标题，例如 `"inkstone-width:480"`。可选 WebP 压缩只在静态图转换后更小时采用。 |
| 查看写作量 | 点击底部字数调整每日目标。按输入和粘贴增加的非空白字符计算，含 Markdown 语法。计数及最近位置保存在本地。 |
| 分享文章 | 在「导出 → 排版与发布」选择公众号、技术博客、论文、长图、3∶4 分页卡片或博客草稿。卡片逐页预览，每次可打包最多 50 页 PNG。 |

### 草稿与恢复

桌面版默认在退出时将有内容的未命名新稿留在本机草稿箱，连同临时图片和续写提示一起保留。单独关闭草稿时可选「放入草稿箱」。在「偏好设置 → 草稿与图片」可以关闭退出时自动保留。已命名文件的保存提示、外部修改检查和异常退出恢复继续独立生效。草稿箱不会跨设备同步。

**回退旧版前**，请先将草稿另存为 Markdown 并核对配图，备份完整用户数据目录。0.2.2 及更早版本无法识别草稿箱，可能清理其中超过七天的临时图片。

### 可选的 AI 写作助手

助手默认关闭。进入「偏好设置 → 配置 AI 写作助手」，填写本地兼容接口或 HTTPS 服务地址和模型名。本地服务可使用 `http://127.0.0.1:11434/v1` 等回环地址。应用不附带模型。密钥由系统密钥库保护，无法使用密钥库时不会以明文保存。

选中最多 12,000 个字符，点击「AI 助手」，核对选文和目标服务后再发送。请求包含选区、任务指令与模型名。使用远程服务会把选文传给该服务，费用由服务提供方决定。可以取消请求、逐段取舍或一次撤销。模型改变段落数量时，按整个选区对比，避免错位替换。

### 本地博客交接

「另存为草稿」生成带 `draft: true` 的 Markdown。桌面版的「写入本地博客」需要手动选择含 `src/content/posts` 的 Astro 项目根目录，再次确认后新建 `<slug>.md` 并设为 `draft: false`。已有同名文件不会被覆盖。相对路径配图需先上传并替换地址。墨页不提交、不推送，也不运行网站部署命令。若目标目录已配置自动发布，新增文件可能被下一次部署公开。

## 下载安装

前往 [GitHub Releases](https://github.com/shenziggy0/inkstone/releases/latest) 下载最新版本。

自 1.0.0 起，墨页自有可授权部分允许非商业使用、学习、复制、修改和二次开发。商用须事先取得书面许可。第三方组件仍适用各自许可。详见 [非商业使用许可](LICENSE) 和应用内的 `dist/THIRD-PARTY-NOTICES.md`。

| 平台 | 当前发布渠道 | 安装方式 |
| --- | --- | --- |
| macOS Apple Silicon | ZIP（内含 DMG） | 解压后打开 DMG，按包内说明安装 |
| Windows x64 | ZIP（内含安装程序） | 解压后运行 EXE 安装程序 |
| Linux | AppImage 构建可用，桌面启动与系统关联仍待实机验证 | 暂无正式安装说明 |

macOS 安装包使用临时签名，未经 Apple 公证；Windows 安装程序未签名。首次打开时请先确认文件来自本仓库，并阅读安装包内的说明。

## 快速开始

需要 Node.js 22.12+、npm 和桌面运行环境。

```bash
npm ci
npm start
```

`npm start` 会先构建前端，再启动 Electron 桌面应用。

仅想预览界面时可运行：

```bash
npm run dev
```

> `npm run dev` 只启动浏览器预览，不具备真实桌面文件系统、原生菜单和完整导出能力；日常使用和桌面功能验证请运行 `npm start`。

首次启动 Electron 需要下载对应平台的运行时。如果下载受阻，可单独执行 `npx install-electron`。

## Markdown 与导出能力

| 类型 | 支持内容 |
| --- | --- |
| 基础 Markdown | 标题、列表、任务列表、引用、链接、图片、脚注、目录 |
| 技术文档 | GFM 表格、KaTeX、Mermaid、代码高亮、GitHub 风格警示块 |
| 本地资源 | 本地 Markdown 链接与锚点、图片资源迁移、外部文件修改提示 |
| 导出 | 自包含 HTML、无样式 HTML、PNG、PDF；Pandoc 相关格式取决于本机是否安装 Pandoc |

所有导出都在本地完成。HTML 导出会清洗内容；自定义主题 CSS 从本地主题目录读取。

## 隐私与安全

墨页按“打开 Markdown 文件不应执行代码，也不应主动联系其他主机”的原则设计：

- 文档内容按不可信输入处理，HTML 经 DOMPurify 白名单清洗。
- 图片和文档资源路径由主进程统一校验；拒绝 UNC、网络共享路径和符号链接逃逸，避免打开文档时意外建立网络连接。
- 渲染层启用 `contextIsolation` 与 `sandbox`，权限请求默认拒绝。
- 自定义主题只从本地主题目录读取，不允许网络或越界路径。

## 开发与测试

```bash
# 安装依赖并启动桌面开发模式
npm ci
npm start

# 单元测试
npm test

# 构建
npm run build
```

其他测试：

| 命令 | 用途 |
| --- | --- |
| `node test/desktop.mjs` | Playwright 驱动真实 Electron 的桌面端回归测试 |
| `node test/typora-parity.desktop.mjs` | Typora 1.14.18 对等专项：内置六套原创同风格主题、「主题」菜单、偏好分页/语法开关、只读、置顶、状态栏与导出格式菜单 |
| `node test/desk.desktop.mjs` | 真实文稿、固定标签、章节、引用、草稿和重启恢复。可用 `INKSTONE_BINARY` 指定打包后的可执行文件 |
| `node test/assistant.desktop.mjs` | 需自行启动本地模型，用 `INKSTONE_ASSISTANT_URL` 和 `INKSTONE_ASSISTANT_MODEL` 指定回环服务和模型 |
| `node test/perf.mjs` | 排版态输入延迟基准 |
| `npm run visual` | 生成桌面截图，供人工视觉检查 |

桌面测试依赖真实桌面会话、剪贴板和鼠标时序，不属于 CI 必过流程。CI 会在 Windows、macOS 和 Linux 上运行单元测试与构建。

## 当前状态与已知限制

- macOS Apple Silicon 已完成本机打开、编辑、保存和文件关联验证。
- Windows x64 与 Linux 已完成 CI 单测和构建；真实系统输入法、桌面启动及文件关联仍需实机验收。
- 活动编辑块由 CodeMirror 编辑 Markdown 源码，并非直接编辑渲染后的 DOM；超过 260,000 个 UTF-16 码元时回退为源码模式。
- 混合原始 HTML 的表格保留源码编辑；公式引擎使用 KaTeX，与 MathJax 的宏支持范围不同。
- Pandoc 未安装时，DOCX、ODT、EPUB、LaTeX、RST 等格式无法导出，会显示降级提示。

