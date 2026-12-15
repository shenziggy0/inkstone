<p align="center">
  <img src="docs/assets/logo-256.png" width="96" alt="墨页 Inkstone Logo">
</p>

# 墨页 Inkstone

**一款本地优先的 Markdown 桌面编辑器。** 打开文档即可阅读排版后的全文，点击任意内容即可编辑对应 Markdown 源码。源码始终是唯一数据源，阅读与编辑不再需要切换模式。

支持 macOS、Windows 和 Linux。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/evidence/inkstone-glass-dark.webp">
    <img src="docs/evidence/inkstone-glass-light.webp" alt="墨页的文稿库、浮动工具栏和写作区" width="880">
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
| `node test/perf.mjs` | 排版态输入延迟基准 |
| `npm run visual` | 生成桌面截图，供人工视觉检查 |

桌面测试依赖真实桌面会话、剪贴板和鼠标时序，不属于 CI 必过流程。CI 会在 Windows、macOS 和 Linux 上运行单元测试与构建。

## 当前状态与已知限制

- macOS Apple Silicon 已完成本机打开、编辑、保存和文件关联验证。
- Windows x64 与 Linux 已完成 CI 单测和构建；真实系统输入法、桌面启动及文件关联仍需实机验收。
- 活动编辑块由 CodeMirror 编辑 Markdown 源码，并非直接编辑渲染后的 DOM；超过 260,000 个 UTF-16 码元时回退为源码模式。
- 混合原始 HTML 的表格保留源码编辑；公式引擎使用 KaTeX，与 MathJax 的宏支持范围不同。
- Pandoc 未安装时，DOCX、ODT、EPUB、LaTeX、RST 等格式无法导出，会显示降级提示。

