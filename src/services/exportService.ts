import type { ElectronOperationResult, ThemeId } from '../types/typora';
import { slugifyHeading } from '../utils/documentStats';
import { isElectronEnvironment } from './fileService';

export interface BuildStandaloneHtmlOptions {
  title: string;
  bodyHtml: string;
  theme: ThemeId;
  includePrintStyles?: boolean;
  fontSize?: number;
  contentWidth?: number;
  lineHeight?: number;
  embeddedKatexFontsCss?: string;
}

export interface ExportDocumentHtmlOptions {
  title: string;
  bodyHtml: string;
  theme: ThemeId;
  filePath?: string | null;
  includePrintStyles?: boolean;
}

export interface ExportDocumentPdfOptions {
  title: string;
  bodyHtml: string;
  theme: ThemeId;
  filePath?: string | null;
}

const VALID_THEMES: ReadonlySet<ThemeId> = new Set([
  'github',
  'newsprint',
  'night',
  'pixyll',
  'whitey',
  'gothic',
]);

const THEME_TOKEN_MAP: Record<ThemeId, string> = {
  github: `
  color-scheme: light;
  --bg-app: #f6f8fa;
  --bg-sidebar: #f6f8fa;
  --bg-editor: #ffffff;
  --bg-surface: #ffffff;
  --bg-elevated: #ffffff;
  --bg-hover: rgba(31, 35, 40, 0.055);
  --bg-active: rgba(9, 105, 218, 0.1);
  --border-color: #d0d7de;
  --border-subtle: #eaeef2;
  --text-primary: #1f2328;
  --text-secondary: #59636e;
  --text-muted: #818b98;
  --accent-color: #0969da;
  --accent-soft: rgba(9, 105, 218, 0.12);
  --danger-color: #cf222e;
  --danger-soft: rgba(207, 34, 46, 0.1);
  --success-color: #1a7f37;
  --success-soft: rgba(26, 127, 55, 0.12);
  --warning-color: #9a6700;
  --warning-soft: rgba(154, 103, 0, 0.12);
  --shadow-sm: 0 1px 2px rgba(31, 35, 40, 0.06);
  --shadow-md: 0 6px 18px rgba(31, 35, 40, 0.1), 0 1px 3px rgba(31, 35, 40, 0.06);
  --doc-font-family: "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  --doc-heading-font: "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  --doc-mono-font: "JetBrains Mono", "Fira Code", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, Courier, monospace;
  --doc-text-color: #1f2328;
  --doc-heading-color: #1f2328;
  --doc-heading-weight: 650;
  --doc-heading-tracking: -0.015em;
  --doc-h1-border: 1px solid #eaeef2;
  --doc-h2-border: 1px solid #eaeef2;
  --doc-paragraph-spacing: 0.85em;
  --doc-code-bg: #f6f8fa;
  --doc-inline-code-bg: rgba(175, 184, 193, 0.22);
  --doc-inline-code-color: #1f2328;
  --doc-quote-border: #d0d7de;
  --doc-quote-bg: rgba(246, 248, 250, 0.65);
  --doc-quote-text: #59636e;
  --alert-note-color: #0969da;
  --alert-tip-color: #1a7f37;
  --alert-important-color: #8250df;
  --alert-warning-color: #9a6700;
  --alert-caution-color: #cf222e;
  --alert-note-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%230969da'%3E%3Cpath d='M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
  --alert-tip-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%231a7f37'%3E%3Cpath d='M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z'/%3E%3C/svg%3E");
  --alert-important-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%238250df'%3E%3Cpath d='M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-warning-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%239a6700'%3E%3Cpath d='M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-caution-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23cf222e'%3E%3Cpath d='M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
  --doc-table-border: #d0d7de;
  --doc-table-header-bg: #f6f8fa;
  --doc-table-stripe: #fafbfc;
  --doc-highlight-bg: #fff8c5;
  --doc-highlight-text: #1f2328;
  --doc-link-color: #0969da;
  --doc-hr-color: #d8dee4;
  --doc-selection-bg: rgba(9, 105, 218, 0.18);
  --hljs-color: #24292f;
  --hljs-comment: #6e7781;
  --hljs-keyword: #cf222e;
  --hljs-string: #0a3069;
  --hljs-number: #0550ae;
  --hljs-title: #8250df;
  --hljs-attr: #0550ae;
  --hljs-variable: #953800;
  --hljs-type: #953800;
  --hljs-tag: #116329;
  --hljs-meta: #0550ae;
  --hljs-built-in: #953800;
  --hljs-addition: #116329;
  --hljs-addition-bg: #dafbe1;
  --hljs-deletion: #82071e;
  --hljs-deletion-bg: #ffebe9;`,
  newsprint: `
  color-scheme: light;
  --bg-app: #ebe9e2;
  --bg-sidebar: #eae7df;
  --bg-editor: #f3f2ee;
  --bg-surface: #f7f6f2;
  --bg-elevated: #fbfaf7;
  --bg-hover: rgba(44, 41, 35, 0.06);
  --bg-active: rgba(156, 61, 40, 0.12);
  --border-color: #d5d1c6;
  --border-subtle: #e4e1d8;
  --text-primary: #1f1e1b;
  --text-secondary: #58544b;
  --text-muted: #888276;
  --accent-color: #9c3d28;
  --accent-soft: rgba(156, 61, 40, 0.12);
  --danger-color: #b42318;
  --danger-soft: rgba(180, 35, 24, 0.1);
  --success-color: #2d6a4f;
  --success-soft: rgba(45, 106, 79, 0.12);
  --warning-color: #9a5b13;
  --warning-soft: rgba(154, 91, 19, 0.12);
  --shadow-sm: 0 1px 2px rgba(31, 30, 27, 0.06);
  --shadow-md: 0 6px 18px rgba(31, 30, 27, 0.1), 0 1px 3px rgba(31, 30, 27, 0.06);
  --doc-font-family: "PT Serif", "Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, Cambria, "Times New Roman", serif;
  --doc-heading-font: "Playfair Display", "PT Serif", "Noto Serif SC", "Songti SC", Georgia, serif;
  --doc-mono-font: "Courier Prime", "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
  --doc-text-color: #1f1e1b;
  --doc-heading-color: #141311;
  --doc-heading-weight: 700;
  --doc-heading-tracking: -0.01em;
  --doc-h1-border: 2px solid #2b2925;
  --doc-h2-border: 1px solid #d5d1c6;
  --doc-paragraph-spacing: 0.95em;
  --doc-code-bg: #e8e5dc;
  --doc-inline-code-bg: rgba(120, 112, 96, 0.15);
  --doc-inline-code-color: #2f2c26;
  --doc-quote-border: #8b8374;
  --doc-quote-bg: rgba(232, 229, 220, 0.65);
  --doc-quote-text: #4f4b42;
  --doc-table-border: #cfc9bc;
  --doc-table-header-bg: #e7e4da;
  --doc-table-stripe: #eeece5;
  --doc-highlight-bg: #f6e29c;
  --doc-highlight-text: #1f1e1b;
  --doc-link-color: #8f3522;
  --doc-hr-color: #cfc9bc;
  --doc-selection-bg: rgba(156, 61, 40, 0.18);
  --hljs-color: #2b2925;
  --hljs-comment: #7d7668;
  --hljs-keyword: #9c3d28;
  --hljs-string: #2b614e;
  --hljs-number: #7a4b13;
  --hljs-title: #3b5882;
  --hljs-attr: #7a4b13;
  --hljs-variable: #8a3c1b;
  --hljs-type: #69497a;
  --hljs-tag: #2b614e;
  --hljs-meta: #3b5882;
  --hljs-built-in: #7a4b13;
  --hljs-addition: #2b614e;
  --hljs-addition-bg: rgba(43, 97, 78, 0.12);
  --hljs-deletion: #9c2b23;
  --hljs-deletion-bg: rgba(156, 43, 35, 0.12);`,
  night: `
  color-scheme: dark;
  --bg-app: #181a1f;
  --bg-sidebar: #181a1f;
  --bg-editor: #1e222a;
  --bg-surface: #232832;
  --bg-elevated: #2b313e;
  --bg-hover: rgba(216, 222, 233, 0.065);
  --bg-active: rgba(97, 175, 239, 0.16);
  --border-color: #323948;
  --border-subtle: #272c37;
  --text-primary: #d8dee9;
  --text-secondary: #a2adbf;
  --text-muted: #6c778b;
  --accent-color: #61afef;
  --accent-soft: rgba(97, 175, 239, 0.16);
  --danger-color: #e06c75;
  --danger-soft: rgba(224, 108, 117, 0.15);
  --success-color: #98c379;
  --success-soft: rgba(152, 195, 121, 0.15);
  --warning-color: #e5c07b;
  --warning-soft: rgba(229, 192, 123, 0.15);
  --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.28);
  --shadow-md: 0 8px 24px rgba(0, 0, 0, 0.42), 0 2px 6px rgba(0, 0, 0, 0.25);
  --doc-font-family: "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  --doc-heading-font: "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif;
  --doc-mono-font: "JetBrains Mono", "Fira Code", "SFMono-Regular", Consolas, monospace;
  --doc-text-color: #d8dee9;
  --doc-heading-color: #eef2f7;
  --doc-heading-weight: 650;
  --doc-heading-tracking: -0.015em;
  --doc-h1-border: 1px solid #2d3340;
  --doc-h2-border: 1px solid #2d3340;
  --doc-paragraph-spacing: 0.9em;
  --doc-code-bg: #171a21;
  --doc-inline-code-bg: rgba(130, 145, 170, 0.18);
  --doc-inline-code-color: #e5c07b;
  --doc-quote-border: #4d586e;
  --doc-quote-bg: rgba(255, 255, 255, 0.03);
  --doc-quote-text: #a2adbf;
  --alert-note-color: #4493f8;
  --alert-tip-color: #3fb950;
  --alert-important-color: #ab7df8;
  --alert-warning-color: #d29922;
  --alert-caution-color: #f85149;
  --alert-note-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%234493f8'%3E%3Cpath d='M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
  --alert-tip-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%233fb950'%3E%3Cpath d='M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z'/%3E%3C/svg%3E");
  --alert-important-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23ab7df8'%3E%3Cpath d='M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-warning-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23d29922'%3E%3Cpath d='M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-caution-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23f85149'%3E%3Cpath d='M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
  --doc-table-border: #343b4a;
  --doc-table-header-bg: #252a35;
  --doc-table-stripe: rgba(255, 255, 255, 0.025);
  --doc-highlight-bg: rgba(229, 192, 123, 0.28);
  --doc-highlight-text: #f3f6fc;
  --doc-link-color: #6eb7f5;
  --doc-hr-color: #323948;
  --doc-selection-bg: rgba(97, 175, 239, 0.26);
  --hljs-color: #abb2bf;
  --hljs-comment: #6c7689;
  --hljs-keyword: #c678dd;
  --hljs-string: #98c379;
  --hljs-number: #d19a66;
  --hljs-title: #61afef;
  --hljs-attr: #d19a66;
  --hljs-variable: #e06c75;
  --hljs-type: #e5c07b;
  --hljs-tag: #e06c75;
  --hljs-meta: #56b6c2;
  --hljs-built-in: #e5c07b;
  --hljs-addition: #98c379;
  --hljs-addition-bg: rgba(152, 195, 121, 0.14);
  --hljs-deletion: #e06c75;
  --hljs-deletion-bg: rgba(224, 108, 117, 0.14);`,
  pixyll: `
  color-scheme: light;
  --bg-app: #f7fafb;
  --bg-sidebar: #f5f9fa;
  --bg-editor: #ffffff;
  --bg-surface: #ffffff;
  --bg-elevated: #ffffff;
  --bg-hover: rgba(11, 123, 138, 0.06);
  --bg-active: rgba(11, 123, 138, 0.12);
  --border-color: #dbe5e8;
  --border-subtle: #eaf0f2;
  --text-primary: #273036;
  --text-secondary: #5a6870;
  --text-muted: #8a99a2;
  --accent-color: #0b7b8a;
  --accent-soft: rgba(11, 123, 138, 0.12);
  --danger-color: #d14343;
  --danger-soft: rgba(209, 67, 67, 0.1);
  --success-color: #13795b;
  --success-soft: rgba(19, 121, 91, 0.12);
  --warning-color: #a16207;
  --warning-soft: rgba(161, 98, 7, 0.12);
  --shadow-sm: 0 1px 2px rgba(39, 48, 54, 0.05);
  --shadow-md: 0 8px 22px rgba(39, 48, 54, 0.08), 0 1px 3px rgba(39, 48, 54, 0.05);
  --doc-font-family: "Merriweather", "Noto Serif SC", "PingFang SC", Georgia, serif;
  --doc-heading-font: "Lato", "PingFang SC", "Helvetica Neue", Arial, sans-serif;
  --doc-mono-font: "JetBrains Mono", "Fira Code", "SFMono-Regular", Consolas, monospace;
  --doc-text-color: #2f383e;
  --doc-heading-color: #1b2429;
  --doc-heading-weight: 700;
  --doc-heading-tracking: -0.02em;
  --doc-h1-border: 1px solid #e4edf0;
  --doc-h2-border: 1px solid #edf3f5;
  --doc-paragraph-spacing: 1.15em;
  --doc-code-bg: #f4f8f9;
  --doc-inline-code-bg: rgba(11, 123, 138, 0.09);
  --doc-inline-code-color: #095c68;
  --doc-quote-border: #0b7b8a;
  --doc-quote-bg: #f4fafb;
  --doc-quote-text: #4c5b63;
  --doc-table-border: #dce6e9;
  --doc-table-header-bg: #f2f7f9;
  --doc-table-stripe: #f9fcfd;
  --doc-highlight-bg: #cef3f0;
  --doc-highlight-text: #1b2429;
  --doc-link-color: #0277bd;
  --doc-hr-color: #dce6e9;
  --doc-selection-bg: rgba(11, 123, 138, 0.18);
  --hljs-color: #273036;
  --hljs-comment: #7b8a93;
  --hljs-keyword: #0b7b8a;
  --hljs-string: #157a55;
  --hljs-number: #b45309;
  --hljs-title: #0369a1;
  --hljs-attr: #0f766e;
  --hljs-variable: #be4b3b;
  --hljs-type: #7c3aed;
  --hljs-tag: #157a55;
  --hljs-meta: #0369a1;
  --hljs-built-in: #b45309;
  --hljs-addition: #157a55;
  --hljs-addition-bg: #e6f7f0;
  --hljs-deletion: #c53030;
  --hljs-deletion-bg: #fdecec;`,
  whitey: `
  color-scheme: light;
  --bg-app: #fafafa;
  --bg-sidebar: #f9f9fa;
  --bg-editor: #ffffff;
  --bg-surface: #ffffff;
  --bg-elevated: #ffffff;
  --bg-hover: rgba(24, 24, 27, 0.048);
  --bg-active: rgba(47, 111, 159, 0.1);
  --border-color: #e4e4e7;
  --border-subtle: #efefef;
  --text-primary: #18181b;
  --text-secondary: #52525b;
  --text-muted: #8a8a95;
  --accent-color: #2f6f9f;
  --accent-soft: rgba(47, 111, 159, 0.11);
  --danger-color: #c92a2a;
  --danger-soft: rgba(201, 42, 42, 0.1);
  --success-color: #2b8a3e;
  --success-soft: rgba(43, 138, 62, 0.11);
  --warning-color: #b45309;
  --warning-soft: rgba(180, 83, 9, 0.11);
  --shadow-sm: 0 1px 2px rgba(24, 24, 27, 0.045);
  --shadow-md: 0 6px 18px rgba(24, 24, 27, 0.08), 0 1px 3px rgba(24, 24, 27, 0.045);
  --doc-font-family: "Open Sans", "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
  --doc-heading-font: "Playfair Display", "Noto Serif SC", "Songti SC", Georgia, serif;
  --doc-mono-font: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
  --doc-text-color: #202024;
  --doc-heading-color: #111114;
  --doc-heading-weight: 700;
  --doc-heading-tracking: -0.015em;
  --doc-h1-border: 1px solid #e4e4e7;
  --doc-h2-border: 1px solid #efefef;
  --doc-paragraph-spacing: 0.9em;
  --doc-code-bg: #f7f7f8;
  --doc-inline-code-bg: #f2f2f5;
  --doc-inline-code-color: #27272a;
  --doc-quote-border: #d4d4d8;
  --doc-quote-bg: #fafafa;
  --doc-quote-text: #52525b;
  --doc-table-border: #e4e4e7;
  --doc-table-header-bg: #f7f7f8;
  --doc-table-stripe: #fcfcfd;
  --doc-highlight-bg: #fef08a;
  --doc-highlight-text: #18181b;
  --doc-link-color: #2f6f9f;
  --doc-hr-color: #e4e4e7;
  --doc-selection-bg: rgba(47, 111, 159, 0.18);
  --hljs-color: #27272a;
  --hljs-comment: #71717a;
  --hljs-keyword: #9d174d;
  --hljs-string: #166534;
  --hljs-number: #b45309;
  --hljs-title: #1d4ed8;
  --hljs-attr: #0f766e;
  --hljs-variable: #9a3412;
  --hljs-type: #6d28d9;
  --hljs-tag: #166534;
  --hljs-meta: #1d4ed8;
  --hljs-built-in: #b45309;
  --hljs-addition: #166534;
  --hljs-addition-bg: #dcfce7;
  --hljs-deletion: #991b1b;
  --hljs-deletion-bg: #fee2e2;`,
  gothic: `
  color-scheme: dark;
  --bg-app: #16151d;
  --bg-sidebar: #191822;
  --bg-editor: #1f1e29;
  --bg-surface: #272534;
  --bg-elevated: #302e40;
  --bg-hover: rgba(226, 222, 244, 0.065);
  --bg-active: rgba(167, 139, 250, 0.18);
  --border-color: #38354a;
  --border-subtle: #2b293a;
  --text-primary: #e6e3f0;
  --text-secondary: #aca7c4;
  --text-muted: #75708f;
  --accent-color: #a78bfa;
  --accent-soft: rgba(167, 139, 250, 0.18);
  --danger-color: #f47280;
  --danger-soft: rgba(244, 114, 128, 0.16);
  --success-color: #7ee787;
  --success-soft: rgba(126, 231, 135, 0.15);
  --warning-color: #f0c674;
  --warning-soft: rgba(240, 198, 116, 0.16);
  --shadow-sm: 0 1px 3px rgba(8, 7, 14, 0.34);
  --shadow-md: 0 8px 24px rgba(8, 7, 14, 0.48), 0 2px 6px rgba(8, 7, 14, 0.3);
  --doc-font-family: "Inter", "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --doc-heading-font: "Avenir Next", "Montserrat", "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif;
  --doc-mono-font: "JetBrains Mono", "Fira Code", "SFMono-Regular", Consolas, monospace;
  --doc-text-color: #e4e1ef;
  --doc-heading-color: #f5f3ff;
  --doc-heading-weight: 700;
  --doc-heading-tracking: -0.02em;
  --doc-h1-border: 1px solid #3c3852;
  --doc-h2-border: 1px solid #312e43;
  --doc-paragraph-spacing: 0.9em;
  --doc-code-bg: #171620;
  --doc-inline-code-bg: rgba(167, 139, 250, 0.15);
  --doc-inline-code-color: #d8c7ff;
  --doc-quote-border: #8b6fd6;
  --doc-quote-bg: rgba(167, 139, 250, 0.07);
  --doc-quote-text: #b7b1ce;
  --alert-note-color: #4493f8;
  --alert-tip-color: #3fb950;
  --alert-important-color: #ab7df8;
  --alert-warning-color: #d29922;
  --alert-caution-color: #f85149;
  --alert-note-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%234493f8'%3E%3Cpath d='M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
  --alert-tip-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%233fb950'%3E%3Cpath d='M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z'/%3E%3C/svg%3E");
  --alert-important-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23ab7df8'%3E%3Cpath d='M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-warning-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23d29922'%3E%3Cpath d='M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-caution-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23f85149'%3E%3Cpath d='M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
  --doc-table-border: #3a364d;
  --doc-table-header-bg: #292737;
  --doc-table-stripe: rgba(255, 255, 255, 0.025);
  --doc-highlight-bg: rgba(167, 139, 250, 0.28);
  --doc-highlight-text: #faf8ff;
  --doc-link-color: #b79eff;
  --doc-hr-color: #38354a;
  --doc-selection-bg: rgba(167, 139, 250, 0.28);
  --hljs-color: #d8d4e8;
  --hljs-comment: #767091;
  --hljs-keyword: #c4a7ff;
  --hljs-string: #9ee493;
  --hljs-number: #f5b971;
  --hljs-title: #82aaff;
  --hljs-attr: #f5b971;
  --hljs-variable: #ff859d;
  --hljs-type: #ffcb6b;
  --hljs-tag: #ff859d;
  --hljs-meta: #7ad7d7;
  --hljs-built-in: #ffcb6b;
  --hljs-addition: #9ee493;
  --hljs-addition-bg: rgba(158, 228, 147, 0.14);
  --hljs-deletion: #ff859d;
  --hljs-deletion-bg: rgba(255, 133, 157, 0.14);`,
};

const KATEX_CORE_CSS = `
/* KaTeX Core Layout & Math Typography */
.katex { font: normal 1.21em KaTeX_Main, "Cambria Math", "Times New Roman", serif; line-height: 1.2; position: relative; text-indent: 0; text-rendering: auto; color: var(--doc-text-color); }
.katex * { -ms-high-contrast-adjust: none !important; border-color: currentColor; }
.katex .katex-mathml { position: absolute; clip: rect(1px, 1px, 1px, 1px); -webkit-clip-path: inset(50%); clip-path: inset(50%); padding: 0; border: 0; height: 1px; width: 1px; overflow: hidden; }
.katex .katex-html > .katex-newline { display: block; }
.katex .katex-base { position: relative; display: inline-block; white-space: nowrap; width: min-content; }
.katex .katex-strut { display: inline-block; }
.katex .textbf { font-weight: bold; }
.katex .textit { font-style: italic; }
.katex .mathnormal { font-family: KaTeX_Math, "Times New Roman", serif; font-style: italic; }
.katex .mathit { font-style: italic; }
.katex .mathrm { font-style: normal; }
.katex .mathbf { font-weight: bold; }
.katex .boldsymbol { font-weight: bold; font-style: italic; }
.katex .mathtt, .katex .texttt { font-family: var(--doc-mono-font); }
.katex .mathsf, .katex .textsf { font-family: var(--doc-font-family); }
.katex .vlist-t { display: inline-table; table-layout: fixed; border-collapse: collapse; }
.katex .vlist-r { display: table-row; }
.katex .vlist { display: table-cell; vertical-align: bottom; position: relative; }
.katex .vlist > span { display: block; height: 0; position: relative; }
.katex .vlist > span > span { display: inline-block; }
.katex .vlist > span > .pstrut { overflow: hidden; width: 0; }
.katex .vlist-t2 { margin-right: -2px; }
.katex .vlist-s { display: table-cell; vertical-align: bottom; font-size: 1px; width: 2px; min-width: 2px; }
.katex .msupsub { text-align: left; }
.katex .mfrac > span > span { text-align: center; }
.katex .mfrac .frac-line, .katex .katex-overline .overline-line, .katex .katex-underline .underline-line, .katex .katex-hline { display: inline-block; width: 100%; border-bottom-style: solid; min-height: 1px; }
.katex .katex-hdashline { display: inline-block; width: 100%; border-bottom-style: dashed; min-height: 1px; }
.katex .mspace { display: inline-block; }
.katex .llap, .katex .rlap, .katex .clap { width: 0; position: relative; }
.katex .llap > .katex-inner, .katex .rlap > .katex-inner, .katex .clap > .katex-inner { position: absolute; }
.katex .llap > .katex-fix, .katex .rlap > .katex-fix, .katex .clap > .katex-fix { display: inline-block; }
.katex .llap > .katex-inner { right: 0; }
.katex .rlap > .katex-inner, .katex .clap > .katex-inner { left: 0; }
.katex .sqrt > .katex-root { margin-left: 0.2777777778em; margin-right: -0.5555555556em; }
.katex .mtable .vertical-separator { display: inline-block; min-width: 1px; }
.katex .mtable .arraycolsep { display: inline-block; }
.katex .mtable .col-align-c > .vlist-t { text-align: center; }
.katex .mtable .col-align-l > .vlist-t { text-align: left; }
.katex .mtable .col-align-r > .vlist-t { text-align: right; }
.katex svg { display: block; position: absolute; width: 100%; height: inherit; fill: currentColor; stroke: currentColor; fill-rule: nonzero; fill-opacity: 1; stroke-width: 1; stroke-linecap: butt; stroke-linejoin: miter; stroke-miterlimit: 4; stroke-dasharray: none; stroke-dashoffset: 0; stroke-opacity: 1; }
.katex-display { display: block; margin: 1em 0; text-align: center; overflow-x: auto; }
.katex-display > .katex { display: block; text-align: center; white-space: nowrap; }
.katex-display > .katex > .katex-html { display: block; position: relative; }
.katex-display > .katex > .katex-html > .katex-tag { position: absolute; right: 0; }
.katex-display.leqno > .katex > .katex-html > .katex-tag { left: 0; right: auto; }
.katex-display.fleqn > .katex { text-align: left; padding-left: 2em; }
`;

const EDITOR_EXPORT_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
.typora-export, [data-export="html"] {
  height: auto !important;
  min-height: 100%;
  overflow: auto !important;
  background-color: var(--bg-editor);
  color: var(--doc-text-color);
  font-family: var(--doc-font-family);
  -webkit-font-smoothing: antialiased;
}
.typora-export .typora-content, [data-export="html"] .typora-content {
  width: 100%;
  max-width: var(--editor-max-width, 1200px);
  margin: 0 auto;
  padding: 48px 36px 88px;
  color: var(--doc-text-color);
  font-family: var(--doc-font-family);
  font-size: var(--editor-font-size, 16px);
  line-height: var(--editor-line-height, 1.65);
  word-wrap: break-word;
  overflow-wrap: break-word;
}
.ProseMirror > *:first-child { margin-top: 0; }
.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6 {
  font-family: var(--doc-heading-font);
  font-weight: var(--doc-heading-weight, 650);
  letter-spacing: var(--doc-heading-tracking, -0.015em);
  color: var(--doc-heading-color);
  line-height: 1.3;
  margin-top: 1.45em;
  margin-bottom: 0.55em;
}
.ProseMirror h1 { font-size: 2.05em; padding-bottom: 0.28em; border-bottom: var(--doc-h1-border, 1px solid var(--border-subtle)); }
.ProseMirror h2 { font-size: 1.58em; padding-bottom: 0.24em; border-bottom: var(--doc-h2-border, 1px solid var(--border-subtle)); }
.ProseMirror h3 { font-size: 1.28em; }
.ProseMirror h4 { font-size: 1.08em; }
.ProseMirror h5 { font-size: 0.96em; color: var(--text-secondary); }
.ProseMirror h6 { font-size: 0.88em; color: var(--text-muted); }
.ProseMirror p { margin-top: 0; margin-bottom: var(--doc-paragraph-spacing, 0.85em); }
.ProseMirror blockquote {
  margin: 1em 0;
  padding: 0.5em 1em;
  border-left: 4px solid var(--doc-quote-border);
  background-color: var(--doc-quote-bg);
  color: var(--doc-quote-text);
  border-radius: 0 4px 4px 0;
}
.ProseMirror blockquote > :last-child { margin-bottom: 0; }
.ProseMirror blockquote[data-alert-type] {
  position: relative;
  margin: 1em 0;
  padding: 0.35em 1em;
  border-left: 4px solid var(--alert-color, var(--doc-quote-border));
  background-color: transparent;
  color: var(--doc-text-color);
  border-radius: 0;
}
.ProseMirror blockquote[data-alert-type]::before {
  display: block;
  font-size: 0.96em;
  font-weight: 600;
  line-height: 1.5;
  color: var(--alert-color);
  padding-left: 24px;
  margin-bottom: 0.4em;
  background-repeat: no-repeat;
  background-position: left center;
  background-size: 16px 16px;
  background-image: var(--alert-icon);
}
.ProseMirror blockquote[data-alert-type="note"] { --alert-color: var(--alert-note-color, #0969da); --alert-icon: var(--alert-note-icon); }
.ProseMirror blockquote[data-alert-type="note"]::before { content: "Note"; }
.ProseMirror blockquote[data-alert-type="tip"] { --alert-color: var(--alert-tip-color, #1a7f37); --alert-icon: var(--alert-tip-icon); }
.ProseMirror blockquote[data-alert-type="tip"]::before { content: "Tip"; }
.ProseMirror blockquote[data-alert-type="important"] { --alert-color: var(--alert-important-color, #8250df); --alert-icon: var(--alert-important-icon); }
.ProseMirror blockquote[data-alert-type="important"]::before { content: "Important"; }
.ProseMirror blockquote[data-alert-type="warning"] { --alert-color: var(--alert-warning-color, #9a6700); --alert-icon: var(--alert-warning-icon); }
.ProseMirror blockquote[data-alert-type="warning"]::before { content: "Warning"; }
.ProseMirror blockquote[data-alert-type="caution"] { --alert-color: var(--alert-caution-color, #cf222e); --alert-icon: var(--alert-caution-icon); }
.ProseMirror blockquote[data-alert-type="caution"]::before { content: "Caution"; }
.ProseMirror blockquote[data-alert-type]:has(> p:only-child:empty)::before { margin-bottom: 0; }
.ProseMirror blockquote[data-alert-type] > p:only-child:empty { display: none; }
.ProseMirror ul, .ProseMirror ol { margin: 0.6em 0 0.9em; padding-left: 1.75em; }
.ProseMirror li { margin: 0.25em 0; }
.ProseMirror li > p { margin-bottom: 0.35em; }
.ProseMirror ul[data-type="taskList"] { list-style: none; padding-left: 0.25em; }
.ProseMirror .task-list-item, .ProseMirror li[data-type="taskItem"] { display: flex; align-items: flex-start; gap: 8px; list-style: none; margin: 0.3em 0; }
.ProseMirror .task-list-item > label, .ProseMirror li[data-type="taskItem"] > label { display: inline-flex; align-items: center; flex-shrink: 0; margin-top: 0.28em; }
.ProseMirror .task-list-item input[type="checkbox"], .ProseMirror li[data-type="taskItem"] input[type="checkbox"] {
  appearance: none; -webkit-appearance: none;
  width: 16px; height: 16px; margin: 0;
  border: 1.5px solid var(--border-color); border-radius: 4px;
  background-color: var(--bg-surface); position: relative;
}
.ProseMirror .task-list-item input[type="checkbox"]:checked, .ProseMirror li[data-type="taskItem"] input[type="checkbox"]:checked {
  background-color: var(--accent-color); border-color: var(--accent-color);
}
.ProseMirror .task-list-item input[type="checkbox"]:checked::after, .ProseMirror li[data-type="taskItem"] input[type="checkbox"]:checked::after {
  content: ""; position: absolute; left: 4.5px; top: 1.5px; width: 4.5px; height: 8.5px;
  border: solid #ffffff; border-width: 0 2px 2px 0; transform: rotate(42deg);
}
.ProseMirror .task-list-item[data-checked="true"] > div, .ProseMirror li[data-type="taskItem"][data-checked="true"] > div {
  color: var(--text-muted); text-decoration: line-through;
}
.ProseMirror hr { border: none; height: 2px; margin: 1.7em 0; background-color: var(--doc-hr-color); border-radius: 999px; }
.ProseMirror a { color: var(--doc-link-color); text-decoration: none; border-bottom: 1px solid currentColor; }
.ProseMirror code:not(pre code) {
  font-family: var(--doc-mono-font); font-size: 0.87em; padding: 0.14em 0.38em; margin: 0 0.08em;
  border-radius: 4px; background-color: var(--doc-inline-code-bg); color: var(--doc-inline-code-color);
}
.ProseMirror mark { background-color: var(--doc-highlight-bg); color: var(--doc-highlight-text); padding: 0.06em 0.24em; border-radius: 3px; }
.ProseMirror sub, .ProseMirror sup { font-size: 0.74em; line-height: 0; position: relative; vertical-align: baseline; }
.ProseMirror sup { top: -0.45em; }
.ProseMirror sub { bottom: -0.25em; }
.ProseMirror img, .typora-image { display: block; max-width: 100%; height: auto; margin: 1.1em auto; border-radius: 6px; box-shadow: var(--shadow-sm); }
.ProseMirror .tableWrapper { margin: 1.2em 0; overflow-x: auto; }
.ProseMirror table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0; font-size: 0.94em; }
.ProseMirror th, .ProseMirror td { min-width: 72px; padding: 8px 12px; border: 1px solid var(--doc-table-border); vertical-align: top; text-align: left; }
.ProseMirror th { font-weight: 650; background-color: var(--doc-table-header-bg); color: var(--doc-heading-color); }
.ProseMirror tbody tr:nth-child(even) td { background-color: var(--doc-table-stripe); }
.ProseMirror th > p, .ProseMirror td > p { margin: 0; }
.code-block-wrapper {
  display: flex; align-items: stretch; margin: 1.15em 0; border-radius: 8px;
  background-color: var(--doc-code-bg); border: 1px solid var(--border-subtle); overflow: hidden;
}
.code-block-surface {
  display: flex; align-items: stretch; flex: 1 1 auto; width: 100%; min-width: 0;
}
.code-line-numbers {
  flex-shrink: 0; padding: 14px 10px 14px 12px; border-right: 1px solid var(--border-subtle);
  text-align: right; font-family: var(--doc-mono-font); font-size: 0.875em; line-height: 1.58; color: var(--text-muted); opacity: 0.65;
}
.code-block-wrapper pre, .ProseMirror > pre {
  flex: 1 1 auto; min-width: 0; margin: 0; padding: 14px 16px; overflow-x: auto;
  font-family: var(--doc-mono-font); font-size: 0.875em; line-height: 1.58; color: var(--hljs-color); background: var(--doc-code-bg); tab-size: 2;
}
.code-block-wrapper pre code, .ProseMirror > pre code { font-family: inherit; font-size: inherit; padding: 0; margin: 0; background: transparent; color: inherit; }
.hljs { color: var(--hljs-color); background: transparent; }
.hljs-comment, .hljs-quote { color: var(--hljs-comment); font-style: italic; }
.hljs-keyword, .hljs-selector-tag, .hljs-subst { color: var(--hljs-keyword); font-weight: 550; }
.hljs-number, .hljs-literal, .hljs-symbol, .hljs-bullet { color: var(--hljs-number); }
.hljs-string, .hljs-doctag, .hljs-regexp { color: var(--hljs-string); }
.hljs-title, .hljs-function, .hljs-section, .hljs-selector-id, .hljs-selector-class { color: var(--hljs-title); }
.hljs-attr, .hljs-attribute, .hljs-property { color: var(--hljs-attr); }
.hljs-variable, .hljs-template-variable, .hljs-params { color: var(--hljs-variable); }
.hljs-type, .hljs-class .hljs-title { color: var(--hljs-type); }
.hljs-built_in, .hljs-builtin-name { color: var(--hljs-built-in); }
.hljs-tag, .hljs-name { color: var(--hljs-tag); }
.hljs-meta, .hljs-link { color: var(--hljs-meta); }
.hljs-addition { color: var(--hljs-addition); background-color: var(--hljs-addition-bg); }
.hljs-deletion { color: var(--hljs-deletion); background-color: var(--hljs-deletion-bg); }
.hljs-emphasis { font-style: italic; }
.hljs-strong { font-weight: 700; }
.math-block { margin: 1.15em 0; padding: 10px 14px; }
.math-block-render { display: flex; justify-content: center; align-items: center; overflow-x: auto; }
.math-inline { display: inline-flex; align-items: center; padding: 1px 3px; }
.diagram-block, .draw-block {
  margin: 1.25em 0; border: 1px solid var(--border-color); border-radius: 8px;
  background-color: var(--bg-surface); overflow: hidden; box-shadow: var(--shadow-sm);
}
.diagram-split-editor { display: block !important; min-height: 0; }
.diagram-svg-stage, .draw-canvas-stage {
  display: flex; align-items: center; justify-content: center;
  padding: 18px; overflow: visible; background-color: var(--bg-surface); background-image: none; min-height: 0; height: auto;
}
.diagram-svg-stage > div, .draw-canvas-stage > div {
  width: 100%; max-width: 100%; display: flex; align-items: center; justify-content: center;
}
.diagram-svg-stage svg, .draw-canvas-stage svg {
  width: 100%; max-width: min(100%, var(--export-svg-max-w, 100%)); height: auto; display: block;
}
.frontmatter-block { margin: 0 0 1.35em; border: 1px solid var(--border-subtle); border-radius: 8px; background-color: var(--doc-code-bg); overflow: hidden; }
.frontmatter-header { padding: 6px 12px; border-bottom: 1px solid var(--border-subtle); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }
.frontmatter-content { margin: 0; padding: 10px 12px; color: var(--text-secondary); font-family: var(--doc-mono-font); font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; }
.toc-block { margin: 1.1em 0; padding: 12px 16px; border: 1px solid var(--border-subtle); border-left: 3px solid var(--accent-color); border-radius: 8px; background-color: var(--bg-surface); }
.toc-block-title { margin: 0 0 8px; font-size: 12px; font-weight: 650; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }
.toc-block-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 3px; }
.toc-block-link { display: inline-block; font-size: 13.5px; color: var(--doc-link-color); text-decoration: none; }
.footnote-block, .footnotes { margin-top: 2.2em; padding-top: 1em; border-top: 1px solid var(--doc-hr-color); font-size: 0.88em; color: var(--text-secondary); }
.footnote-ref { font-size: 0.78em; vertical-align: super; color: var(--doc-link-color); text-decoration: none; padding: 0 2px; }
details.md-details { margin: 1em 0; border: 1px solid var(--border-subtle); border-radius: 8px; background-color: var(--bg-surface); overflow: hidden; }
details.md-details > summary { cursor: pointer; padding: 10px 14px; font-weight: 600; color: var(--doc-heading-color); background-color: var(--doc-code-bg); user-select: none; }
details.md-details[open] > summary { border-bottom: 1px solid var(--border-subtle); }
details.md-details > .md-details-body { padding: 12px 16px; }
details.md-details > .md-details-body > :last-child { margin-bottom: 0; }
.html-comment-block, .link-def-block, .diagram-toolbar, .draw-toolbar, .diagram-code-pane, .diagram-error-banner, .code-actions, .code-copy-btn, .code-lang-pill, .code-block-lang, .table-toolbar, .math-toolbar, .math-edit-drawer, .math-inline-popover, .math-block-badge, .code-source-footer, .code-source-mirror {
  display: none !important;
}
.math-block-render {
  display: flex !important;
}
`;

const PRINT_EXPORT_CSS = `
@page {
  size: A4;
  margin: 18mm 16mm;
}
@media print {
  :root, [data-theme] {
    color-scheme: light;
    --doc-text-color: #1f2328;
    --doc-heading-color: #111111;
    --doc-inline-code-bg: #eff1f3;
    --doc-inline-code-color: #1f2328;
    --doc-highlight-bg: #fff8c5;
    --doc-highlight-text: #1f2328;
    --doc-hr-color: #d0d7de;
    --alert-note-color: #0969da;
    --alert-tip-color: #1a7f37;
    --alert-important-color: #8250df;
    --alert-warning-color: #9a6700;
    --alert-caution-color: #cf222e;
    --alert-note-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%230969da'%3E%3Cpath d='M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
    --alert-tip-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%231a7f37'%3E%3Cpath d='M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z'/%3E%3C/svg%3E");
    --alert-important-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%238250df'%3E%3Cpath d='M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
    --alert-warning-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%239a6700'%3E%3Cpath d='M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
    --alert-caution-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23cf222e'%3E%3Cpath d='M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
    --hljs-color: #24292f;
    --hljs-comment: #6e7781;
    --hljs-keyword: #cf222e;
    --hljs-string: #0a3069;
    --hljs-number: #0550ae;
    --hljs-title: #8250df;
    --hljs-attr: #0550ae;
    --hljs-variable: #953800;
    --hljs-type: #953800;
    --hljs-tag: #116329;
    --hljs-meta: #0550ae;
    --hljs-built-in: #953800;
    --hljs-addition: #116329;
    --hljs-addition-bg: #dafbe1;
    --hljs-deletion: #82071e;
    --hljs-deletion-bg: #ffebe9;
  }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body, .typora-export, [data-export="html"] {
    height: auto !important; min-height: 0 !important; width: 100% !important;
    margin: 0 !important; padding: 0 !important; overflow: visible !important;
    display: block !important; background: #ffffff !important; color: #1f2328 !important;
  }
  .typora-export .typora-content, [data-export="html"] .typora-content, .typora-content {
    max-width: none !important; width: 100% !important; margin: 0 !important; padding: 0 !important;
    color: #1f2328 !important; font-size: 10.5pt !important; line-height: 1.6 !important;
  }
  .ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6 {
    color: #111111 !important; break-after: avoid; page-break-after: avoid;
  }
  .ProseMirror p { orphans: 3; widows: 3; }
  .ProseMirror a { color: #0969da !important; text-decoration: underline; border-bottom: none; }
  .ProseMirror blockquote, .ProseMirror pre, .ProseMirror table, .ProseMirror tr, .ProseMirror img,
  .code-block-wrapper, .diagram-block, .draw-block, .math-block, .frontmatter-block, .toc-block, .footnote-block, .footnotes {
    break-inside: avoid; page-break-inside: avoid;
  }
  .ProseMirror thead { display: table-header-group; }
  .ProseMirror th, .ProseMirror td { border-color: #cbd5e1 !important; }
  .ProseMirror th { background-color: #f1f5f9 !important; color: #111111 !important; }
  .ProseMirror blockquote:not([data-alert-type]) { background-color: #f8fafc !important; border-left-color: #94a3b8 !important; color: #334155 !important; }
  .ProseMirror blockquote[data-alert-type] { background-color: transparent !important; border-left-color: var(--alert-color) !important; color: #1f2328 !important; }
  .code-block-wrapper { border: 1px solid #d0d7de !important; background-color: #f6f8fa !important; box-shadow: none !important; }
  .code-block-surface { display: flex !important; align-items: stretch !important; width: 100% !important; min-width: 0 !important; }
  .code-line-numbers { padding: 12px 10px 12px 12px !important; }
  .code-block-wrapper pre { padding: 12px 14px !important; white-space: pre-wrap; word-break: break-word; color: #1f2328 !important; }
  .diagram-block, .draw-block { border: 1px solid #d0d7de !important; box-shadow: none !important; background: #ffffff !important; }
  .diagram-svg-stage, .draw-canvas-stage { background: #ffffff !important; background-image: none !important; min-height: 0 !important; height: auto !important; padding: 12px !important; overflow: visible !important; }
  .diagram-svg-stage > div, .draw-canvas-stage > div { width: 100% !important; max-width: 100% !important; display: flex !important; align-items: center !important; justify-content: center !important; transform: none !important; }
  .diagram-svg-stage svg, .draw-canvas-stage svg { width: 100% !important; max-width: var(--print-svg-max-w, 100%) !important; max-height: 230mm !important; height: auto !important; }
  .math-block { border: none !important; background: transparent !important; padding: 8px 0 !important; }
}
`;

const EDITOR_CHROME_SELECTORS = [
  '.diagram-toolbar',
  '.draw-toolbar',
  '.diagram-hover-zoom-btn',
  '.diagram-code-pane',
  '.diagram-error-banner',
  '.code-actions',
  '.code-copy-btn',
  '.code-lang-pill',
  '.code-block-lang',
  '.table-toolbar',
  '.math-toolbar',
  '.math-edit-drawer',
  '.math-inline-popover',
  '.math-block-badge',
  '.code-source-footer',
  '.code-source-mirror',
  '.typora-image-toolbar',
  '.typora-image-zoom-btn',
  '.html-comment-block',
  '.link-def-block',
  '.typora-image-edit-popover',
  '.typora-image-resize-handle',
  '.typora-image-size-badge',
  '[data-export-ignore="true"]',
  '[data-editor-chrome="true"]',
  '.ProseMirror-trailingBreak',
  '.ProseMirror-separator',
];

function resolveTheme(theme: ThemeId | string | undefined): ThemeId {
  if (theme && VALID_THEMES.has(theme as ThemeId)) {
    return theme as ThemeId;
  }
  return 'github';
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeExportFilename(name: string, fallback = 'Document'): string {
  const withoutExt = String(name || '')
    .replace(/\.(md|markdown|mdx|txt|html|htm|pdf)$/i, '')
    .trim();
  const cleaned = withoutExt
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\.+$/g, '')
    .trim();
  return cleaned || fallback;
}

function replaceOrAppendExtension(filePath: string, ext: string): string {
  const normalizedExt = ext.startsWith('.') ? ext : `.${ext}`;
  const stripped = filePath.replace(/\.(md|markdown|mdx|txt|html|htm|pdf)$/i, '');
  return `${stripped}${normalizedExt}`;
}

function collectLoadedKatexRules(): string {
  if (typeof document === 'undefined' || !document.styleSheets) {
    return '';
  }

  const collected: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    if (!rules) continue;

    for (const rule of Array.from(rules)) {
      const cssText = rule.cssText || '';
      if (
        cssText.includes('.katex') &&
        !cssText.includes('@font-face')
      ) {
        collected.push(cssText);
      }
    }
  }
  return collected.join('\n');
}

function extractExportSvgSize(
  svg: SVGSVGElement
): { width: number; height: number } | null {
  const vbAttr = svg.getAttribute('viewBox') || '';
  const vbParts = vbAttr.trim().split(/[\s,]+/).map(Number);
  if (
    vbParts.length === 4 &&
    vbParts.every(Number.isFinite) &&
    vbParts[2] > 0 &&
    vbParts[3] > 0
  ) {
    return { width: vbParts[2], height: vbParts[3] };
  }

  const rawWidthAttr = svg.getAttribute('width') || '';
  const attrW = rawWidthAttr.includes('%') ? NaN : parseFloat(rawWidthAttr);
  const rawHeightAttr = svg.getAttribute('height') || '';
  const attrH = rawHeightAttr.includes('%') ? NaN : parseFloat(rawHeightAttr);
  const styleMaxWMatch = (svg.getAttribute('style') || '').match(
    /max-width\s*:\s*([\d.]+)px/i
  );
  const styleMaxW = styleMaxWMatch ? parseFloat(styleMaxWMatch[1]) : NaN;
  const width =
    Number.isFinite(attrW) && attrW > 0
      ? attrW
      : Number.isFinite(styleMaxW) && styleMaxW > 0
        ? styleMaxW
        : NaN;

  if (Number.isFinite(width) && width > 0) {
    const height =
      Number.isFinite(attrH) && attrH > 0 ? attrH : Math.round(width * 0.65);
    return { width, height };
  }
  return null;
}

function prepareBodyHtmlForExport(rawBodyHtml: string): string {
  if (!rawBodyHtml) {
    return '';
  }

  if (typeof document === 'undefined') {
    return rawBodyHtml.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  }

  const container = document.createElement('div');
  container.innerHTML = rawBodyHtml;

  // Strip scripts cleanly without touching SVG <style> or <defs>
  container.querySelectorAll('script').forEach((el) => el.remove());

  // Remove interactive editor toolbars, drawers, and ProseMirror artifacts
  for (const selector of EDITOR_CHROME_SELECTORS) {
    container.querySelectorAll(selector).forEach((el) => el.remove());
  }

  // Convert React NodeView collapsible details blocks into native HTML <details><summary>
  container.querySelectorAll('.details-block').forEach((block) => {
    const detailsEl = document.createElement('details');
    detailsEl.className = 'md-details';
    if (
      block.getAttribute('data-details-open') === 'true' ||
      block.classList.contains('is-open')
    ) {
      detailsEl.setAttribute('open', '');
    }
    const summaryEl = document.createElement('summary');
    summaryEl.textContent =
      block.getAttribute('data-details-summary') ||
      block.querySelector('.details-block-summary-text')?.textContent?.trim() ||
      'Details';
    detailsEl.appendChild(summaryEl);

    const bodyDiv = document.createElement('div');
    bodyDiv.className = 'md-details-body';
    const contentSource =
      block.querySelector('.details-block-content') ??
      block.querySelector('.details-block-body');
    if (contentSource) {
      while (contentSource.firstChild) {
        bodyDiv.appendChild(contentSource.firstChild);
      }
    }
    detailsEl.appendChild(bodyDiv);
    block.replaceWith(detailsEl);
  });

  // Convert any open frontmatter textarea into static preformatted YAML text
  container.querySelectorAll('textarea.frontmatter-textarea').forEach((textarea) => {
    const pre = document.createElement('pre');
    pre.className = 'frontmatter-content';
    pre.textContent =
      (textarea as HTMLTextAreaElement).value || textarea.textContent || '';
    textarea.replaceWith(pre);
  });

  // Ensure task list checkboxes reflect their checked state in static HTML
  container
    .querySelectorAll('li[data-type="taskItem"], li.task-list-item')
    .forEach((item) => {
      const isChecked = item.getAttribute('data-checked') === 'true';
      const checkbox = item.querySelector('input[type="checkbox"]');
      if (checkbox) {
        if (isChecked) {
          checkbox.setAttribute('checked', 'checked');
        } else {
          checkbox.removeAttribute('checked');
        }
        checkbox.setAttribute('disabled', 'disabled');
      }
    });

  // Remove interactive editing attributes & inline event handlers on non-SVG elements
  container.querySelectorAll('*').forEach((el) => {
    const insideSvg = Boolean(el.closest('svg'));
    if (!insideSvg) {
      el.removeAttribute('contenteditable');
      el.removeAttribute('draggable');
      el.removeAttribute('data-drag-handle');
      el.removeAttribute('tabindex');
      el.classList.remove(
        'ProseMirror-selectednode',
        'has-focus',
        'is-editor-empty',
        'is-empty',
        'is-active',
        'is-picker-open',
        'is-actions-visible'
      );
    }

    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) {
        el.removeAttribute(attr.name);
      }
    }
  });

  // Reset interactive pan/zoom wrapper transforms & editor stage sizing inside diagram/draw stages
  container
    .querySelectorAll('.diagram-svg-stage, .draw-canvas-stage')
    .forEach((stage) => {
      if (stage instanceof HTMLElement) {
        stage.style.minHeight = '';
        stage.style.height = '';
        stage.style.cursor = '';
      }
    });
  container
    .querySelectorAll('.draw-canvas-stage [data-world-group="true"]')
    .forEach((group) => {
      group.setAttribute('transform', 'translate(0, 0) scale(1)');
    });
  container
    .querySelectorAll('.diagram-svg-stage > div, .draw-canvas-stage > div')
    .forEach((wrapper) => {
      if (wrapper.querySelector('svg') && wrapper instanceof HTMLElement) {
        wrapper.style.transform = '';
        wrapper.style.transformOrigin = '';
        wrapper.style.transition = '';
        wrapper.style.willChange = '';
        wrapper.style.opacity = '';
        wrapper.style.flexShrink = '';
        wrapper.style.display = 'flex';
        wrapper.style.alignItems = 'center';
        wrapper.style.justifyContent = 'center';
        wrapper.style.width = '100%';
        wrapper.style.maxWidth = '100%';
        wrapper.style.removeProperty('--diagram-svg-base-width');
      }
    });

  // Ensure headings have stable slug IDs so exported HTML anchor/TOC links work
  const headingSlugCounts = new Map<string, number>();
  container.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    const text = (heading.textContent ?? '').trim();
    if (!text) return;
    const baseSlug = slugifyHeading(text);
    const count = headingSlugCounts.get(baseSlug) ?? 0;
    headingSlugCounts.set(baseSlug, count + 1);
    const slug = count === 0 ? baseSlug : `${baseSlug}-${count}`;
    if (!heading.getAttribute('id')?.trim()) {
      heading.setAttribute('id', slug);
    }
  });

  // Preserve SVGs cleanly inside rendered diagrams, draw canvases, and math blocks
  container.querySelectorAll('svg').forEach((svg) => {
    if (!svg.getAttribute('xmlns')) {
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (svg.closest('.diagram-svg-stage') || svg.closest('.draw-canvas-stage')) {
      const dims = extractExportSvgSize(svg);
      svg.style.removeProperty('max-width');
      svg.style.removeProperty('width');
      svg.style.removeProperty('height');
      svg.style.display = 'block';

      if (dims) {
        if (!svg.getAttribute('viewBox')) {
          svg.setAttribute('viewBox', `0 0 ${dims.width} ${dims.height}`);
        }
        svg.setAttribute('width', '100%');
        svg.removeAttribute('height');
        svg.style.width = '100%';
        svg.style.height = 'auto';
        svg.style.aspectRatio = `${dims.width} / ${dims.height}`;
        const exportMaxW =
          dims.width < 320
            ? Math.round(dims.width * 1.75)
            : Math.max(dims.width, 960);
        const maxPrintWidthMm = Number(
          ((230 * dims.width) / dims.height).toFixed(2)
        );
        svg.style.setProperty('--export-svg-max-w', `${exportMaxW}px`);
        svg.style.setProperty(
          '--print-svg-max-w',
          `min(100%, ${exportMaxW}px, ${maxPrintWidthMm}mm)`
        );
        svg.style.maxWidth = `min(100%, ${exportMaxW}px)`;
      } else {
        svg.style.width = '100%';
        svg.style.maxWidth = '100%';
        svg.style.height = 'auto';
      }
    }
  });

  return container.innerHTML;
}

const DEFAULT_LIGHT_ALERT_TOKENS = `
  --alert-note-color: #0969da;
  --alert-tip-color: #1a7f37;
  --alert-important-color: #8250df;
  --alert-warning-color: #9a6700;
  --alert-caution-color: #cf222e;
  --alert-note-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%230969da'%3E%3Cpath d='M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.5 7.75A.75.75 0 0 1 7.25 7h1a.75.75 0 0 1 .75.75v2.75h.25a.75.75 0 0 1 0 1.5h-2a.75.75 0 0 1 0-1.5h.25v-2h-.25a.75.75 0 0 1-.75-.75ZM8 6a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");
  --alert-tip-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%231a7f37'%3E%3Cpath d='M8 1.5c-2.363 0-4 1.69-4 3.75 0 .984.424 1.625.984 2.304l.214.253c.223.264.47.556.673.848.284.411.537.896.621 1.49a.75.75 0 0 1-1.484.211c-.04-.282-.163-.547-.37-.847a8.456 8.456 0 0 0-.542-.68c-.084-.1-.173-.205-.268-.32C3.201 7.75 2.5 6.766 2.5 5.25 2.5 2.31 4.863 0 8 0s5.5 2.31 5.5 5.25c0 1.516-.701 2.5-1.328 3.259-.095.115-.184.22-.268.319-.207.245-.383.453-.541.681-.208.3-.33.565-.37.847a.751.751 0 0 1-1.485-.212c.084-.593.337-1.078.621-1.489.203-.292.45-.584.673-.848.075-.088.147-.173.213-.253.561-.679.985-1.32.985-2.304 0-2.06-1.637-3.75-4-3.75ZM5.75 12h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1 0-1.5ZM6 15.25a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 0 1.5h-2.5a.75.75 0 0 1-.75-.75Z'/%3E%3C/svg%3E");
  --alert-important-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%238250df'%3E%3Cpath d='M0 1.75C0 .784.784 0 1.75 0h12.5C15.216 0 16 .784 16 1.75v9.5A1.75 1.75 0 0 1 14.25 13H8.06l-2.573 2.573A1.458 1.458 0 0 1 3 14.543V13H1.75A1.75 1.75 0 0 1 0 11.25Zm1.75-.25a.25.25 0 0 0-.25.25v9.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h6.5a.25.25 0 0 0 .25-.25v-9.5a.25.25 0 0 0-.25-.25Zm7 2.25v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 9a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-warning-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%239a6700'%3E%3Cpath d='M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'/%3E%3C/svg%3E");
  --alert-caution-icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16' fill='%23cf222e'%3E%3Cpath d='M4.47.22A.749.749 0 0 1 5 0h6c.199 0 .389.079.53.22l4.25 4.25c.141.14.22.331.22.53v6a.749.749 0 0 1-.22.53l-4.25 4.25A.749.749 0 0 1 11 16H5a.749.749 0 0 1-.53-.22L.22 11.53A.749.749 0 0 1 0 11V5c0-.199.079-.389.22-.53Zm.84 1.28L1.5 5.31v5.38l3.81 3.81h5.38l3.81-3.81V5.31L10.69 1.5ZM8 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 4Zm0 8a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z'/%3E%3C/svg%3E");`;

function buildThemeCssSection(theme: ThemeId, options: BuildStandaloneHtmlOptions): string {
  const fontSize = options.fontSize ?? 16;
  const contentWidth = options.contentWidth ?? 1200;
  const lineHeight = options.lineHeight ?? 1.65;

  const activeTokens = THEME_TOKEN_MAP[theme];
  const allThemesCss = (Object.keys(THEME_TOKEN_MAP) as ThemeId[])
    .map(
      (themeKey) =>
        `:root[data-theme="${themeKey}"], [data-theme="${themeKey}"] {\n${THEME_TOKEN_MAP[themeKey]}\n}`
    )
    .join('\n');

  return `:root {
  --editor-max-width: ${contentWidth}px;
  --editor-font-size: ${fontSize}px;
  --editor-line-height: ${lineHeight};
${DEFAULT_LIGHT_ALERT_TOKENS}
${activeTokens}
}
${allThemesCss}`;
}

function triggerBrowserDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  if (typeof URL.createObjectURL !== 'function') {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    URL.revokeObjectURL?.(url);
  }, 1000);
}

/**
 * Build a complete self-contained HTML document with active theme tokens, KaTeX CSS,
 * preserved diagram/whiteboard SVGs, and optional @media print rules.
 */
export function buildStandaloneHtml(options: BuildStandaloneHtmlOptions): string {
  const safeTheme = resolveTheme(options.theme);
  const includePrintStyles = options.includePrintStyles ?? true;
  const docTitle = options.title?.trim() || 'Rxmd Document';

  const cleanedBody = prepareBodyHtmlForExport(options.bodyHtml);
  const trimmedBody = cleanedBody.trim();
  const hasProseMirrorRoot =
    /^<div\b[^>]*class=["'][^"']*\bProseMirror\b[^"']*["']/i.test(trimmedBody);
  const contentHtml = hasProseMirrorRoot
    ? trimmedBody
    : `<div class="ProseMirror">${trimmedBody}</div>`;

  const themeCss = buildThemeCssSection(safeTheme, options);
  const runtimeKatexCss = collectLoadedKatexRules();
  const katexCss = runtimeKatexCss
    ? `${KATEX_CORE_CSS}\n${runtimeKatexCss}`
    : KATEX_CORE_CSS;

  const styleBlocks = [
    themeCss,
    options.embeddedKatexFontsCss ?? '',
    katexCss,
    EDITOR_EXPORT_CSS,
    includePrintStyles ? PRINT_EXPORT_CSS : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return `<!doctype html>
<html lang="zh-CN" data-theme="${safeTheme}" data-export="html">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(docTitle)}</title>
    <style>
${styleBlocks}
    </style>
  </head>
  <body class="typora-export" data-theme="${safeTheme}" data-export="html">
    <main class="typora-content">
      ${contentHtml}
    </main>
  </body>
</html>
`;
}

async function loadEmbeddedKatexFontsIfNeeded(bodyHtml: string): Promise<string> {
  if (!bodyHtml || !bodyHtml.includes('katex')) {
    return '';
  }
  try {
    const mod = await import('./katexFontEmbed');
    return mod.getEmbeddedKatexFontFaceCss();
  } catch {
    return '';
  }
}

/**
 * Export the document as a standalone HTML file via Electron save dialog or browser download.
 */
export async function exportDocumentAsHtml(
  options: ExportDocumentHtmlOptions
): Promise<ElectronOperationResult> {
  const safeName = sanitizeExportFilename(options.title, 'Document');
  const embeddedKatexFontsCss = await loadEmbeddedKatexFontsIfNeeded(options.bodyHtml);
  const html = buildStandaloneHtml({
    title: options.title,
    bodyHtml: options.bodyHtml,
    theme: options.theme,
    includePrintStyles: options.includePrintStyles ?? true,
    embeddedKatexFontsCss,
  });

  if (isElectronEnvironment()) {
    const defaultPath = options.filePath
      ? replaceOrAppendExtension(options.filePath, '.html')
      : `${safeName}.html`;
    return window.electronAPI!.exportHtml({
      title: options.title,
      html,
      defaultPath,
    });
  }

  const fileName = `${safeName}.html`;
  triggerBrowserDownload(fileName, html, 'text/html;charset=utf-8');
  return { ok: true, path: fileName };
}

/**
 * Export the document as PDF via Electron printToPDF or browser window.print fallback.
 */
export async function exportDocumentAsPdf(
  options: ExportDocumentPdfOptions
): Promise<ElectronOperationResult> {
  const safeName = sanitizeExportFilename(options.title, 'Document');
  const embeddedKatexFontsCss = await loadEmbeddedKatexFontsIfNeeded(options.bodyHtml);
  const html = buildStandaloneHtml({
    title: options.title,
    bodyHtml: options.bodyHtml,
    theme: options.theme,
    includePrintStyles: true,
    embeddedKatexFontsCss,
  });

  if (isElectronEnvironment()) {
    const defaultPath = options.filePath
      ? replaceOrAppendExtension(options.filePath, '.pdf')
      : `${safeName}.pdf`;
    return window.electronAPI!.exportPdf({
      title: options.title,
      html,
      defaultPath,
    });
  }

  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    const previousTitle = typeof document !== 'undefined' ? document.title : '';
    try {
      if (typeof document !== 'undefined' && safeName) {
        document.title = safeName;
      }
      window.print();
    } finally {
      if (typeof document !== 'undefined' && previousTitle) {
        document.title = previousTitle;
      }
    }
    return { ok: true, path: `${safeName}.pdf` };
  }

  return { ok: false, error: 'Print API is not available in this environment' };
}

/**
 * Export raw Markdown content via Electron Save dialog or browser .md Blob download.
 */
export async function exportDocumentAsMarkdown(
  title: string,
  markdown: string,
  filePath?: string | null
): Promise<ElectronOperationResult> {
  const safeName = sanitizeExportFilename(title, 'Document');
  const fileName = `${safeName}.md`;

  if (isElectronEnvironment()) {
    const trimmedPath = typeof filePath === 'string' ? filePath.trim() : '';
    const isDiskPath =
      trimmedPath.length > 0 &&
      !/^(virtual|samples):/i.test(trimmedPath) &&
      !/^samples[\\/]/i.test(trimmedPath);
    const defaultPath = isDiskPath
      ? replaceOrAppendExtension(trimmedPath, '.md')
      : fileName;

    if (typeof window.electronAPI?.exportMarkdown === 'function') {
      return window.electronAPI.exportMarkdown({
        title,
        markdown,
        defaultPath,
      });
    }
    return window.electronAPI!.writeFile('', markdown);
  }

  triggerBrowserDownload(fileName, markdown, 'text/markdown;charset=utf-8');
  return { ok: true, path: fileName };
}
