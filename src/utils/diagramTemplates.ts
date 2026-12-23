import type { DiagramTemplate, DrawScene } from '../types/typora';

export function getDefaultStarterDrawScene(): DrawScene {
  return {
    version: 1,
    width: 760,
    height: 360,
    elements: [
      {
        id: 'starter-input',
        type: 'roundedRect',
        x: 44,
        y: 132,
        width: 154,
        height: 76,
        text: 'Idea & Draft',
        fontSize: 15,
        stroke: '#2563eb',
        fill: '#eff6ff',
        strokeWidth: 2,
        roughStyle: true,
      },
      {
        id: 'starter-arrow-1',
        type: 'arrow',
        x: 198,
        y: 170,
        width: 78,
        height: 0,
        points: [
          { x: 0, y: 0 },
          { x: 78, y: 0 },
        ],
        stroke: '#334155',
        fill: 'transparent',
        strokeWidth: 2,
        roughStyle: true,
      },
      {
        id: 'starter-decision',
        type: 'diamond',
        x: 280,
        y: 112,
        width: 162,
        height: 116,
        text: 'Visual Sketch',
        fontSize: 14,
        stroke: '#7c3aed',
        fill: '#faf5ff',
        strokeWidth: 2,
        roughStyle: true,
      },
      {
        id: 'starter-arrow-2',
        type: 'arrow',
        x: 442,
        y: 170,
        width: 78,
        height: 0,
        points: [
          { x: 0, y: 0 },
          { x: 78, y: 0 },
        ],
        stroke: '#334155',
        fill: 'transparent',
        strokeWidth: 2,
        roughStyle: true,
      },
      {
        id: 'starter-output',
        type: 'ellipse',
        x: 524,
        y: 126,
        width: 184,
        height: 88,
        text: 'SVG / PNG / MD',
        fontSize: 15,
        stroke: '#059669',
        fill: '#f0fdfa',
        strokeWidth: 2,
        roughStyle: true,
      },
      {
        id: 'starter-note',
        type: 'text',
        x: 214,
        y: 274,
        width: 330,
        height: 28,
        text: 'Select any tool above or double-click text to edit',
        fontSize: 13,
        stroke: '#64748b',
        fill: 'transparent',
        strokeWidth: 1,
        roughStyle: false,
      },
    ],
  };
}

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  // =========================================================================
  // Latest / Modern Mermaid v11 & v12 Diagrams
  // =========================================================================
  {
    id: 'architecture-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'architecture-beta',
    category: 'architecture',
    badge: 'NEW',
    title: {
      'zh-CN': '云原生系统架构图 (architecture-beta)',
      'en-US': 'Cloud Architecture (architecture-beta)',
    },
    description: {
      'zh-CN': '使用分组与内置云图标构建现代微服务及基础设施拓扑图。',
      'en-US': 'Modern cloud & microservice topology with service groups and built-in icons.',
    },
    code: `architecture-beta
    group edge(cloud)[Edge Network]
    group core(server)[Core Services]

    service cdn(internet)[Global CDN] in edge
    service gw(server)[API Gateway] in edge
    service engine(server)[Doc Engine] in core
    service auth(server)[Auth Service] in core
    service db(database)[Primary DB]
    service cache(disk)[Redis Cache]

    cdn:R --> L:gw
    gw:R --> L:engine
    engine:B --> T:auth
    engine:R --> L:db
    auth:R --> L:cache`,
  },
  {
    id: 'packet-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'packet-beta',
    category: 'architecture',
    badge: 'NEW',
    title: {
      'zh-CN': '网络协议数据包结构 (packet-beta)',
      'en-US': 'Network Packet Layout (packet-beta)',
    },
    description: {
      'zh-CN': '按比特位范围可视化 TCP/UDP/自定义二进制协议报文头部。',
      'en-US': 'Bit-level protocol packet header visualization with bit ranges and labels.',
    },
    code: `packet-beta
title TCP Header Structure
0-15: "Source Port"
16-31: "Destination Port"
32-63: "Sequence Number"
64-95: "Acknowledgment Number"
96-99: "Data Offset"
100-105: "Reserved"
106-111: "Flags"
112-127: "Window Size"`,
  },
  {
    id: 'kanban',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'kanban',
    category: 'planning',
    badge: 'NEW',
    title: {
      'zh-CN': '敏捷任务看板 (kanban)',
      'en-US': 'Kanban Board (kanban)',
    },
    description: {
      'zh-CN': '展示任务列、负责人、优先级与关联工单号的现代研发看板。',
      'en-US': 'Agile workflow columns supporting ticket metadata, assignees, and priorities.',
    },
    code: `kanban
    todo[Backlog]
        t1[Multi-tab Workspace]
        t2[PDF Export Polish]
    inprogress[In Progress]
        t3[Mermaid v12 Engine]@{ assigned: "Alice", ticket: "TY-108", priority: "High" }
        t4[Vector Whiteboard]@{ assigned: "Bob", ticket: "TY-112", priority: "Normal" }
    review[In Review]
        t5[KaTeX Math Preview]@{ assigned: "Carol", ticket: "TY-099", priority: "High" }
    done[Done]
        t6[Typora 6 Themes]`,
  },
  {
    id: 'block-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'block-beta',
    category: 'architecture',
    badge: 'NEW',
    title: {
      'zh-CN': '网格模块布局图 (block-beta)',
      'en-US': 'Grid Block Diagram (block-beta)',
    },
    description: {
      'zh-CN': '基于精确列宽与跨列对齐的系统分层架构与组件框图。',
      'en-US': 'Grid-aligned layered system block diagram with explicit column spans.',
    },
    code: `block-beta
    columns 3
    ui["Desktop Shell & UI"]:3
    space:3
    editor["TipTap WYSIWYG"] source["Markdown Source"] outline["Live Outline"]
    space:3
    mermaid["Mermaid v12"] katex["KaTeX Math"] draw["SVG Whiteboard"]

    ui --> editor
    ui --> source
    editor --> mermaid
    editor --> draw`,
  },
  {
    id: 'radar-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'radar-beta',
    category: 'data',
    badge: 'NEW',
    title: {
      'zh-CN': '多维能力雷达图 (radar-beta)',
      'en-US': 'Radar Chart (radar-beta)',
    },
    description: {
      'zh-CN': '对比多组对象在多个定量评估维度上的表现分布。',
      'en-US': 'Compare multiple curves across multi-dimensional quantitative axes.',
    },
    code: `radar-beta
    title Editor Capability Benchmark
    axis speed["Speed"], ext["Diagrams"], ux["Focus UX"], exp["Export"], offline["Offline"]
    curve v2["Rxmd"]{speed: 94, ext: 98, ux: 95, exp: 92, offline: 96}
    curve v1["Web Editor"]{speed: 74, ext: 60, ux: 72, exp: 65, offline: 40}
    showLegend true
    ticks 5
    max 100
    min 0
    graticule polygon`,
  },
  {
    id: 'treemap-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'treemap-beta',
    category: 'data',
    badge: 'NEW',
    title: {
      'zh-CN': '层级矩形树图 (treemap-beta)',
      'en-US': 'Treemap Chart (treemap-beta)',
    },
    description: {
      'zh-CN': '按面积比例直观展现树状层级数值占比与资源分配。',
      'en-US': 'Proportional nested rectangles visualizing hierarchical resource breakdown.',
    },
    code: `treemap-beta
"R&D Effort Allocation"
    "Editor Core"
        "TipTap Extensions": 180
        "Markdown Codec": 120
    "Visualization"
        "Mermaid v12": 140
        "Vector Canvas": 160
        "KaTeX Math": 60
    "Desktop"
        "Electron IPC": 95
        "Vitest Suite": 85`,
  },
  {
    id: 'xychart-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'xychart-beta',
    category: 'data',
    badge: 'NEW',
    title: {
      'zh-CN': '柱状折线组合图 (xychart-beta)',
      'en-US': 'Bar & Line XY Chart (xychart-beta)',
    },
    description: {
      'zh-CN': '在同一坐标系内组合柱状图与折线趋势图展示时序指标。',
      'en-US': 'Combined bar and line series on shared categorical or numeric axes.',
    },
    code: `xychart-beta
    title "Monthly Active Docs & Writing Velocity"
    x-axis ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
    y-axis "Score / Volume" 0 --> 120
    bar [42, 56, 68, 79, 95, 112]
    line [38, 49, 63, 74, 88, 106]`,
  },
  {
    id: 'sankey-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'sankey-beta',
    category: 'data',
    badge: 'NEW',
    title: {
      'zh-CN': '桑基流量分布图 (sankey-beta)',
      'en-US': 'Sankey Flow Diagram (sankey-beta)',
    },
    description: {
      'zh-CN': '清晰呈现资源、用户或能源在各阶段节点之间的流向与权重。',
      'en-US': 'Weighted flow diagram showing quantities moving between stages.',
    },
    code: `sankey-beta
Local Draft,WYSIWYG Editor,60
External Import,WYSIWYG Editor,25
WYSIWYG Editor,HTML Export,35
WYSIWYG Editor,PDF Print,30
WYSIWYG Editor,Git Sync,20`,
  },
  {
    id: 'mindmap',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'mindmap',
    category: 'modern',
    badge: 'NEW',
    title: {
      'zh-CN': '思维导图 (mindmap)',
      'en-US': 'Mindmap (mindmap)',
    },
    description: {
      'zh-CN': '基于简洁缩进层级快速发散知识脉络与头脑风暴结构。',
      'en-US': 'Indentation-driven hierarchical mindmap for brainstorming and outlines.',
    },
    code: `mindmap
  root((Rxmd))
    Writing Flow
      Live WYSIWYG
      Source Mode
      Focus & Typewriter
    Visual Engine
      Mermaid v12
      KaTeX Math
      Vector Whiteboard
    Delivery
      Standalone HTML
      Clean Print PDF`,
  },
  {
    id: 'timeline',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'timeline',
    category: 'planning',
    badge: 'NEW',
    title: {
      'zh-CN': '里程碑时间轴 (timeline)',
      'en-US': 'Timeline Roadmap (timeline)',
    },
    description: {
      'zh-CN': '按时间节点纵向或横向梳理产品演进与重大事件里程碑。',
      'en-US': 'Chronological milestone timeline for roadmaps and release histories.',
    },
    code: `timeline
    title Product Release Roadmap
    2026 Q1 : Core Editor Launch : 6 Classic Themes
    2026 Q2 : Mermaid v12 Engine : KaTeX Live Math
    2026 Q3 : Interactive Whiteboard : Local Asset Management
    2026 Q4 : Cross-Platform Desktop : HTML & PDF Export`,
  },
  {
    id: 'quadrantChart',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'quadrantChart',
    category: 'data',
    badge: 'NEW',
    title: {
      'zh-CN': '四象限决策矩阵 (quadrantChart)',
      'en-US': 'Quadrant Matrix (quadrantChart)',
    },
    description: {
      'zh-CN': '依据投入产出比或影响紧迫度进行二维象限优先级评估。',
      'en-US': 'Two-dimensional scatter quadrant chart for strategic prioritization.',
    },
    code: `quadrantChart
    title Feature Priority Matrix
    x-axis Low Effort --> High Effort
    y-axis Low Impact --> High Impact
    quadrant-1 Strategic Bets
    quadrant-2 Quick Wins
    quadrant-3 Deprioritize
    quadrant-4 Fill-ins
    Themes: [0.22, 0.85]
    Mermaid v12: [0.38, 0.92]
    Whiteboard: [0.74, 0.88]
    Cloud Sync: [0.88, 0.52]
    Custom Fonts: [0.25, 0.42]`,
  },
  {
    id: 'venn-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'venn-beta',
    category: 'data',
    badge: 'NEW',
    title: {
      'zh-CN': '韦恩集合交集图 (venn-beta)',
      'en-US': 'Venn Diagram (venn-beta)',
    },
    description: {
      'zh-CN': '直观展示多个集合之间的独立区域与交集重叠关系。',
      'en-US': 'Set relationships and weighted intersections between groups.',
    },
    code: `venn-beta
    title Capability Overlap
    set A["Markdown Writing"] : 12
    set B["Visual Diagrams"] : 12
    set C["Local Desktop"] : 10
    union A, B["Tech Specs"] : 4
    union B, C["Offline Demos"] : 3
    union A, C["Knowledge Base"] : 4
    union A, B, C["Rxmd"] : 2`,
  },
  {
    id: 'ishikawa-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'ishikawa-beta',
    category: 'modern',
    badge: 'NEW',
    title: {
      'zh-CN': '鱼骨因果分析图 (ishikawa-beta)',
      'en-US': 'Ishikawa Fishbone (ishikawa-beta)',
    },
    description: {
      'zh-CN': '适用于事故复盘与根因分析的结构化鱼骨图。',
      'en-US': 'Structured cause-and-effect fishbone diagram for root cause analysis.',
    },
    code: `ishikawa-beta
    Release Delay Postmortem
        Requirements
            Ambiguous Scope
            Late Spec Changes
        Engineering
            Tight Module Coupling
            Missing Edge Tests
        Verification
            Flaky CI Runner
            Slow Manual QA
        Operations
            Manual Packaging Steps`,
  },
  {
    id: 'flowchart-elk',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'flowchart-elk',
    category: 'architecture',
    badge: 'NEW',
    title: {
      'zh-CN': 'ELK 自动布局流程图 (flowchart-elk)',
      'en-US': 'ELK Layered Flowchart (flowchart-elk)',
    },
    description: {
      'zh-CN': '由 @mermaid-js/layout-elk 驱动的复杂分层自动布线流程图。',
      'en-US': 'Complex hierarchical routing powered by the Eclipse Layout Kernel (ELK).',
    },
    code: `flowchart-elk LR
    subgraph Input["Input Stage"]
        MD[Markdown Text]
        Img[Clipboard Image]
    end
    subgraph Core["Processing Engine"]
        TT[TipTap Editor]
        MM[Mermaid + ELK]
        KT[KaTeX Math]
    end
    subgraph Output["Delivery"]
        HTML[Standalone HTML]
        PDF[Print PDF]
    end
    MD --> TT
    Img --> TT
    TT --> MM
    TT --> KT
    MM --> HTML
    KT --> HTML
    HTML --> PDF`,
  },
  {
    id: 'agentflow-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'agentflow-beta',
    category: 'modern',
    badge: 'NEW',
    title: {
      'zh-CN': 'AI 智能体工作流 (agentflow-beta)',
      'en-US': 'AI Agent Workflow (agentflow-beta)',
    },
    description: {
      'zh-CN': '专用于编排智能体任务、工具调用、分支决策与子流程。',
      'en-US': 'Dedicated AI agent orchestration graph with input, tool, decision, and task nodes.',
    },
    code: `agentflow-beta
    LR
    prompt["User Request"]@{ shape: input }
    router{"Needs Retrieval?"}@{ shape: decision }
    search["Vector Search Tool"]@{ shape: tool }
    planner["Synthesis Agent"]@{ shape: task }
    guide["Style Guide"]@{ shape: refdoc }
    reply["Final Response"]@{ shape: action }

    prompt --> router
    router -->|Yes| search
    search --> planner
    router -->|No| planner
    guide -.- planner
    planner --> reply`,
  },
  {
    id: 'swimlane-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'swimlane-beta',
    category: 'modern',
    badge: 'NEW',
    title: {
      'zh-CN': '跨职能泳道图 (swimlane-beta)',
      'en-US': 'Cross-Functional Swimlane (swimlane-beta)',
    },
    description: {
      'zh-CN': '按角色、部门或系统边界划分泳道并展示跨泳道协作流转。',
      'en-US': 'Role or system swimlane diagram with cross-lane transitions.',
    },
    code: `swimlane-beta
    LR
    subgraph Client["Client App"]
        A["Compose Action"] --> B["Receive Update"]
    end
    subgraph Gateway["API Gateway"]
        C["Verify JWT"] --> D["Route Command"]
    end
    subgraph Storage["Storage Layer"]
        E["Persist Record"]
    end
    A --> C
    D --> E
    E --> B`,
  },
  {
    id: 'treeView-beta',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'treeView-beta',
    category: 'modern',
    badge: 'NEW',
    title: {
      'zh-CN': '目录结构树图 (treeView-beta)',
      'en-US': 'Directory Tree View (treeView-beta)',
    },
    description: {
      'zh-CN': '支持缩进或树形框线渲染项目文件目录与模块层级结构。',
      'en-US': 'Render project directory hierarchies with folder and file icons.',
    },
    code: `treeView-beta
  "rxmd/"
    "src/"
      "components/"
        "diagrams/"
        "editor/"
      "utils/"
        "diagramTemplates.ts"
      "App.tsx"
    "electron/"
      "main.cjs"
    "package.json"`,
  },

  // =========================================================================
  // Classic Core Mermaid Diagrams
  // =========================================================================
  {
    id: 'flowchart',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'flowchart',
    category: 'classic',
    title: {
      'zh-CN': '经典流程图 (flowchart)',
      'en-US': 'Flowchart (flowchart)',
    },
    description: {
      'zh-CN': '标准自上而下或从左至右的业务流程与判断分支图。',
      'en-US': 'Standard directional flowchart with decision diamonds and edge labels.',
    },
    code: `flowchart TD
    Start([Open Document]) --> Parse[Parse Markdown AST]
    Parse --> Check{Has Diagram?}
    Check -->|Mermaid| RenderM[Render Vector SVG]
    Check -->|Draw JSON| RenderD[Mount Whiteboard]
    Check -->|Text| RenderT[Render Rich Text]
    RenderM --> Done([Ready])
    RenderD --> Done
    RenderT --> Done`,
  },
  {
    id: 'sequenceDiagram',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'sequenceDiagram',
    category: 'software',
    title: {
      'zh-CN': '时序交互图 (sequenceDiagram)',
      'en-US': 'Sequence Diagram (sequenceDiagram)',
    },
    description: {
      'zh-CN': '刻画参与者之间的请求响应时序、激活框与异步回调。',
      'en-US': 'Actor and participant message chronology with lifelines and return arrows.',
    },
    code: `sequenceDiagram
    autonumber
    actor Author
    participant Editor as React Editor
    participant IPC as Electron Preload
    participant Disk as Local Disk

    Author->>Editor: Press Ctrl+S
    Editor->>IPC: writeFile(path, markdown)
    IPC->>Disk: Save UTF-8 File
    Disk-->>IPC: OK
    IPC-->>Editor: Saved Timestamp
    Editor-->>Author: Show Saved Badge`,
  },
  {
    id: 'classDiagram',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'classDiagram',
    category: 'software',
    title: {
      'zh-CN': 'UML 类图 (classDiagram)',
      'en-US': 'Class Diagram (classDiagram)',
    },
    description: {
      'zh-CN': '定义领域模型属性、方法、继承、组合与关联多重性。',
      'en-US': 'Object-oriented domain classes, methods, inheritance, and cardinalities.',
    },
    code: `classDiagram
    class Document {
        +string id
        +string title
        +string content
        +save() void
    }
    class DiagramBlock {
        +string language
        +string code
        +render() SVG
    }
    class DrawScene {
        +number version
        +DrawElement[] elements
    }
    Document "1" --> "*" DiagramBlock : embeds
    DiagramBlock <|-- DrawScene : specializes`,
  },
  {
    id: 'stateDiagram-v2',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'stateDiagram-v2',
    category: 'software',
    title: {
      'zh-CN': '状态机图 (stateDiagram-v2)',
      'en-US': 'State Machine (stateDiagram-v2)',
    },
    description: {
      'zh-CN': '描述对象生命周期内的状态变迁与触发事件。',
      'en-US': 'Finite state transitions, triggers, and lifecycle states.',
    },
    code: `stateDiagram-v2
    [*] --> Clean: Open Document
    Clean --> Dirty: User Edits Text
    Dirty --> Saving: Auto-Save / Ctrl+S
    Saving --> Clean: Write Succeeded
    Saving --> Dirty: Retry on Error
    Clean --> [*]`,
  },
  {
    id: 'erDiagram',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'erDiagram',
    category: 'software',
    title: {
      'zh-CN': '实体关系图 (erDiagram)',
      'en-US': 'Entity Relationship (erDiagram)',
    },
    description: {
      'zh-CN': '数据库表结构、主键外键与实体关联基数建模。',
      'en-US': 'Database entity schemas, attributes, and cardinality relationships.',
    },
    code: `erDiagram
    WORKSPACE ||--o{ DOCUMENT : contains
    DOCUMENT ||--o{ ASSET : references
    DOCUMENT ||--o{ DIAGRAM : embeds
    WORKSPACE {
        string rootPath
        string name
    }
    DOCUMENT {
        string id PK
        string title
        boolean isDirty
    }`,
  },
  {
    id: 'gantt',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'gantt',
    category: 'planning',
    title: {
      'zh-CN': '项目排期甘特图 (gantt)',
      'en-US': 'Gantt Chart (gantt)',
    },
    description: {
      'zh-CN': '规划阶段任务时间跨度、完成状态与先后依赖关系。',
      'en-US': 'Project schedules, task durations, statuses, and dependencies.',
    },
    code: `gantt
    title Release Sprint Schedule
    dateFormat YYYY-MM-DD
    section Foundation
    Scaffold & Contracts :done, a1, 2026-12-01, 2d
    Theme Design System  :done, a2, 2026-12-02, 2d
    section Core Features
    WYSIWYG Editor       :active, b1, 2026-12-04, 3d
    Diagram & Draw Engine :b2, after b1, 3d
    section Release
    Desktop QA & Bundle  :c1, after b2, 2d`,
  },
  {
    id: 'pie',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'pie',
    category: 'data',
    title: {
      'zh-CN': '占比饼图 (pie)',
      'en-US': 'Pie Chart (pie)',
    },
    description: {
      'zh-CN': '直观展示各分类数据占总量的比例构成。',
      'en-US': 'Proportional slice chart with optional numeric labels.',
    },
    code: `pie showData
    title Document Content Composition
    "Prose & Lists" : 48
    "Code Blocks" : 22
    "Diagrams & Sketches" : 18
    "Tables & Math" : 12`,
  },
  {
    id: 'journey',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'journey',
    category: 'planning',
    title: {
      'zh-CN': '用户旅程图 (journey)',
      'en-US': 'User Journey (journey)',
    },
    description: {
      'zh-CN': '按任务阶段评估不同角色在流程中的体验满意度。',
      'en-US': 'Experience scores across sequential user touchpoints and personas.',
    },
    code: `journey
    title Authoring Workflow Experience
    section Draft
      Open Markdown File: 5: Author
      Build Outline with Headings: 5: Author
    section Visualize
      Insert Diagram Template: 5: Author
      Sketch on Whiteboard: 4: Author
    section Publish
      Export Standalone HTML: 5: Author`,
  },
  {
    id: 'gitGraph',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'gitGraph',
    category: 'software',
    title: {
      'zh-CN': 'Git 分支提交图 (gitGraph)',
      'en-US': 'Git Branch Graph (gitGraph)',
    },
    description: {
      'zh-CN': '直观呈现分支创建、提交记录、合并与版本标签。',
      'en-US': 'Visualize branches, commits, merges, and release tags.',
    },
    code: `gitGraph
    commit id: "init-scaffold"
    branch feat/diagrams
    checkout feat/diagrams
    commit id: "mermaid-v12"
    commit id: "draw-canvas"
    checkout main
    merge feat/diagrams tag: "v1.0.0"`,
  },
  {
    id: 'requirementDiagram',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'requirementDiagram',
    category: 'software',
    title: {
      'zh-CN': '需求追踪图 (requirementDiagram)',
      'en-US': 'Requirement Traceability (requirementDiagram)',
    },
    description: {
      'zh-CN': '连接系统需求、风险等级、验证方式与实现模块。',
      'en-US': 'SysML-style requirements linked to implementing system elements.',
    },
    code: `requirementDiagram
    requirement offline_edit {
        id: 1
        text: "Support offline local I/O and browser mode"
        risk: low
        verifymethod: test
    }
    element electron_ipc {
        type: "bridge"
    }
    electron_ipc - satisfies -> offline_edit`,
  },
  {
    id: 'C4Context',
    engine: 'mermaid',
    language: 'mermaid',
    diagramType: 'C4Context',
    category: 'architecture',
    title: {
      'zh-CN': 'C4 系统上下文图 (C4Context)',
      'en-US': 'C4 System Context (C4Context)',
    },
    description: {
      'zh-CN': '使用标准 C4 模型描绘用户、核心系统与外部依赖边界。',
      'en-US': 'C4 architecture context diagram depicting people, systems, and boundaries.',
    },
    code: `C4Context
    title System Context for Rxmd
    Person(author, "Technical Writer", "Writes Markdown notes and specs")
    System(rxmd, "Rxmd", "React + TipTap + Electron desktop editor")
    System_Ext(fs, "Local Workspace", "Stores .md documents and image assets")
    Rel(author, rxmd, "Edits & previews")
    Rel(rxmd, fs, "Reads & persists files")`,
  },

  // =========================================================================
  // Classic Typora Compatibility Blocks (```flow & ```sequence)
  // =========================================================================
  {
    id: 'typora-flow',
    engine: 'flow',
    language: 'flow',
    diagramType: 'flow',
    category: 'classic',
    badge: 'COMPAT',
    title: {
      'zh-CN': 'Typora 兼容流程图 (flow)',
      'en-US': 'Classic Typora Flow (flow)',
    },
    description: {
      'zh-CN': '兼容传统 Typora flowchart.js 语法，自动无损转译渲染。',
      'en-US': 'Classic Typora flowchart.js syntax seamlessly translated to Mermaid.',
    },
    code: `st=>start: Start
op=>operation: Process Markdown
cond=>condition: Valid Syntax?
io=>inputoutput: Render Diagram
e=>end: Done

st->op->cond
cond(yes)->io->e
cond(no)->op`,
  },
  {
    id: 'typora-sequence',
    engine: 'sequence',
    language: 'sequence',
    diagramType: 'sequence',
    category: 'classic',
    badge: 'COMPAT',
    title: {
      'zh-CN': 'Typora 兼容时序图 (sequence)',
      'en-US': 'Classic Typora Sequence (sequence)',
    },
    description: {
      'zh-CN': '兼容传统 Typora js-sequence-diagrams 语法，自动转译渲染。',
      'en-US': 'Classic Typora js-sequence-diagrams syntax seamlessly translated to Mermaid.',
    },
    code: `Title: Document Save Flow
Client->Server: POST /save
Note right of Server: Validate payload
Server-->Client: 200 Saved OK`,
  },

  // =========================================================================
  // Interactive Vector Whiteboard (```draw)
  // =========================================================================
  {
    id: 'draw-whiteboard',
    engine: 'draw',
    language: 'draw',
    diagramType: 'draw',
    category: 'whiteboard',
    badge: 'CANVAS',
    title: {
      'zh-CN': '交互式手绘矢量白板 (draw)',
      'en-US': 'Interactive Vector Whiteboard (draw)',
    },
    description: {
      'zh-CN': '支持自由画笔、几何图元、手绘风格、撤销重做与 JSON 双向同步。',
      'en-US': 'Freehand pen, vector shapes, hand-drawn toggle, undo/redo, and JSON sync.',
    },
    code: JSON.stringify(getDefaultStarterDrawScene(), null, 2),
  },
];

export function getDiagramTemplateById(id: string): DiagramTemplate | undefined {
  return DIAGRAM_TEMPLATES.find((item) => item.id === id);
}
