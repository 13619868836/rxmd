export type ThemeId =
  | 'github'
  | 'newsprint'
  | 'night'
  | 'pixyll'
  | 'whitey'
  | 'gothic';

export type ViewMode = 'wysiwyg' | 'source';

export type AlertType = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export interface EditorCursorSnapshot {
  offset: number;
  line: number;
  column: number;
  viewportOffsetPx?: number;
}

export interface RestoreCursorRequest {
  docKey: string;
  snapshot: EditorCursorSnapshot;
  seq: number;
}

export type LanguageCode = 'zh-CN' | 'en-US';

export interface RecentFileEntry {
  id: string;
  name: string;
  path: string;
  isSample?: boolean;
  openedAt: number;
}

export interface ThemeMeta {
  id: ThemeId;
  label: Record<LanguageCode, string>;
  isDark: boolean;
}

export interface ThemeSwatchPalette {
  bg: string;
  sidebar: string;
  text: string;
  accent: string;
}

export const THEME_SWATCH_PALETTES: Record<ThemeId, ThemeSwatchPalette> = {
  github: { bg: '#ffffff', sidebar: '#f6f8fa', text: '#1f2328', accent: '#0969da' },
  newsprint: { bg: '#f3f2ee', sidebar: '#eae7df', text: '#1f1e1b', accent: '#9c3d28' },
  night: { bg: '#1e222a', sidebar: '#181a1f', text: '#d8dee9', accent: '#61afef' },
  pixyll: { bg: '#ffffff', sidebar: '#f5f9fa', text: '#273036', accent: '#0b7b8a' },
  whitey: { bg: '#ffffff', sidebar: '#f9f9fa', text: '#18181b', accent: '#2f6f9f' },
  gothic: { bg: '#1f1e29', sidebar: '#191822', text: '#e6e3f0', accent: '#a78bfa' },
};

export const THEME_OPTIONS: ThemeMeta[] = [
  { id: 'github', label: { 'zh-CN': 'GitHub 清新', 'en-US': 'GitHub' }, isDark: false },
  { id: 'newsprint', label: { 'zh-CN': 'Newsprint 报纸', 'en-US': 'Newsprint' }, isDark: false },
  { id: 'night', label: { 'zh-CN': 'Night 夜间', 'en-US': 'Night' }, isDark: true },
  { id: 'pixyll', label: { 'zh-CN': 'Pixyll 极简', 'en-US': 'Pixyll' }, isDark: false },
  { id: 'whitey', label: { 'zh-CN': 'Whitey 纯白', 'en-US': 'Whitey' }, isDark: false },
  { id: 'gothic', label: { 'zh-CN': 'Gothic 哥特暗黑', 'en-US': 'Gothic' }, isDark: true },
];

export interface FileNode {
  id: string;
  name: string;
  path: string;
  isDirectory: boolean;
  children?: FileNode[];
  extension?: string;
  modifiedAt?: number;
  size?: number;
  isSample?: boolean;
}

export interface OpenDocument {
  id: string;
  title: string;
  path: string | null;
  content: string;
  savedContent: string;
  isDirty: boolean;
  isSample?: boolean;
  sampleKey?: string;
  lastSavedAt?: number | null;
  cursorLine?: number;
  cursorColumn?: number;
}

export interface OutlineItem {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  slug: string;
  pos?: number;
  line?: number;
  children?: OutlineItem[];
}

export interface DocumentStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  cjkChars: number;
  latinWords: number;
  lines: number;
  paragraphs: number;
  readingTimeMinutes: number;
}

export interface FindState {
  isOpen: boolean;
  showReplace: boolean;
  query: string;
  replaceText: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  useRegex: boolean;
  currentMatch: number;
  totalMatches: number;
}

export interface AppPreferences {
  language: LanguageCode;
  theme: ThemeId;
  fontSize: number;
  contentWidth: number;
  lineHeight: number;
  autoSave: boolean;
  autoSaveIntervalMs: number;
  focusMode: boolean;
  typewriterMode: boolean;
  spellcheck: boolean;
  defaultImageFolder: string;
  diagramAutoTheme: boolean;
  showLineNumbers: boolean;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  language: 'zh-CN',
  theme: 'github',
  fontSize: 16,
  contentWidth: 1200,
  lineHeight: 1.65,
  autoSave: false,
  autoSaveIntervalMs: 5000,
  focusMode: false,
  typewriterMode: false,
  spellcheck: false,
  defaultImageFolder: './assets',
  diagramAutoTheme: true,
  showLineNumbers: true,
};

export type MenuAction =
  | 'new-file'
  | 'open-file'
  | 'open-folder'
  | 'open-recent-file'
  | 'clear-recent-files'
  | 'save'
  | 'save-as'
  | 'export-html'
  | 'export-pdf'
  | 'export-markdown'
  | 'undo'
  | 'redo'
  | 'find'
  | 'replace'
  | 'copy-as-markdown'
  | 'paste-as-plain-text'
  | 'toggle-sidebar'
  | 'toggle-outline'
  | 'toggle-source'
  | 'toggle-focus-mode'
  | 'toggle-typewriter-mode'
  | 'preferences'
  | 'diagram-gallery'
  | 'insert-table'
  | 'insert-code-block'
  | 'insert-math-block'
  | 'insert-diagram'
  | 'insert-draw'
  | 'insert-toc'
  | 'insert-frontmatter'
  | 'insert-alert'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'check-updates'
  | 'about'
  | (string & {});

export interface ElectronFileResult {
  path: string;
  name: string;
  content: string;
}

export interface ElectronFolderResult {
  path: string;
  name: string;
  tree: FileNode[];
}

export interface ElectronOperationResult {
  ok: boolean;
  path?: string;
  canceled?: boolean;
  error?: string;
}

export interface SaveAssetImageParams {
  documentPath: string | null;
  folderName: string;
  fileName: string;
  dataBase64: string;
}

export interface SaveAssetImageResult {
  ok: boolean;
  relativePath: string;
  absolutePath: string;
  error?: string;
}

export interface ExportDocumentParams {
  title: string;
  html: string;
  defaultPath?: string;
}

export interface ExportMarkdownParams {
  title: string;
  markdown: string;
  defaultPath?: string;
}

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  electronVersion: string;
  nodeVersion: string;
  chromeVersion: string;
  isElectron: boolean;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'unsupported';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  downloadPercent?: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
  releaseUrl?: string;
  isPortable?: boolean;
  error?: string;
  checkedAt?: number;
}

export interface OpenLinkTargetParams {
  href: string;
  documentPath: string | null;
}

export interface OpenLinkTargetResult {
  ok: boolean;
  kind?: 'document' | 'external';
  file?: ElectronFileResult;
  path?: string;
  fragment?: string;
  reason?: 'not-found' | 'unsaved-document' | 'invalid' | 'error';
  targetPath?: string;
  error?: string;
}

export type MediaPreviewPayload =
  | {
      kind: 'svg';
      svgMarkup: string;
      title?: string;
      fileStem?: string;
      languageCode?: LanguageCode;
      isDarkTheme?: boolean;
      theme?: ThemeId;
    }
  | {
      kind: 'image';
      src: string;
      alt?: string;
      rawSrc?: string;
      title?: string;
      languageCode?: LanguageCode;
      isDarkTheme?: boolean;
      theme?: ThemeId;
    };

export interface ElectronAPI {
  openFile: () => Promise<ElectronFileResult | null>;
  openFolder: () => Promise<ElectronFolderResult | null>;
  openPathFromDisk: (filePath: string) => Promise<ElectronFileResult | null>;
  openFolderPath?: (dirPath: string) => Promise<ElectronFolderResult | null>;
  openLinkTarget?: (params: OpenLinkTargetParams) => Promise<OpenLinkTargetResult>;
  consumeLaunchPath: () => Promise<string | null>;
  onOpenPath: (callback: (targetPath: string) => void) => () => void;
  setWindowTitle: (title: string) => void;
  getPathForFile?: (file: File) => string;
  setDirtyState?: (
    hasDirty: boolean,
    dirtyTitles?: string[],
    language?: LanguageCode
  ) => void;
  onRequestWindowClose?: (callback: () => void) => () => void;
  confirmClose?: () => void;
  readDir: (dirPath: string) => Promise<FileNode[]>;
  readFile: (filePath: string) => Promise<string>;
  writeFile: (filePath: string, content: string) => Promise<ElectronOperationResult>;
  createFile: (
    dirPath: string,
    fileName: string,
    content?: string
  ) => Promise<ElectronOperationResult>;
  createFolder: (dirPath: string, folderName: string) => Promise<ElectronOperationResult>;
  renamePath: (oldPath: string, newPath: string) => Promise<ElectronOperationResult>;
  deletePath: (targetPath: string) => Promise<ElectronOperationResult>;
  saveAssetImage: (params: SaveAssetImageParams) => Promise<SaveAssetImageResult>;
  exportHtml: (params: ExportDocumentParams) => Promise<ElectronOperationResult>;
  exportPdf: (params: ExportDocumentParams) => Promise<ElectronOperationResult>;
  exportMarkdown: (params: ExportMarkdownParams) => Promise<ElectronOperationResult>;
  showItemInFolder: (targetPath: string) => Promise<void>;
  onMenuAction: (callback: (action: MenuAction, payload?: unknown) => void) => () => void;
  getAppInfo: () => Promise<AppInfo>;
  checkForUpdates?: () => Promise<UpdateState>;
  downloadUpdate?: () => Promise<UpdateState>;
  installUpdate?: () => Promise<{ ok: boolean; error?: string }>;
  getUpdateState?: () => Promise<UpdateState>;
  openExternalUrl?: (url: string) => Promise<boolean>;
  onUpdateState?: (callback: (state: UpdateState) => void) => () => void;
  openMediaPreview?: (
    payload: MediaPreviewPayload
  ) => Promise<{ ok: boolean; error?: string }>;
  onMediaPreviewData?: (
    callback: (payload: MediaPreviewPayload) => void
  ) => () => void;
  notifyMediaPreviewReady?: () => void;
}

export type DiagramEngine = 'mermaid' | 'draw' | 'flow' | 'sequence';

export type DiagramCategory =
  | 'classic'
  | 'modern'
  | 'architecture'
  | 'data'
  | 'planning'
  | 'software'
  | 'whiteboard';

export interface DiagramTemplate {
  id: string;
  engine: DiagramEngine;
  language: string;
  diagramType: string;
  category: DiagramCategory;
  title: Record<LanguageCode, string>;
  description: Record<LanguageCode, string>;
  code: string;
  badge?: string;
}

export type DrawElementType =
  | 'rect'
  | 'roundedRect'
  | 'diamond'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'freehand'
  | 'text';

export interface DrawPoint {
  x: number;
  y: number;
}

export interface DrawElement {
  id: string;
  type: DrawElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  points?: DrawPoint[];
  text?: string;
  fontSize?: number;
  stroke: string;
  fill: string;
  strokeWidth: number;
  roughStyle?: boolean;
  opacity?: number;
  rotation?: number;
}

export interface DrawScene {
  version: 1;
  width?: number;
  height?: number;
  background?: string;
  elements: DrawElement[];
}

export interface SampleDocument {
  id: string;
  filename: string;
  title: Record<LanguageCode, string>;
  description: Record<LanguageCode, string>;
  category: 'guide' | 'diagrams' | 'academic';
  content: string;
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
  durationMs?: number;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
