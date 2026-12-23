# Rxmd

灵感源自 Typora 的现代桌面 Markdown 编辑器，基于 **React 18 + TypeScript + Vite + Electron** 构建，融合极简所见即所得写作体验、纯正 Markdown 源码同步、KaTeX 数学公式、Mermaid v12.4.1 图表以及交互式 SVG 矢量手绘白板。

## 核心特性

### 写作与视图体验
- **双模式无缝切换**：实时所见即所得（WYSIWYG）与纯 Markdown 源代码模式（支持行号显示），切换时保留光标位置与视图上下文。
- **专注与排版**：支持专注模式（`F8`）、打字机模式（`F9`），以及字号、版心最大宽度、行高、拼写检查和自动保存配置。
- **6 套经典主题**：`GitHub`、`Newsprint`、`Night`、`Pixyll`、`Whitey`、`Gothic`，支持中英双语界面（简体中文 / English）。
- **文档大纲与检索**：可折叠、可拖拽宽度的文档大纲侧边栏；支持历史文件记录、查找与替换（区分大小写 / 全字匹配 / 正则表达式）以及词数、字符数、行数与预计阅读时间统计。

### Markdown 与富媒体支持
- **完整基础语法**：标题、引用块、无序 / 有序 / 任务列表、水平分割线、加粗 / 斜体 / 下划线 / 删除线 / 高亮、行内代码、上下标、超链接与图片（支持配置默认本地图片目录 `./assets`）。
- **增强块级元素**：代码块语法高亮（`lowlight` / `highlight.js`）、表格浮动工具栏与快速插入弹窗、`[TOC]` 目录、YAML Front Matter、GitHub 风格提示块（`NOTE` / `TIP` / `IMPORTANT` / `WARNING` / `CAUTION`）。
- **数学公式**：集成 KaTeX 0.19，支持行内公式与块级公式实时渲染。
- **图片灯箱预览**：内置媒体灯箱组件，方便查看与缩放文档图片。

### 图表与交互式手绘白板
- **Mermaid v12.4.1（含 ELK 布局）**：内置图表与白板模板库（`Ctrl + Shift + D`），支持自动跟随深浅色主题切换、缩放预览、编辑源码 / 分栏编辑 / 仅预览、复制语法以及导出 SVG / PNG。支持类型包括：
  - `flowchart` / `flowchart-elk`、`sequenceDiagram`、`classDiagram`、`stateDiagram-v2`、`erDiagram`
  - `architecture-beta`、`packet-beta`、`block-beta`、`C4Context`、`requirementDiagram`
  - `kanban`、`gantt`、`timeline`、`gitGraph`、`journey`、`mindmap`
  - `radar-beta`、`treemap-beta`、`xychart-beta`、`sankey-beta`、`venn-beta`、`ishikawa-beta`、`quadrantChart`、`pie`
- **交互式 SVG 矢量白板（`draw`）**：支持矩形、圆角矩形、菱形、椭圆、直线、箭头、自由画笔、文字标注、橡皮擦、手绘质感、撤销 / 重做、缩放、JSON 编辑，以及 SVG / PNG 导出。

### 导出与桌面端集成
- **多格式导出**：
  - 独立 **HTML**（包含当前主题样式、KaTeX 公式与 SVG 图表，可离线打开）
  - **PDF**（Electron 环境直接生成 PDF；浏览器预览模式调用系统打印面板）
  - **Markdown**（`.md`）
- **Windows 桌面能力**：支持 `.md`、`.markdown`、`.mdx` 文件关联，未保存更改关闭提醒；同时也支持浏览器预览模式体验核心编辑与导入导出功能。

## 技术栈

| 类别 | 技术选型 |
| --- | --- |
| 前端框架 | React 18、TypeScript 5.9、Vite 6 |
| 编辑器引擎 | TipTap v3（ProseMirror） |
| 代码高亮 | lowlight、highlight.js |
| 公式与图表 | KaTeX 0.19、Mermaid 12.4.1、`@mermaid-js/layout-elk` |
| 图标库 | Lucide React |
| 桌面容器与打包 | Electron 39、electron-builder 26 |
| 测试 | Vitest 4、jsdom |

## 本地开发

环境要求：Node.js 与 npm。

```bash
# 1. 安装依赖
npm install

# 2. 浏览器预览模式（默认 http://localhost:5173）
npm run dev

# 3. Electron 桌面开发模式（同时启动 Vite 与 Electron）
npm run electron:dev
```

其他常用命令：

```bash
# 类型检查
npm run typecheck

# 构建前端产物（dist/）
npm run build

# 预览构建结果
npm run preview

# 启动 Electron（需先执行 npm run build）
npm run electron:start

# 运行单元测试
npm test

# 监听模式运行测试
npm run test:watch
```

## Windows 打包

可以直接使用项目根目录的打包脚本 `build-exe.bat`，或通过 npm 命令执行：

```powershell
# 生成免安装便携版与 NSIS 安装包（输出至 release\）
.\build-exe.bat
# 等效命令：
npm run dist:win

# 仅生成未打包目录（输出至 release\win-unpacked\Rxmd.exe）
.\build-exe.bat --dir
# 等效命令：
npm run pack

# 打包完成后不暂停等待按键
.\build-exe.bat --no-pause
```

> 打包前请先关闭正在运行的 `Rxmd.exe`，避免 `release\` 目录文件被占用。

默认产物（`<version>` 对应 `package.json` 中的版本号）：
- `release\Rxmd-<version>-portable.exe`（便携版）
- `release\Rxmd-Setup-<version>.exe`（NSIS 安装包）
- `release\win-unpacked\Rxmd.exe`（免安装目录）

## GitHub Actions 自动打包与应用内自动升级

项目内置 [.github/workflows/release.yml](.github/workflows/release.yml)，支持自动构建 Windows 安装包并发布到 GitHub Releases：

- **发布新版本**：更新 `package.json` 中的版本号并提交后，推送对应版本标签（例如 `v1.0.1`），GitHub Actions 会自动执行类型检查、单元测试、构建打包，并上传 `Rxmd-Setup-<version>.exe`、`Rxmd-<version>-portable.exe`、`.blockmap` 和 `latest.yml` 至 Releases。
- **手动打包测试**：也可在 GitHub Actions 页面手动触发 `Build & Release Windows`（可选仅上传 workflow artifact 而不发布 Release）。
- **应用内自动升级**：
  - 使用 **NSIS 安装版**（`Rxmd-Setup-<version>.exe`）时，启动后会在后台自动检查 GitHub Releases 最新版本（也可在菜单栏 **帮助 → 检查更新...** 或 **关于 Rxmd** 中手动检查），下载完成后提示 **立即重启并更新**（若存在未保存更改会先提示保存）。
  - 使用 **便携版**（`Rxmd-<version>-portable.exe`）时，检测到新版本会提示并引导前往 Release 页面手动下载。

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + N` | 新建文档 |
| `Ctrl + O` | 打开文件 |
| `Ctrl + S` | 保存文档 |
| `Ctrl + Shift + L` | 显示 / 隐藏侧边栏 |
| `Ctrl + /` | 切换所见即所得 / 源代码模式 |
| `Ctrl + F` | 查找 |
| `Ctrl + H` | 查找与替换 |
| `Ctrl + B / I / U` | 加粗 / 斜体 / 下划线 |
| `Ctrl + K` | 插入超链接 |
| `Ctrl + T` | 插入表格 |
| `Ctrl + Shift + D` | 打开图表与白板模板库 |
| `Ctrl + ,` | 打开偏好设置 |
| `F8` | 切换专注模式 |
| `F9` | 切换打字机模式 |

## 目录结构

```text
.
├── build/                 # 应用图标与图标生成脚本
├── electron/              # Electron 主进程（main.cjs）与预加载脚本（preload.cjs）
├── src/
│   ├── components/
│   │   ├── common/        # 通用源码编辑器、媒体灯箱
│   │   ├── diagrams/      # Mermaid 图表块、手绘白板与模板库弹窗
│   │   ├── editor/        # WYSIWYG / 源码编辑器、查找替换、表格浮动工具栏
│   │   ├── layout/        # 菜单栏、大纲侧边栏、状态栏
│   │   └── modals/        # 偏好设置、导出、插入表格、关于、未保存提示等弹窗
│   ├── extensions/        # TipTap 自定义节点（代码块、公式、图表、图片、目录、Front Matter）
│   ├── samples/           # 内置示例文档
│   ├── services/          # 文件读写与导出服务
│   ├── styles/            # 应用、编辑器、打印与 6 套主题样式
│   ├── types/             # TypeScript 类型定义
│   └── utils/             # Markdown 编解码、剪贴板、图表导出与模板、统计、国际化
├── build-exe.bat          # Windows 一键打包脚本
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```
