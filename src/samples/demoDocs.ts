import type { DrawScene, FileNode, SampleDocument } from '../types/typora';

const WELCOME_DRAW_SCENE: DrawScene = {
  version: 1,
  width: 720,
  height: 300,
  elements: [
    {
      id: 'welcome-box-1',
      type: 'roundedRect',
      x: 40,
      y: 95,
      width: 155,
      height: 76,
      text: 'Markdown 源码',
      fontSize: 15,
      stroke: '#2563eb',
      fill: '#dbeafe',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'welcome-arrow-1',
      type: 'arrow',
      x: 195,
      y: 133,
      width: 75,
      height: 0,
      points: [
        { x: 0, y: 0 },
        { x: 75, y: 0 },
      ],
      stroke: '#334155',
      fill: 'transparent',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'welcome-diamond-1',
      type: 'diamond',
      x: 275,
      y: 80,
      width: 150,
      height: 106,
      text: '实时所见即所得',
      fontSize: 14,
      stroke: '#7c3aed',
      fill: '#ede9fe',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'welcome-arrow-2',
      type: 'arrow',
      x: 425,
      y: 133,
      width: 75,
      height: 0,
      points: [
        { x: 0, y: 0 },
        { x: 75, y: 0 },
      ],
      stroke: '#334155',
      fill: 'transparent',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'welcome-ellipse-1',
      type: 'ellipse',
      x: 505,
      y: 90,
      width: 170,
      height: 86,
      text: 'HTML / PDF 导出',
      fontSize: 15,
      stroke: '#059669',
      fill: '#d1fae5',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'welcome-note-1',
      type: 'text',
      x: 215,
      y: 235,
      width: 280,
      height: 28,
      text: '双击画布或使用上方工具栏自由编辑矢量图形',
      fontSize: 13,
      stroke: '#475569',
      fill: 'transparent',
      strokeWidth: 1,
      roughStyle: false,
    },
  ],
};

const DIAGRAM_SHOWCASE_DRAW_SCENE: DrawScene = {
  version: 1,
  width: 760,
  height: 360,
  elements: [
    {
      id: 'arch-client',
      type: 'roundedRect',
      x: 36,
      y: 135,
      width: 148,
      height: 76,
      text: 'Rxmd\nReact + TipTap',
      fontSize: 14,
      stroke: '#2563eb',
      fill: '#eff6ff',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'arch-arrow-ipc',
      type: 'arrow',
      x: 184,
      y: 173,
      width: 82,
      height: 0,
      points: [
        { x: 0, y: 0 },
        { x: 82, y: 0 },
      ],
      stroke: '#1e293b',
      fill: 'transparent',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'arch-gateway',
      type: 'diamond',
      x: 270,
      y: 118,
      width: 156,
      height: 110,
      text: 'Render Engine\nMermaid / KaTeX',
      fontSize: 13,
      stroke: '#9333ea',
      fill: '#faf5ff',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'arch-arrow-top',
      type: 'arrow',
      x: 426,
      y: 148,
      width: 94,
      height: -62,
      points: [
        { x: 0, y: 0 },
        { x: 94, y: -62 },
      ],
      stroke: '#0f766e',
      fill: 'transparent',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'arch-arrow-bottom',
      type: 'arrow',
      x: 426,
      y: 196,
      width: 94,
      height: 62,
      points: [
        { x: 0, y: 0 },
        { x: 94, y: 62 },
      ],
      stroke: '#b45309',
      fill: 'transparent',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'arch-svg',
      type: 'rect',
      x: 525,
      y: 44,
      width: 188,
      height: 74,
      text: 'SVG / PNG 矢量导出',
      fontSize: 14,
      stroke: '#0f766e',
      fill: '#f0fdfa',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'arch-fs',
      type: 'ellipse',
      x: 525,
      y: 226,
      width: 188,
      height: 78,
      text: '本地工作区 & PDF',
      fontSize: 14,
      stroke: '#b45309',
      fill: '#fffbeb',
      strokeWidth: 2,
      roughStyle: true,
    },
    {
      id: 'arch-freehand',
      type: 'freehand',
      x: 265,
      y: 280,
      width: 170,
      height: 24,
      points: [
        { x: 0, y: 12 },
        { x: 35, y: 2 },
        { x: 75, y: 18 },
        { x: 120, y: 4 },
        { x: 170, y: 12 },
      ],
      stroke: '#ec4899',
      fill: 'transparent',
      strokeWidth: 2.5,
      roughStyle: false,
    },
    {
      id: 'arch-caption',
      type: 'text',
      x: 240,
      y: 318,
      width: 240,
      height: 24,
      text: '支持拖拽绘制、手绘风格切换与 JSON 双向编辑',
      fontSize: 13,
      stroke: '#64748b',
      fill: 'transparent',
      strokeWidth: 1,
      roughStyle: false,
    },
  ],
};

export const SAMPLE_DOCUMENTS: SampleDocument[] = [
  {
    id: 'sample-welcome',
    filename: '欢迎使用 & 功能指南.md',
    title: {
      'zh-CN': '欢迎使用 & 功能指南',
      'en-US': 'Welcome & Feature Guide',
    },
    description: {
      'zh-CN': '全面演示 Typora 所见即所得写作、源码模式、主题切换、公式与图表白板能力。',
      'en-US': 'Interactive walkthrough of Typora WYSIWYG writing, source mode, themes, math, and whiteboard.',
    },
    category: 'guide',
    content: `---
title: 欢迎使用 Rxmd
author: Rxmd
date: 2026-12-11
tags: [Markdown, Rxmd, 效率写作, 图表]
---

# 欢迎使用 Rxmd

[TOC]

**Rxmd** 是一款融合 **所见即所得（Live Preview）** 与 **标准 Markdown 源码** 的现代化桌面写作工具，支持 6 套经典 Typora 主题、KaTeX 数学公式、Mermaid 最新图表引擎以及交互式手绘矢量白板。

> 提示：按下 \`Ctrl + /\` 可随时在实时预览与源代码模式之间切换；按下 \`F8\` 开启专注模式，\`F9\` 开启打字机模式。

---

## 1. 核心排版与行内样式

日常写作中，你可以直接使用 Markdown 快捷语法或顶部工具栏完成丰富排版：

- **加粗文本**（\`**文本**\`）、*斜体强调*（\`*文本*\`）、<u>下划线</u>（\`<u>文本</u>\`）与 ~~删除线~~（\`~~文本~~\`）
- ==重点高亮标记== 与行内代码 \`const editor = useTypora()\`
- 科学下标与上标：水的化学式是 H<sub>2</sub>O，爱因斯坦质能方程是 $E = mc^2$
- 超链接与本地资源：[Typora 官方语法参考](https://support.typora.io/)

### 1.1 任务清单（Task List）

- [x] 配置 6 套 Typora 经典主题（GitHub / Newsprint / Night / Pixyll / Whitey / Gothic）
- [x] 支持 Markdown 所见即所得编辑与源码双模同步
- [x] 集成 Mermaid v12 全新图表引擎与 SVG/PNG 导出
- [ ] 点击此复选框试试交互式任务状态切换

---

## 2. 表格与代码高亮

### 2.1 快捷键速查表

| 功能模块 | 快捷键 | 说明 |
| :--- | :---: | :--- |
| 切换源码模式 | \`Ctrl + /\` | 在所见即所得与纯文本源码间切换 |
| 切换侧边栏 | \`Ctrl + Shift + L\` | 折叠或展开文档大纲 |
| 查找与替换 | \`Ctrl + F\` / \`Ctrl + H\` | 支持大小写、全字匹配与正则表达式 |
| 专注 / 打字机模式 | \`F8\` / \`F9\` | 淡化非当前段落并保持光标居中 |
| 偏好设置 | \`Ctrl + ,\` | 调整字体大小、版心宽度与语言（中/英） |

### 2.2 语法高亮代码块

\`\`\`typescript
export interface TyporaWorkspace {
  theme: 'github' | 'newsprint' | 'night' | 'pixyll' | 'whitey' | 'gothic';
  viewMode: 'wysiwyg' | 'source';
  autoSave: boolean;
}

export function summarizeWords(text: string): number {
  const cjk = (text.match(/[\\u4e00-\\u9fff]/g) ?? []).length;
  const latin = (text.replace(/[\\u4e00-\\u9fff]/g, ' ').match(/[A-Za-z0-9_'-]+/g) ?? []).length;
  return cjk + latin;
}
\`\`\`

---

## 3. KaTeX 数学公式

行内公式可直接写作 $\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}$，块级公式使用 \`$$\` 包裹：

$$
\\mathcal{L}(\\theta) = -\\frac{1}{N} \\sum_{i=1}^{N} \\left[ y_i \\log \\hat{y}_i + (1 - y_i) \\log (1 - \\hat{y}_i) \\right] + \\frac{\\lambda}{2} \\|\\theta\\|_2^2
$$

---

## 4. 嵌入式图表与手绘白板

### 4.1 Mermaid 流程示例

\`\`\`mermaid
flowchart LR
    A[输入 Markdown 文本] --> B{编辑模式}
    B -->|所见即所得| C[TipTap 实时渲染]
    B -->|源代码| D[双栏/行号源码编辑]
    C --> E[KaTeX + Mermaid + Draw]
    D --> E
    E --> F[导出 HTML / PDF / MD]
\`\`\`

### 4.2 交互式手绘矢量白板（\`draw\` 代码块）

下方是一个可直接在文档内拖拽绘制、修改颜色与手绘质感的矢量画板[^1]：

\`\`\`draw
${JSON.stringify(WELCOME_DRAW_SCENE, null, 2)}
\`\`\`

[^1]: \`draw\` 代码块底层以标准 JSON 保存矢量图形元素，可在源码模式或画板内一键切换查看。
`,
  },
  {
    id: 'sample-diagrams',
    filename: '最新画图功能全览.md',
    title: {
      'zh-CN': '最新画图功能全览',
      'en-US': 'Modern Diagrams & Whiteboard Showcase',
    },
    description: {
      'zh-CN': '完整覆盖 Mermaid 经典与最新 Beta 图表语法及交互式矢量白板示例。',
      'en-US': 'Complete tested showcase of classic & latest Mermaid v12 diagrams plus vector whiteboard.',
    },
    category: 'diagrams',
    content: `---
title: 最新画图功能全览（Mermaid v12 + 交互式白板）
author: Rxmd
date: 2026-12-11
tags: [Mermaid, 架构图, 看板, 雷达图, 鱼骨图, 白板]
---

# 最新画图功能全览

[TOC]

本篇示例文档经本地 **Mermaid v12.4.1** 实测验证，覆盖**经典核心图表**、**最新现代图表**与**交互式手绘矢量白板**。点击任意图表右上角工具栏即可切换源码分栏编辑、缩放视图或导出高清 SVG / PNG。

---

## 一、架构、网络与系统拓扑（新特性）

### 1. 云原生系统架构图（\`architecture-beta\`）

\`\`\`mermaid
architecture-beta
    group edge(cloud)[云边缘入口]
    group core(server)[核心微服务集群]
    group data(database)[数据存储层]

    service cdn(internet)[全球加速 CDN] in edge
    service gw(server)[API 网关] in edge
    service auth(server)[统一认证服务] in core
    service engine(server)[文档渲染引擎] in core
    service cache(disk)[Redis 缓存] in data
    service db(database)[PostgreSQL 主库] in data

    cdn:R --> L:gw
    gw:R --> L:auth
    auth:R --> L:engine
    auth:B --> T:cache
    engine:B --> T:db
\`\`\`

### 2. 分层模块布局图（\`block-beta\`）

\`\`\`mermaid
block-beta
    columns 3
    ui["桌面 UI 壳层"]:3
    space:3
    editor["TipTap WYSIWYG"] source["Markdown 源码"] outline["实时大纲"]
    space:3
    mermaid["Mermaid 12"] katex["KaTeX 公式"] draw["SVG 手绘白板"]

    ui --> editor
    ui --> source
    editor --> mermaid
    editor --> draw
\`\`\`

### 3. 网络协议数据包结构图（\`packet-beta\`）

\`\`\`mermaid
packet-beta
title TCP 报文头部结构示例
0-15: "源端口 (Source Port)"
16-31: "目的端口 (Dest Port)"
32-63: "序列号 (Sequence Number)"
64-95: "确认号 (Ack Number)"
96-99: "首部长度"
100-105: "保留位"
106-111: "控制标志"
112-127: "窗口大小 (Window)"
\`\`\`

---

## 二、规划、看板与根因分析（新特性）

### 4. 敏捷研发看板（\`kanban\`）

\`\`\`mermaid
kanban
    todo[待办 Backlog]
        task1[支持多标签页工作区]
        task2[补充 E2E 导出单测]
    inprogress[进行中 In Progress]
        task3[优化大图表缩放手势]@{ assigned: "Alice", ticket: "TY-108", priority: "High" }
        task4[完善深色主题代码配色]@{ assigned: "Bob", ticket: "TY-112", priority: "Normal" }
    review[待验收 Review]
        task5[KaTeX 行内公式编辑浮层]@{ assigned: "Carol", ticket: "TY-099", priority: "High" }
    done[已完成 Done]
        task6[TipTap 表格浮动工具栏]
\`\`\`

### 5. 鱼骨图 / 因果分析图（\`ishikawa-beta\`）

\`\`\`mermaid
ishikawa-beta
    发布延期复盘
        需求阶段
            评审颗粒度不足
            中途新增临时需求
        工程实现
            核心模块耦合偏高
            单测覆盖不够充分
        测试验证
            回归环境偶发抖动
            手工回归耗时较长
        交付运维
            打包脚本缺少自动校验
\`\`\`

### 6. 思维导图（\`mindmap\`）

\`\`\`mermaid
mindmap
  root((Rxmd))
    所见即所得编辑
      标题与大纲联动
      表格快捷操作
      实时任务清单
    可视化引擎
      Mermaid v12 全家桶
      KaTeX 数学排版
      交互式矢量白板
    多端与导出
      Electron 本地读写
      独立 HTML 导出
      打印级 PDF 输出
\`\`\`

### 7. 时间轴（\`timeline\`）

\`\`\`mermaid
timeline
    title 产品演进路线图
    2026 Q1 : 核心编辑器上线 : 6 套 Typora 主题
    2026 Q2 : Mermaid v12 架构与看板支持 : KaTeX 实时预览
    2026 Q3 : 交互式手绘矢量白板 : 本地图片资源自动管理
    2026 Q4 : 跨平台桌面端打包发布 : 高清 HTML/PDF 导出
\`\`\`

---

## 三、数据洞察与定量图表（新特性）

### 8. 多维能力雷达图（\`radar-beta\`）

\`\`\`mermaid
radar-beta
    title 编辑器核心维度评估
    axis speed["响应速度"], ext["图表生态"], ux["写作沉浸感"], export["导出质量"], offline["离线可用性"]
    curve v2["Rxmd v2"]{speed: 92, ext: 96, ux: 95, export: 90, offline: 94}
    curve v1["传统网页编辑器"]{speed: 74, ext: 60, ux: 72, export: 68, offline: 45}
    showLegend true
    ticks 5
    max 100
    min 0
    graticule polygon
\`\`\`

### 9. 矩形树图（\`treemap-beta\`）

\`\`\`mermaid
treemap-beta
"年度研发投入分布（万元）"
    "核心编辑器引擎"
        "TipTap 扩展": 180
        "Markdown 双向转换": 120
    "可视化与公式"
        "Mermaid 12 集成": 140
        "矢量白板画布": 160
        "KaTeX 渲染": 60
    "桌面端与质量"
        "Electron IPC": 95
        "自动化测试": 85
\`\`\`

### 10. 组合柱状与折线图（\`xychart-beta\`）

\`\`\`mermaid
xychart-beta
    title "月度活跃文档与平均创作字数趋势"
    x-axis ["1月", "2月", "3月", "4月", "5月", "6月"]
    y-axis "文档数 / 百字" 0 --> 120
    bar [42, 56, 68, 79, 95, 112]
    line [38, 49, 63, 74, 88, 106]
\`\`\`

### 11. 桑基流量图（\`sankey-beta\`）

\`\`\`mermaid
sankey-beta
Local Draft,WYSIWYG Editor,60
External Import,WYSIWYG Editor,25
WYSIWYG Editor,HTML Export,35
WYSIWYG Editor,PDF Print,30
WYSIWYG Editor,Git Sync,20
\`\`\`

### 12. 韦恩集合图（\`venn-beta\`）

\`\`\`mermaid
venn-beta
    title 技术能力交集
    set A["Markdown 写作"] : 12
    set B["可视化图表"] : 12
    set C["本地桌面端"] : 10
    union A, B["技术文档"] : 4
    union B, C["离线演示"] : 3
    union A, C["知识库"] : 4
    union A, B, C["Rxmd"] : 2
\`\`\`

### 13. 象限分析图（\`quadrantChart\`）

\`\`\`mermaid
quadrantChart
    title 功能优先级评估矩阵
    x-axis 低开发成本 --> 高开发成本
    y-axis 低用户价值 --> 高用户价值
    quadrant-1 战略投入
    quadrant-2 快速落地
    quadrant-3 暂缓观察
    quadrant-4 按需排期
    主题切换: [0.22, 0.85]
    Mermaid 12: [0.38, 0.92]
    交互白板: [0.74, 0.88]
    云端协同: [0.88, 0.52]
    自定义字体: [0.25, 0.42]
\`\`\`

---

## 四、经典核心图表全覆盖

### 14. 流程图（\`flowchart\`）

\`\`\`mermaid
flowchart TD
    Start([打开文档]) --> Parse[解析 Markdown AST]
    Parse --> Branch{包含图表块?}
    Branch -->|Mermaid| RenderM[Mermaid v12 异步渲染]
    Branch -->|Draw JSON| RenderD[SVG 交互画板]
    Branch -->|纯文本| RenderT[ProseMirror 富文本节点]
    RenderM --> Done([完成呈现])
    RenderD --> Done
    RenderT --> Done
\`\`\`

### 15. 时序图（\`sequenceDiagram\`）

\`\`\`mermaid
sequenceDiagram
    autonumber
    actor User as 创作者
    participant UI as React 编辑器
    participant IPC as Electron Preload
    participant FS as 本地文件系统

    User->>UI: 按下 Ctrl+S 保存
    UI->>IPC: writeFile(path, markdown)
    IPC->>FS: 写入 UTF-8 文件
    FS-->>IPC: 写入成功
    IPC-->>UI: 返回保存时间戳
    UI-->>User: 状态栏显示“已保存”
\`\`\`

### 16. 类图（\`classDiagram\`）

\`\`\`mermaid
classDiagram
    class OpenDocument {
        +string id
        +string title
        +string content
        +boolean isDirty
    }
    class DiagramTemplate {
        +DiagramEngine engine
        +string diagramType
        +string code
    }
    class DrawElement {
        +string id
        +DrawElementType type
        +number x
        +number y
    }
    OpenDocument "1" --> "*" DiagramTemplate : embeds
    OpenDocument "1" --> "*" DrawElement : draws
\`\`\`

### 17. 状态机图（\`stateDiagram-v2\`）

\`\`\`mermaid
stateDiagram-v2
    [*] --> Clean: 打开或新建
    Clean --> Dirty: 用户输入编辑
    Dirty --> Saving: 触发自动保存 / Ctrl+S
    Saving --> Clean: 写入成功
    Saving --> Dirty: 写入失败重试
\`\`\`

### 18. 实体关系图（\`erDiagram\`）

\`\`\`mermaid
erDiagram
    WORKSPACE ||--o{ DOCUMENT : contains
    DOCUMENT ||--o{ ASSET_IMAGE : references
    DOCUMENT ||--o{ DIAGRAM_BLOCK : embeds
    WORKSPACE {
        string rootPath
        string name
    }
    DOCUMENT {
        string id
        string title
        boolean isDirty
    }
\`\`\`

### 19. 甘特图（\`gantt\`）

\`\`\`mermaid
gantt
    title Rxmd 迭代排期
    dateFormat  YYYY-MM-DD
    section 核心架构
    项目脚手架与契约定义 :done, a1, 2026-12-01, 2d
    主题与设计系统       :done, a2, 2026-12-02, 2d
    section 编辑与画图
    TipTap 扩展与转换器  :active, b1, 2026-12-04, 3d
    Mermaid 与白板组件   :b2, after b1, 3d
    section 桌面与测试
    Electron IPC 与导出  :c1, after b2, 2d
\`\`\`

### 20. 饼图与用户旅程（\`pie\` / \`journey\`）

\`\`\`mermaid
pie showData
    title 技术文档常见元素占比
    "正文与列表" : 48
    "代码块" : 22
    "可视化图表" : 18
    "数学公式与表格" : 12
\`\`\`

\`\`\`mermaid
journey
    title 技术方案撰写体验旅程
    section 构思与大纲
      新建 Markdown 文档: 5: 创作者
      插入目录与标题结构: 5: 创作者
    section 绘图与公式
      从模板库插入架构图: 5: 创作者
      拖拽绘制白板草图: 5: 创作者
    section 审阅与交付
      一键导出独立 HTML/PDF: 5: 创作者
\`\`\`

### 21. Git 分支图、C4 与 ELK 流程图（\`gitGraph\` / \`C4Context\` / \`flowchart-elk\`）

\`\`\`mermaid
gitGraph
    commit id: "init-scaffold"
    branch feat/diagrams
    checkout feat/diagrams
    commit id: "mermaid-v12"
    commit id: "draw-whiteboard"
    checkout main
    merge feat/diagrams tag: "v1.0.0"
\`\`\`

\`\`\`mermaid
C4Context
    title Rxmd 系统上下文图
    Person(author, "技术写作者", "使用 Markdown 编写笔记与技术方案")
    System(rxmd, "Rxmd", "基于 React + TipTap + Electron 的桌面编辑器")
    System_Ext(fs, "本地文件夹", "存储 .md 文档与本地图片资源")
    Rel(author, rxmd, "编辑、预览与导出")
    Rel(rxmd, fs, "读取与持久化文件")
\`\`\`

\`\`\`mermaid
flowchart-elk LR
    subgraph Input["输入层"]
        MD[Markdown 文本]
        Paste[图片粘贴 / 拖拽]
    end
    subgraph Core["渲染与编辑层"]
        TT[TipTap ProseMirror]
        MM[Mermaid v12 + ELK]
        KT[KaTeX 数学引擎]
    end
    subgraph Output["输出层"]
        HTML[独立 HTML]
        PDF[打印级 PDF]
    end
    MD --> TT
    Paste --> TT
    TT --> MM
    TT --> KT
    MM --> HTML
    KT --> HTML
    HTML --> PDF
\`\`\`

### 22. 需求追踪图（\`requirementDiagram\`）

\`\`\`mermaid
requirementDiagram
    requirement offline_edit {
        id: 1
        text: "Support offline local I/O and browser mode"
        risk: low
        verifymethod: test
    }
    element electron_ipc {
        type: "bridge"
    }
    electron_ipc - satisfies -> offline_edit
\`\`\`

---

## 五、交互式手绘矢量白板（\`draw\`）

无需离开 Markdown，直接在下面画板中切换矩形、菱形、椭圆、箭头、自由画笔与文字工具，所有修改会实时同步为可版本管理的 JSON 数据：

\`\`\`draw
${JSON.stringify(DIAGRAM_SHOWCASE_DRAW_SCENE, null, 2)}
\`\`\`
`,
  },
  {
    id: 'sample-academic',
    filename: '科研笔记与公式示例.md',
    title: {
      'zh-CN': '科研笔记与公式示例',
      'en-US': 'Research Notes & Math Demo',
    },
    description: {
      'zh-CN': '演示面向论文阅读与实验记录的 KaTeX 公式、实验对比表、Python 代码与定量图表。',
      'en-US': 'Academic research notebook demonstrating KaTeX formulas, benchmark tables, Python code, and charts.',
    },
    category: 'academic',
    content: `---
title: 注意力机制与扩散模型实验笔记
author: Research Lab
date: 2026-12-11
tags: [Transformer, Attention, KaTeX, 实验记录]
---

# 注意力机制与扩散模型实验笔记

[TOC]

## 1. 缩放点积注意力（Scaled Dot-Product Attention）

在标准 Transformer 架构[^vaswani]中，给定查询矩阵 $Q \\in \\mathbb{R}^{n \\times d_k}$、键矩阵 $K \\in \\mathbb{R}^{m \\times d_k}$ 与值矩阵 $V \\in \\mathbb{R}^{m \\times d_v}$，注意力输出定义为：

$$
\\operatorname{Attention}(Q, K, V) = \\operatorname{softmax}\\left(\\frac{Q K^{\\top}}{\\sqrt{d_k}} + M\\right) V
$$

其中掩码矩阵 $M$ 在自回归解码时将未来位置设为 $-\\infty$。多头注意力通过投影矩阵 $W_i^Q, W_i^K, W_i^V$ 将特征映射到 $h$ 个子空间并行计算：

$$
\\operatorname{MultiHead}(Q, K, V) = \\operatorname{Concat}(\\text{head}_1, \\dots, \\text{head}_h) W^O, \\quad \\text{head}_i = \\operatorname{Attention}(Q W_i^Q, K W_i^K, V W_i^V)
$$

> **方差分析注记**：若假设 $q, k$ 各分量独立同分布且均值为 $0$、方差为 $1$，则点积 $q \\cdot k = \\sum_{j=1}^{d_k} q_j k_j$ 的方差为 $d_k$。除以 $\\sqrt{d_k}$ 可将内积方差稳定回 $1$，避免 $\\operatorname{softmax}$ 进入梯度饱和区。

---

## 2. 连续时间扩散过程

前向加噪随机微分方程（VP-SDE）写作：

$$
\\mathrm{d}\\mathbf{x} = -\\frac{1}{2}\\beta(t)\\mathbf{x}\\,\\mathrm{d}t + \\sqrt{\\beta(t)}\\,\\mathrm{d}\\mathbf{w}
$$

对应的逆向采样方程利用得分函数 $\\nabla_{\\mathbf{x}} \\log p_t(\\mathbf{x})$ 完成去噪生成：

$$
\\mathrm{d}\\mathbf{x} = \\left[ -\\frac{1}{2}\\beta(t)\\mathbf{x} - \\beta(t)\\nabla_{\\mathbf{x}} \\log p_t(\\mathbf{x}) \\right] \\mathrm{d}t + \\sqrt{\\beta(t)}\\,\\mathrm{d}\\bar{\\mathbf{w}}
$$

---

## 3. 实验配置与消融对比

| 实验组 | 序列长度 $L$ | 注意力实现 | 显存占用 (GB) | 吞吐量 (tok/s) | 验证集 PPL |
| :--- | :---: | :--- | :---: | :---: | :---: |
| Baseline | 4096 | Standard PyTorch | 38.4 | 12,400 | 14.82 |
| Exp-A | 4096 | FlashAttention-2 | 16.2 | 29,800 | 14.81 |
| Exp-B | 8192 | FlashAttention-2 + RoPE | 22.9 | 26,150 | **13.94** |
| Exp-C | 16384 | Ring Attention | 31.5 | 21,900 | **13.48** |

### 3.1 训练吞吐量对比图

\`\`\`mermaid
xychart-beta
    title "不同注意力实现的吞吐量对比 (k tok/s)"
    x-axis ["Baseline", "Exp-A (4k)", "Exp-B (8k)", "Exp-C (16k)"]
    y-axis "吞吐量 (k tokens/s)" 0 --> 35
    bar [12.4, 29.8, 26.15, 21.9]
    line [12.4, 29.8, 26.15, 21.9]
\`\`\`

### 3.2 核心代码片段（PyTorch）

\`\`\`python
import math
import torch
import torch.nn.functional as F

def scaled_dot_product_attention(
    q: torch.Tensor,
    k: torch.Tensor,
    v: torch.Tensor,
    is_causal: bool = True,
) -> torch.Tensor:
    d_k = q.size(-1)
    scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(d_k)
    if is_causal:
        seq_len = q.size(-2)
        mask = torch.triu(torch.ones(seq_len, seq_len, device=q.device), diagonal=1).bool()
        scores = scores.masked_fill(mask, float("-inf"))
    attn = F.softmax(scores, dim=-1)
    return torch.matmul(attn, v)
\`\`\`

---

## 4. 实验流程与多维评估

\`\`\`mermaid
flowchart LR
    D[(语料预处理)] --> T[Tokenizer 分词]
    T --> M[多头注意力训练]
    M --> E{PPL 是否收敛?}
    E -->|否| H[调整学习率与 Warmup] --> M
    E -->|是| O[导出 Checkpoint 与评测报告]
\`\`\`

\`\`\`mermaid
radar-beta
    title 候选模型综合指标对比
    axis acc["准确率"], speed["推理速度"], mem["显存效率"], ctx["长上下文"], stable["训练稳定性"]
    curve expB["Exp-B (Flash + RoPE)"]{acc: 90, speed: 88, mem: 85, ctx: 86, stable: 92}
    curve base["Baseline"]{acc: 81, speed: 52, mem: 45, ctx: 55, stable: 78}
    showLegend true
    ticks 5
    max 100
    min 0
    graticule circle
\`\`\`

[^vaswani]: Vaswani et al., *Attention Is All You Need*, NeurIPS 2017.
`,
  },
];

export const SAMPLE_FILE_TREE: FileNode[] = [
  {
    id: 'sample-folder-root',
    name: '示例文档 (Samples)',
    path: 'samples',
    isDirectory: true,
    isSample: true,
    children: SAMPLE_DOCUMENTS.map((doc) => ({
      id: doc.id,
      name: doc.filename,
      path: `samples/${doc.filename}`,
      isDirectory: false,
      extension: 'md',
      isSample: true,
    })),
  },
];

export function getSampleDocumentById(id: string): SampleDocument | undefined {
  return SAMPLE_DOCUMENTS.find((doc) => doc.id === id);
}

export function getSampleDocumentByPath(filePath: string): SampleDocument | undefined {
  return SAMPLE_DOCUMENTS.find(
    (doc) => `samples/${doc.filename}` === filePath || doc.filename === filePath
  );
}
