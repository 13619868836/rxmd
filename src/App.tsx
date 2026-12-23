import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  DEFAULT_PREFERENCES,
  THEME_OPTIONS,
  type AppInfo,
  type AppPreferences,
  type DocumentStats,
  type FileNode,
  type FindState,
  type MenuAction,
  type OpenDocument,
  type OutlineItem,
  type RecentFileEntry,
  type RestoreCursorRequest,
  type ThemeId,
  type ToastMessage,
  type UpdateState,
  type ViewMode,
} from './types/typora';
import { SAMPLE_DOCUMENTS } from './samples/demoDocs';
import { formatMessage, getMessages } from './utils/i18n';
import {
  importBrowserFileToWorkspace,
  isElectronEnvironment,
  isSupportedMarkdownFilename,
  loadInitialWorkspace,
  openDocumentFromDiskPath,
  openFolderFromDiskPath,
  openLocalFile,
  openLocalFolder,
  readDocument,
  resolveAndOpenLocalLink,
  saveDocument,
  saveDocumentAs,
  saveImageAsset,
  type FolderResult,
} from './services/fileService';
import {
  exportDocumentAsHtml,
  exportDocumentAsMarkdown,
  exportDocumentAsPdf,
} from './services/exportService';
import {
  DiagramGalleryModal,
  DIAGRAM_TEMPLATES,
  getDefaultStarterDrawScene,
  getDiagramTemplateById,
} from './components/diagrams';
import {
  computeDocumentStats,
  extractOutlineFromMarkdown,
  FindReplaceBar,
  SourceEditor,
  TyporaEditor,
  type ScrollToAnchorRequest,
  type SourceEditorRef,
  type TyporaEditorRef,
} from './components/editor';
import { MenuBar } from './components/layout/MenuBar';
import { Sidebar } from './components/layout/Sidebar';
import { StatusBar } from './components/layout/StatusBar';
import {
  loadStoredPreferences,
  PreferencesModal,
  saveStoredPreferences,
} from './components/modals/PreferencesModal';
import { ExportModal } from './components/modals/ExportModal';
import { QuickInsertTableModal } from './components/modals/QuickInsertTableModal';
import { AboutModal } from './components/modals/AboutModal';
import { UnsavedChangesModal } from './components/modals/UnsavedChangesModal';
import { ToastContainer } from './components/modals/ToastContainer';
import { docToMarkdown, markdownToDoc } from './utils/markdownCodec';

const INITIAL_FIND_STATE: FindState = {
  isOpen: false,
  showReplace: false,
  query: '',
  replaceText: '',
  caseSensitive: false,
  wholeWord: false,
  useRegex: false,
  currentMatch: 0,
  totalMatches: 0,
};

export const RECENT_FILES_STORAGE_KEY = 'rxmd:recent-files:v1';
const MAX_RECENT_FILES = 15;

function getRecentPathKey(targetPath: string): string {
  const trimmed = String(targetPath || '').trim();
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) {
    return trimmed.replace(/\//g, '\\').toLowerCase();
  }
  return trimmed.replace(/\\/g, '/');
}

function getFilenameFromPath(filePath: string): string {
  const normalized = String(filePath || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function isVirtualOrSamplePath(targetPath: string): boolean {
  return (
    targetPath === 'samples' ||
    targetPath.startsWith('samples/') ||
    targetPath.startsWith('samples\\') ||
    targetPath.startsWith('virtual://')
  );
}

function createSeedRecentFiles(): RecentFileEntry[] {
  const now = Date.now();
  return SAMPLE_DOCUMENTS.slice(0, MAX_RECENT_FILES).map((doc, idx) => ({
    id: doc.id,
    name: doc.filename,
    path: `samples/${doc.filename}`,
    isSample: true,
    openedAt: now - idx,
  }));
}

function saveRecentFiles(entries: RecentFileEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(RECENT_FILES_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota or restricted environment errors
  }
}

function loadInitialRecentFiles(): RecentFileEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedRecentFiles();
  }
  try {
    const raw = window.localStorage.getItem(RECENT_FILES_STORAGE_KEY);
    if (raw === null) {
      const seeded = createSeedRecentFiles();
      saveRecentFiles(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    const normalized: RecentFileEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Partial<RecentFileEntry>;
      const entryPath = typeof entry.path === 'string' ? entry.path.trim() : '';
      if (!entryPath) continue;
      const key = getRecentPathKey(entryPath);
      if (seen.has(key)) continue;
      seen.add(key);
      normalized.push({
        id:
          typeof entry.id === 'string' && entry.id.trim()
            ? entry.id
            : entryPath,
        name:
          typeof entry.name === 'string' && entry.name.trim()
            ? entry.name
            : getFilenameFromPath(entryPath),
        path: entryPath,
        isSample: Boolean(entry.isSample),
        openedAt:
          typeof entry.openedAt === 'number' && Number.isFinite(entry.openedAt)
            ? entry.openedAt
            : Date.now(),
      });
      if (normalized.length >= MAX_RECENT_FILES) break;
    }
    return normalized;
  } catch {
    return [];
  }
}

function createEmptyDocument(untitledTitle: string): OpenDocument {
  const id = `untitled-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    title: untitledTitle,
    path: null,
    content: '',
    savedContent: '',
    isDirty: false,
    isSample: false,
    lastSavedAt: null,
    cursorLine: 1,
    cursorColumn: 1,
  };
}

function buildMarkdownTable(rows: number, cols: number): string {
  const safeRows = Math.max(1, rows);
  const safeCols = Math.max(1, cols);
  const header = `| ${Array.from({ length: safeCols }, (_, i) => `Column ${i + 1}`).join(' | ')} |`;
  const divider = `| ${Array.from({ length: safeCols }, () => '---').join(' | ')} |`;
  const bodyRows = Array.from(
    { length: Math.max(1, safeRows - 1) },
    () => `| ${Array.from({ length: safeCols }, () => ' ').join(' | ')} |`
  );
  return `\n${[header, divider, ...bodyRows].join('\n')}\n`;
}

const canonicalMarkdownCache = new Map<string, string>();

export function normalizeMarkdownForDirtyCheck(markdown: string): string {
  return markdown.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
}

export function getCanonicalMarkdownForDirtyCheck(markdown: string): string {
  const normalized = normalizeMarkdownForDirtyCheck(markdown);
  if (!normalized) return '';
  const cached = canonicalMarkdownCache.get(normalized);
  if (cached !== undefined) return cached;
  const canonical = normalizeMarkdownForDirtyCheck(
    docToMarkdown(markdownToDoc(normalized))
  );
  if (canonicalMarkdownCache.size > 200) {
    canonicalMarkdownCache.clear();
  }
  canonicalMarkdownCache.set(normalized, canonical);
  return canonical;
}

export function isMarkdownContentDirty(
  content: string,
  savedContent: string,
  options?: {
    allowCanonicalMatch?: boolean;
    extraCleanBaselines?: readonly string[];
  }
): boolean {
  if (content === savedContent) return false;
  const normalizedContent = normalizeMarkdownForDirtyCheck(content);
  const normalizedSaved = normalizeMarkdownForDirtyCheck(savedContent);
  if (normalizedContent === normalizedSaved) return false;
  if (
    options?.extraCleanBaselines?.some(
      (baseline) =>
        normalizeMarkdownForDirtyCheck(baseline) === normalizedContent
    )
  ) {
    return false;
  }
  if (options?.allowCanonicalMatch) {
    return normalizedContent !== getCanonicalMarkdownForDirtyCheck(normalizedSaved);
  }
  return true;
}

export function remapPathForRename(
  targetPath: string | null | undefined,
  oldPath: string,
  newPath: string,
  isDirectory: boolean
): string | null {
  if (!targetPath) return null;
  const normalizedOld = oldPath.replace(/[\\/]+$/, '');
  const normalizedNew = newPath.replace(/[\\/]+$/, '');
  if (targetPath === oldPath || targetPath === normalizedOld) {
    return newPath;
  }
  if (isDirectory) {
    if (
      targetPath.startsWith(`${normalizedOld}/`) ||
      targetPath.startsWith(`${normalizedOld}\\`)
    ) {
      return `${normalizedNew}${targetPath.slice(normalizedOld.length)}`;
    }
    if (/^[A-Za-z]:[\\/]/.test(normalizedOld)) {
      const targetSlash = targetPath.replace(/\//g, '\\').toLowerCase();
      const oldSlash = normalizedOld.replace(/\//g, '\\').toLowerCase();
      if (targetSlash.startsWith(`${oldSlash}\\`)) {
        return `${normalizedNew}${targetPath.slice(normalizedOld.length)}`;
      }
    }
  }
  return null;
}

function findFirstFile(nodes: FileNode[]): FileNode | null {
  for (const node of nodes) {
    if (!node.isDirectory) return node;
    if (node.children?.length) {
      const nested = findFirstFile(node.children);
      if (nested) return nested;
    }
  }
  return null;
}

export function App() {
  const [preferences, setPreferences] = useState<AppPreferences>(() => loadStoredPreferences());
  const [viewMode, setViewMode] = useState<ViewMode>('wysiwyg');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [recentFiles, setRecentFiles] = useState<RecentFileEntry[]>(() =>
    loadInitialRecentFiles()
  );

  const [openDocs, setOpenDocs] = useState<OpenDocument[]>(() => [
    createEmptyDocument('未命名文档'),
  ]);
  const [activeDocId, setActiveDocId] = useState<string>(() => openDocs[0]?.id ?? '');

  const [stats, setStats] = useState<DocumentStats>(() => computeDocumentStats(''));
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{ line: number; column: number }>({
    line: 1,
    column: 1,
  });

  const [findState, setFindState] = useState<FindState>(INITIAL_FIND_STATE);
  const [findFocusTrigger, setFindFocusTrigger] = useState(0);

  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [diagramGalleryOpen, setDiagramGalleryOpen] = useState(false);
  const [insertTableOpen, setInsertTableOpen] = useState(false);
  const [unsavedPrompt, setUnsavedPrompt] = useState<
    { mode: 'app' | 'update' } | { mode: 'tab'; docId: string } | null
  >(null);
  const [isSavingPrompt, setIsSavingPrompt] = useState(false);

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(
    null
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [scrollToAnchorRequest, setScrollToAnchorRequest] =
    useState<ScrollToAnchorRequest | null>(null);
  const anchorSeqRef = useRef<number>(0);
  const [typoraCursorRestoreRequest, setTyporaCursorRestoreRequest] =
    useState<RestoreCursorRequest | null>(null);
  const [sourceCursorRestoreRequest, setSourceCursorRestoreRequest] =
    useState<RestoreCursorRequest | null>(null);
  const cursorRestoreSeqRef = useRef<number>(0);

  const typoraEditorRef = useRef<TyporaEditorRef | null>(null);
  const sourceEditorRef = useRef<SourceEditorRef | null>(null);
  const openDocsRef = useRef<OpenDocument[]>(openDocs);
  openDocsRef.current = openDocs;
  const activeDocIdRef = useRef<string>(activeDocId);
  activeDocIdRef.current = activeDocId;
  const viewModeRef = useRef<ViewMode>(viewMode);
  viewModeRef.current = viewMode;
  const cleanBaselineByDocIdRef = useRef<Map<string, string>>(new Map());

  const isElectron = isElectronEnvironment();
  const msg = useMemo(() => getMessages(preferences.language), [preferences.language]);

  const activeDoc = useMemo(
    () => openDocs.find((d) => d.id === activeDocId) ?? openDocs[0],
    [activeDocId, openDocs]
  );

  const activeThemeMeta = useMemo(
    () => THEME_OPTIONS.find((t) => t.id === preferences.theme) ?? THEME_OPTIONS[0],
    [preferences.theme]
  );
  const isDarkTheme = activeThemeMeta.isDark;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (type: ToastMessage['type'], message: string, durationMs = 3400) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, message, durationMs }]);
      if (durationMs > 0) {
        window.setTimeout(() => {
          dismissToast(id);
        }, durationMs);
      }
    },
    [dismissToast]
  );

  const updatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      saveStoredPreferences(next);
      return next;
    });
  }, []);

  const resetPreferences = useCallback(() => {
    const reset = { ...DEFAULT_PREFERENCES };
    setPreferences(reset);
    saveStoredPreferences(reset);
  }, []);

  // Apply theme attribute & CSS custom properties to document root
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', preferences.theme);
    root.lang = preferences.language;
    root.style.setProperty('--editor-font-size', `${preferences.fontSize}px`);
    root.style.setProperty('--editor-max-width', `${preferences.contentWidth}px`);
    root.style.setProperty('--editor-line-height', String(preferences.lineHeight));
  }, [
    preferences.contentWidth,
    preferences.fontSize,
    preferences.language,
    preferences.lineHeight,
    preferences.theme,
  ]);

  const recordRecentFile = useCallback((doc: OpenDocument | null | undefined) => {
    const targetPath = doc?.path?.trim();
    if (!doc || !targetPath) return;

    const entryKey = getRecentPathKey(targetPath);
    const nextEntry: RecentFileEntry = {
      id: doc.sampleKey || targetPath,
      name: getFilenameFromPath(targetPath) || doc.title,
      path: targetPath,
      isSample: Boolean(doc.isSample),
      openedAt: Date.now(),
    };

    setRecentFiles((prev) => {
      const next = [
        nextEntry,
        ...prev.filter((item) => getRecentPathKey(item.path) !== entryKey),
      ].slice(0, MAX_RECENT_FILES);
      saveRecentFiles(next);
      return next;
    });
  }, []);

  const removeRecentFile = useCallback((targetPath: string) => {
    const targetKey = getRecentPathKey(targetPath);
    setRecentFiles((prev) => {
      const next = prev.filter((item) => getRecentPathKey(item.path) !== targetKey);
      saveRecentFiles(next);
      return next;
    });
  }, []);

  const clearRecentFiles = useCallback(() => {
    setRecentFiles([]);
    saveRecentFiles([]);
  }, []);

  const openOrActivateDocument = useCallback(
    (doc: OpenDocument, options?: { replaceExisting?: boolean }) => {
      const docPathKey = doc.path ? getRecentPathKey(doc.path) : '';
      const existing = options?.replaceExisting
        ? undefined
        : openDocsRef.current.find(
            (d) =>
              (docPathKey && d.path && getRecentPathKey(d.path) === docPathKey) ||
              d.id === doc.id
          );
      const targetDoc = existing?.isDirty ? existing : doc;

      if (options?.replaceExisting) {
        setOpenDocs([targetDoc]);
      } else {
        setOpenDocs((prev) => {
          const existingIdx = prev.findIndex(
            (d) =>
              (docPathKey && d.path && getRecentPathKey(d.path) === docPathKey) ||
              d.id === doc.id
          );
          if (existingIdx >= 0) {
            const next = [...prev];
            if (!next[existingIdx].isDirty) {
              next[existingIdx] = doc;
            }
            return next;
          }
          return [...prev, doc];
        });
      }
      setActiveDocId(targetDoc.id);
      setStats(computeDocumentStats(targetDoc.content));
      setOutline(extractOutlineFromMarkdown(targetDoc.content));
      setCursorPos({
        line: targetDoc.cursorLine ?? 1,
        column: targetDoc.cursorColumn ?? 1,
      });
      recordRecentFile(targetDoc);
      return targetDoc;
    },
    [recordRecentFile]
  );

  const applyOpenedFolder = useCallback(
    async (
      folder: FolderResult,
      options?: { replaceEmptyOnColdStart?: boolean }
    ) => {
      const firstFile = findFirstFile(folder.tree);
      if (firstFile) {
        const doc = await readDocument(firstFile);
        openOrActivateDocument(doc, {
          replaceExisting: options?.replaceEmptyOnColdStart,
        });
        return;
      }

      if (options?.replaceEmptyOnColdStart) {
        const empty = createEmptyDocument(msg.app.untitled);
        openOrActivateDocument(empty, { replaceExisting: true });
      } else if (!folder.isVirtual) {
        addToast(
          'info',
          preferences.language === 'zh-CN'
            ? `文件夹 "${folder.name}" 中未找到 Markdown 文档`
            : `No Markdown files found in "${folder.name}"`
        );
      }
    },
    [addToast, msg.app.untitled, openOrActivateDocument, preferences.language]
  );

  const openTargetPathFromOS = useCallback(
    async (
      targetPath: string,
      options?: { isColdStart?: boolean }
    ): Promise<boolean> => {
      const cleanedPath = String(targetPath || '').trim();
      if (!cleanedPath) return false;

      const diskDoc = await openDocumentFromDiskPath(cleanedPath);
      if (diskDoc) {
        openOrActivateDocument(diskDoc, {
          replaceExisting: options?.isColdStart,
        });
        return true;
      }

      const folder = await openFolderFromDiskPath(cleanedPath);
      if (folder) {
        await applyOpenedFolder(folder, {
          replaceEmptyOnColdStart: options?.isColdStart,
        });
        return true;
      }

      return false;
    },
    [applyOpenedFolder, openOrActivateDocument]
  );

  const openTargetPathRef = useRef(openTargetPathFromOS);
  openTargetPathRef.current = openTargetPathFromOS;

  // Load launch path (if launched with a file/folder arg) or initial workspace + Electron app info
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        let openedFromLaunch = false;
        if (isElectron && window.electronAPI?.consumeLaunchPath) {
          const launchPath = await window.electronAPI.consumeLaunchPath();
          if (!mounted) return;
          if (launchPath) {
            openedFromLaunch = await openTargetPathRef.current(launchPath, {
              isColdStart: true,
            });
          }
        }
        if (!mounted || openedFromLaunch) return;

        const snapshot = await loadInitialWorkspace();
        if (!mounted) return;
        setOpenDocs([snapshot.initialDocument]);
        setActiveDocId(snapshot.initialDocument.id);
        setStats(computeDocumentStats(snapshot.initialDocument.content));
        setOutline(extractOutlineFromMarkdown(snapshot.initialDocument.content));
      } catch (err) {
        if (!mounted) return;
        addToast(
          'error',
          formatMessage(msg.notifications.loadError, {
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    })();

    if (isElectron && window.electronAPI?.getAppInfo) {
      void window.electronAPI
        .getAppInfo()
        .then((info) => {
          if (mounted) setAppInfo(info);
        })
        .catch(() => undefined);
    }

    return () => {
      mounted = false;
    };
  }, [isElectron]);

  // Listen for OS file/folder open events (e.g. second-instance double-click on .md)
  useEffect(() => {
    if (!window.electronAPI?.onOpenPath) return;
    const unsubscribe = window.electronAPI.onOpenPath((targetPath) => {
      void openTargetPathRef.current(targetPath).catch((err) => {
        addToast(
          'error',
          formatMessage(msg.notifications.loadError, {
            error: err instanceof Error ? err.message : String(err),
          })
        );
      });
    });
    return () => {
      unsubscribe?.();
    };
  }, [addToast, msg.notifications.loadError]);

  // Sync native window title (adds • marker when dirty)
  useEffect(() => {
    const title = activeDoc?.title?.trim() || msg.app.untitled;
    const dirtyMarker = activeDoc?.isDirty ? ' •' : '';
    const windowTitle = title ? `${title}${dirtyMarker} - Rxmd` : 'Rxmd';
    document.title = windowTitle;
    window.electronAPI?.setWindowTitle?.(windowTitle);
  }, [activeDoc?.isDirty, activeDoc?.title, msg.app.untitled]);

  // Sync dirty document state to Electron main process for unsaved-changes close confirmation
  useEffect(() => {
    const dirtyDocs = openDocs.filter((d) => d.isDirty);
    const hasDirty = dirtyDocs.length > 0;
    const dirtyTitles = dirtyDocs.map((d) => d.title || msg.app.untitled);
    window.electronAPI?.setDirtyState?.(
      hasDirty,
      dirtyTitles,
      preferences.language
    );
  }, [msg.app.untitled, openDocs, preferences.language]);

  // Keep per-document clean baseline content so undo back to clean state clears dirty indicator
  useEffect(() => {
    const activeIds = new Set<string>();
    for (const doc of openDocs) {
      activeIds.add(doc.id);
      if (!doc.isDirty) {
        cleanBaselineByDocIdRef.current.set(doc.id, doc.content);
      }
    }
    for (const existingId of Array.from(cleanBaselineByDocIdRef.current.keys())) {
      if (!activeIds.has(existingId)) {
        cleanBaselineByDocIdRef.current.delete(existingId);
      }
    }
  }, [openDocs]);

  // Handle window close request from Electron when unsaved changes exist
  useEffect(() => {
    if (!window.electronAPI?.onRequestWindowClose) return;
    const unsubscribe = window.electronAPI.onRequestWindowClose(() => {
      const hasDirty = openDocsRef.current.some((d) => d.isDirty);
      if (!hasDirty) {
        window.electronAPI?.confirmClose?.();
        return;
      }
      setUnsavedPrompt((prev) => (prev?.mode === 'app' ? prev : { mode: 'app' }));
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  const handleDocumentContentChange = useCallback((newContent: string) => {
    const targetId = activeDocIdRef.current;
    if (!targetId) return;
    const cleanBaseline = cleanBaselineByDocIdRef.current.get(targetId);
    const extraCleanBaselines =
      cleanBaseline !== undefined ? [cleanBaseline] : undefined;
    setOpenDocs((prev) =>
      prev.map((doc) => {
        if (doc.id !== targetId) return doc;
        if (doc.content === newContent) return doc;
        return {
          ...doc,
          content: newContent,
          isDirty: isMarkdownContentDirty(newContent, doc.savedContent, {
            allowCanonicalMatch: viewModeRef.current === 'wysiwyg',
            extraCleanBaselines,
          }),
        };
      })
    );
  }, []);

  const handleSave = useCallback(
    async (silent = false) => {
      if (!activeDoc) return;
      const targetId = activeDoc.id;
      try {
        const res = await saveDocument(activeDoc);
        if (res.canceled) return;
        if (!res.ok || !res.document) {
          if (!silent) {
            addToast(
              'error',
              formatMessage(msg.notifications.saveFailed, {
                error: res.error ?? 'Unknown error',
              })
            );
          }
          return;
        }
        const savedDoc = res.document;
        setOpenDocs((prev) =>
          prev.map((d) => (d.id === targetId ? savedDoc : d))
        );
        if (savedDoc.id !== targetId && activeDocIdRef.current === targetId) {
          setActiveDocId(savedDoc.id);
        }
        if (!silent || !activeDoc.path) {
          recordRecentFile(savedDoc);
        }
        if (!silent) {
          addToast(
            'success',
            formatMessage(msg.notifications.saved, { name: savedDoc.title })
          );
        }
      } catch (err) {
        if (!silent) {
          addToast(
            'error',
            formatMessage(msg.notifications.saveFailed, {
              error: err instanceof Error ? err.message : String(err),
            })
          );
        }
      }
    },
    [activeDoc, addToast, msg.notifications.saveFailed, msg.notifications.saved, recordRecentFile]
  );

  const handleSaveAs = useCallback(async () => {
    if (!activeDoc) return;
    const targetId = activeDoc.id;
    try {
      const res = await saveDocumentAs(activeDoc);
      if (res.canceled) return;
      if (!res.ok || !res.document) {
        addToast(
          'error',
          formatMessage(msg.notifications.saveFailed, {
            error: res.error ?? 'Unknown error',
          })
        );
        return;
      }
      const savedDoc = res.document;
      setOpenDocs((prev) =>
        prev.map((d) => (d.id === targetId ? savedDoc : d))
      );
      if (savedDoc.id !== targetId && activeDocIdRef.current === targetId) {
        setActiveDocId(savedDoc.id);
      }
      recordRecentFile(savedDoc);
      addToast(
        'success',
        formatMessage(msg.notifications.saved, { name: savedDoc.title })
      );
    } catch (err) {
      addToast(
        'error',
        formatMessage(msg.notifications.saveFailed, {
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }, [activeDoc, addToast, msg.notifications.saveFailed, msg.notifications.saved, recordRecentFile]);

  // Auto-save timer (skips prompting untitled files without a path)
  useEffect(() => {
    if (!preferences.autoSave || !activeDoc?.isDirty || !activeDoc.path) {
      return;
    }
    const timer = window.setTimeout(() => {
      void handleSave(true);
    }, Math.max(1000, preferences.autoSaveIntervalMs));
    return () => window.clearTimeout(timer);
  }, [
    activeDoc?.content,
    activeDoc?.isDirty,
    activeDoc?.path,
    handleSave,
    preferences.autoSave,
    preferences.autoSaveIntervalMs,
  ]);

  const handleNewDocument = useCallback(() => {
    const newDoc = createEmptyDocument(msg.app.untitled);
    setOpenDocs((prev) => [...prev, newDoc]);
    setActiveDocId(newDoc.id);
    setStats(computeDocumentStats(''));
    setOutline([]);
    setCursorPos({ line: 1, column: 1 });
  }, [msg.app.untitled]);

  const handleOpenFile = useCallback(async () => {
    try {
      const doc = await openLocalFile();
      if (!doc) return;
      openOrActivateDocument(doc);
    } catch (err) {
      addToast(
        'error',
        formatMessage(msg.notifications.loadError, {
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }, [addToast, msg.notifications.loadError, openOrActivateDocument]);

  const handleOpenFolder = useCallback(async () => {
    try {
      const folder = await openLocalFolder();
      if (!folder) return;
      await applyOpenedFolder(folder);
    } catch (err) {
      addToast(
        'error',
        formatMessage(msg.notifications.loadError, {
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }, [addToast, applyOpenedFolder, msg.notifications.loadError]);

  const handleOpenRecentFile = useCallback(
    async (entry: RecentFileEntry) => {
      const targetPath = typeof entry?.path === 'string' ? entry.path.trim() : '';
      if (!targetPath) return;

      try {
        if (entry.isSample || isVirtualOrSamplePath(targetPath) || !isElectron) {
          const doc = await readDocument(targetPath);
          openOrActivateDocument(doc);
          return;
        }

        const diskDoc = await openDocumentFromDiskPath(targetPath);
        if (diskDoc) {
          openOrActivateDocument(diskDoc);
          return;
        }

        removeRecentFile(targetPath);
        addToast(
          'error',
          formatMessage(msg.notifications.loadError, {
            error:
              preferences.language === 'zh-CN'
                ? `文件不存在或无法读取：${targetPath}`
                : `File not found or unreadable: ${targetPath}`,
          })
        );
      } catch (err) {
        removeRecentFile(targetPath);
        addToast(
          'error',
          formatMessage(msg.notifications.loadError, {
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    },
    [
      addToast,
      isElectron,
      msg.notifications.loadError,
      openOrActivateDocument,
      preferences.language,
      removeRecentFile,
    ]
  );

  const closeTabImmediately = useCallback((docId: string) => {
    const currentDocs = openDocsRef.current;
    if (currentDocs.length <= 1) return;
    const idx = currentDocs.findIndex((d) => d.id === docId);
    if (idx === -1) return;
    const remaining = currentDocs.filter((d) => d.id !== docId);
    openDocsRef.current = remaining;
    setOpenDocs(remaining);
    if (activeDocIdRef.current === docId) {
      const nextDoc = remaining[Math.max(0, idx - 1)] ?? remaining[0];
      activeDocIdRef.current = nextDoc.id;
      setActiveDocId(nextDoc.id);
      setStats(computeDocumentStats(nextDoc.content));
      setOutline(extractOutlineFromMarkdown(nextDoc.content));
      setCursorPos({
        line: nextDoc.cursorLine ?? 1,
        column: nextDoc.cursorColumn ?? 1,
      });
    }
  }, []);

  const handleCloseTab = useCallback(
    (e: React.SyntheticEvent, docId: string) => {
      e.stopPropagation();
      const currentDocs = openDocsRef.current;
      if (currentDocs.length <= 1) return;
      const targetDoc = currentDocs.find((d) => d.id === docId);
      if (!targetDoc) return;
      if (targetDoc.isDirty) {
        setUnsavedPrompt({ mode: 'tab', docId });
        return;
      }
      closeTabImmediately(docId);
    },
    [closeTabImmediately]
  );

  // Listen for auto-updater status events from Electron main process
  useEffect(() => {
    if (!isElectron) return;
    let mounted = true;
    void window.electronAPI
      ?.getUpdateState?.()
      .then((state) => {
        if (mounted && state) setUpdateState(state);
      })
      .catch(() => undefined);

    const unsubscribe = window.electronAPI?.onUpdateState?.((state) => {
      if (!mounted || !state) return;
      setUpdateState(state);
      if (state.status === 'downloaded') {
        setDismissedUpdateVersion(null);
      }
    });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [isElectron]);

  const handleCheckForUpdates = useCallback(async () => {
    if (!window.electronAPI?.checkForUpdates) {
      addToast('info', msg.update.unsupportedDev);
      return;
    }
    setDismissedUpdateVersion(null);
    const state = await window.electronAPI.checkForUpdates();
    setUpdateState(state);
    if (state.status === 'not-available') {
      addToast(
        'success',
        formatMessage(msg.update.upToDate, { version: state.currentVersion })
      );
    } else if (state.status === 'unsupported') {
      addToast('info', msg.update.unsupportedDev);
    } else if (state.status === 'error') {
      addToast(
        'error',
        formatMessage(msg.update.checkFailed, {
          error: state.error || 'Unknown error',
        })
      );
    } else if (state.status === 'available' && state.isPortable) {
      addToast(
        'info',
        `${formatMessage(msg.update.available, { version: state.latestVersion || '' })} — ${msg.update.portableHint}`
      );
    }
  }, [
    addToast,
    msg.update.available,
    msg.update.checkFailed,
    msg.update.portableHint,
    msg.update.unsupportedDev,
    msg.update.upToDate,
  ]);

  const handleDownloadUpdate = useCallback(async () => {
    if (!window.electronAPI?.downloadUpdate) return;
    const state = await window.electronAPI.downloadUpdate();
    setUpdateState(state);
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    if (!window.electronAPI?.installUpdate) return;
    const hasDirty = openDocsRef.current.some((d) => d.isDirty);
    if (hasDirty) {
      setUnsavedPrompt({ mode: 'update' });
      return;
    }
    const res = await window.electronAPI.installUpdate();
    if (!res.ok) {
      addToast(
        'error',
        formatMessage(msg.update.checkFailed, {
          error: res.error || 'Install failed',
        })
      );
    }
  }, [addToast, msg.update.checkFailed]);

  const promptDirtyDocs = useMemo(() => {
    if (!unsavedPrompt) return [];
    if (unsavedPrompt.mode === 'tab') {
      return openDocs.filter((d) => d.id === unsavedPrompt.docId && d.isDirty);
    }
    return openDocs.filter((d) => d.isDirty);
  }, [openDocs, unsavedPrompt]);

  const handleUnsavedDiscard = useCallback(() => {
    if (!unsavedPrompt || isSavingPrompt) return;
    const currentPrompt = unsavedPrompt;
    setUnsavedPrompt(null);
    if (currentPrompt.mode === 'tab') {
      closeTabImmediately(currentPrompt.docId);
      return;
    }
    if (currentPrompt.mode === 'update') {
      void window.electronAPI?.installUpdate?.();
      return;
    }
    window.electronAPI?.confirmClose?.();
  }, [closeTabImmediately, isSavingPrompt, unsavedPrompt]);

  const handleUnsavedCancel = useCallback(() => {
    if (isSavingPrompt) return;
    setUnsavedPrompt(null);
  }, [isSavingPrompt]);

  const handleUnsavedSaveAndClose = useCallback(async () => {
    if (!unsavedPrompt || isSavingPrompt) return;
    const currentPrompt = unsavedPrompt;
    const targets =
      currentPrompt.mode === 'tab'
        ? openDocsRef.current.filter(
            (d) => d.id === currentPrompt.docId && d.isDirty
          )
        : openDocsRef.current.filter((d) => d.isDirty);

    setIsSavingPrompt(true);
    try {
      for (const doc of targets) {
        const latestDoc = openDocsRef.current.find((d) => d.id === doc.id) ?? doc;
        if (!latestDoc.isDirty) continue;

        const res = await saveDocument(latestDoc);
        if (res.canceled) {
          return;
        }
        if (!res.ok || !res.document) {
          addToast(
            'error',
            formatMessage(msg.notifications.saveFailed, {
              error: res.error ?? 'Unknown error',
            })
          );
          return;
        }

        const savedDoc = res.document;
        recordRecentFile(savedDoc);

        if (currentPrompt.mode === 'app' || currentPrompt.mode === 'update') {
          setOpenDocs((prev) =>
            prev.map((d) => (d.id === latestDoc.id ? savedDoc : d))
          );
          if (savedDoc.id !== latestDoc.id && activeDocIdRef.current === latestDoc.id) {
            setActiveDocId(savedDoc.id);
          }
        }
      }

      setUnsavedPrompt(null);
      if (currentPrompt.mode === 'tab') {
        closeTabImmediately(currentPrompt.docId);
      } else if (currentPrompt.mode === 'update') {
        void window.electronAPI?.installUpdate?.();
      } else {
        window.electronAPI?.confirmClose?.();
      }
    } catch (err) {
      addToast(
        'error',
        formatMessage(msg.notifications.saveFailed, {
          error: err instanceof Error ? err.message : String(err),
        })
      );
    } finally {
      setIsSavingPrompt(false);
    }
  }, [
    addToast,
    closeTabImmediately,
    isSavingPrompt,
    msg.notifications.saveFailed,
    recordRecentFile,
    unsavedPrompt,
  ]);

  const captureExportBodyHtml = useCallback(async (): Promise<string> => {
    if (viewMode === 'wysiwyg' && typoraEditorRef.current) {
      return typoraEditorRef.current.getExportBodyHtml();
    }
    // Switch momentarily to WYSIWYG so Mermaid SVGs, KaTeX, and Draw canvases render cleanly
    setViewMode('wysiwyg');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 260));
    return typoraEditorRef.current?.getExportBodyHtml() ?? '';
  }, [viewMode]);

  const handleExportHtml = useCallback(async () => {
    if (!activeDoc) return;
    setIsExporting(true);
    try {
      const bodyHtml = await captureExportBodyHtml();
      const res = await exportDocumentAsHtml({
        title: activeDoc.title,
        bodyHtml,
        theme: preferences.theme,
        filePath: activeDoc.path,
      });
      if (res.canceled) return;
      if (res.ok) {
        addToast(
          'success',
          formatMessage(msg.exportModal.exportSuccess, {
            path: res.path ?? `${activeDoc.title}.html`,
          })
        );
        setExportOpen(false);
      } else {
        addToast(
          'error',
          formatMessage(msg.exportModal.exportFailed, {
            error: res.error ?? 'Export failed',
          })
        );
      }
    } finally {
      setIsExporting(false);
    }
  }, [
    activeDoc,
    addToast,
    captureExportBodyHtml,
    msg.exportModal.exportFailed,
    msg.exportModal.exportSuccess,
    preferences.theme,
  ]);

  const handleExportPdf = useCallback(async () => {
    if (!activeDoc) return;
    setIsExporting(true);
    try {
      const bodyHtml = await captureExportBodyHtml();
      const res = await exportDocumentAsPdf({
        title: activeDoc.title,
        bodyHtml,
        theme: preferences.theme,
        filePath: activeDoc.path,
      });
      if (res.canceled) return;
      if (res.ok) {
        addToast(
          'success',
          formatMessage(msg.exportModal.exportSuccess, {
            path: res.path ?? `${activeDoc.title}.pdf`,
          })
        );
        setExportOpen(false);
      } else {
        addToast(
          'error',
          formatMessage(msg.exportModal.exportFailed, {
            error: res.error ?? 'Export failed',
          })
        );
      }
    } finally {
      setIsExporting(false);
    }
  }, [
    activeDoc,
    addToast,
    captureExportBodyHtml,
    msg.exportModal.exportFailed,
    msg.exportModal.exportSuccess,
    preferences.theme,
  ]);

  const handleExportMarkdown = useCallback(async () => {
    if (!activeDoc) return;
    setIsExporting(true);
    try {
      const res = await exportDocumentAsMarkdown(
        activeDoc.title,
        activeDoc.content,
        activeDoc.path
      );
      if (res.canceled) return;
      if (res.ok) {
        addToast(
          'success',
          formatMessage(msg.exportModal.exportSuccess, {
            path: res.path ?? `${activeDoc.title}.md`,
          })
        );
        setExportOpen(false);
      } else {
        addToast(
          'error',
          formatMessage(msg.exportModal.exportFailed, {
            error: res.error ?? 'Export failed',
          })
        );
      }
    } finally {
      setIsExporting(false);
    }
  }, [
    activeDoc,
    addToast,
    msg.exportModal.exportFailed,
    msg.exportModal.exportSuccess,
  ]);

  const handleToggleSourceMode = useCallback(() => {
    const docKey = activeDocIdRef.current || 'default';
    if (viewModeRef.current === 'wysiwyg') {
      const snapshot = typoraEditorRef.current?.getCursorSnapshot() ?? null;
      if (snapshot) {
        cursorRestoreSeqRef.current += 1;
        setSourceCursorRestoreRequest({
          docKey,
          snapshot,
          seq: cursorRestoreSeqRef.current,
        });
        setCursorPos({ line: snapshot.line, column: snapshot.column });
      }
      setViewMode('source');
    } else {
      const snapshot = sourceEditorRef.current?.getCursorSnapshot() ?? null;
      if (snapshot) {
        cursorRestoreSeqRef.current += 1;
        setTyporaCursorRestoreRequest({
          docKey,
          snapshot,
          seq: cursorRestoreSeqRef.current,
        });
        setCursorPos({ line: snapshot.line, column: snapshot.column });
      }
      setViewMode('wysiwyg');
    }
  }, []);

  const insertDiagramIntoActiveEditor = useCallback(
    (language: string, code: string, label?: string) => {
      if (viewMode === 'wysiwyg' && typoraEditorRef.current) {
        typoraEditorRef.current.insertDiagramTemplate(language, code);
      } else if (sourceEditorRef.current) {
        sourceEditorRef.current.insertMarkdownBlock(`\n\`\`\`${language}\n${code}\n\`\`\`\n`);
      }
      if (label) {
        addToast('success', formatMessage(msg.notifications.inserted, { item: label }));
      }
    },
    [addToast, msg.notifications.inserted, viewMode]
  );

  const handleInsertTable = useCallback(
    (rows: number, cols: number) => {
      if (viewMode === 'wysiwyg' && typoraEditorRef.current) {
        typoraEditorRef.current.insertTable(rows, cols);
      } else if (sourceEditorRef.current) {
        sourceEditorRef.current.insertMarkdownBlock(buildMarkdownTable(rows, cols));
      }
    },
    [viewMode]
  );

  const handleSelectHeading = useCallback(
    (item: OutlineItem) => {
      setActiveHeadingId(item.id);
      if (viewMode === 'wysiwyg') {
        typoraEditorRef.current?.scrollToHeading(item.slug || item.id);
      } else {
        sourceEditorRef.current?.scrollToHeading(item.slug || item.id, item.line);
      }
    },
    [viewMode]
  );

  const handleSaveAssetImage = useCallback(
    async (file: File): Promise<string | null> => {
      const res = await saveImageAsset(
        activeDoc?.path ?? null,
        preferences.defaultImageFolder,
        file
      );
      if (res.ok) {
        addToast(
          'success',
          formatMessage(msg.notifications.imageSaved, { path: res.relativePath })
        );
        return res.relativePath;
      }
      addToast(
        'error',
        formatMessage(msg.notifications.saveFailed, {
          error: res.error ?? 'Failed to save image',
        })
      );
      return null;
    },
    [activeDoc?.path, addToast, msg.notifications.imageSaved, msg.notifications.saveFailed, preferences.defaultImageFolder]
  );

  const handleOpenEditorLink = useCallback(
    async (href: string) => {
      const isZh = preferences.language === 'zh-CN';
      try {
        const res = await resolveAndOpenLocalLink(
          href,
          activeDoc?.path ?? null
        );
        if (res.ok && res.kind === 'document' && res.document) {
          const openedDoc = openOrActivateDocument(res.document);
          if (res.fragment) {
            anchorSeqRef.current += 1;
            setScrollToAnchorRequest({
              docKey: openedDoc.id,
              anchor: res.fragment,
              seq: anchorSeqRef.current,
            });
          }
          return;
        }
        if (res.ok && res.kind === 'external') {
          return;
        }
        if (res.reason === 'unsaved-document') {
          addToast(
            'warning',
            isZh
              ? `当前文档尚未保存，无法解析相对路径：${res.targetPath ?? href}`
              : `Save the current document before opening relative link: ${res.targetPath ?? href}`
          );
          return;
        }
        if (res.reason === 'not-found') {
          addToast(
            'warning',
            isZh
              ? `找不到关联文件：${res.targetPath ?? href}`
              : `Target file not found: ${res.targetPath ?? href}`
          );
          return;
        }
        if (res.reason === 'browser-unsupported') {
          addToast(
            'info',
            isZh
              ? `浏览器预览模式下无法直接打开本地路径：${res.targetPath ?? href}`
              : `Cannot open disk path directly in browser mode: ${res.targetPath ?? href}`
          );
          return;
        }
        addToast(
          'error',
          formatMessage(msg.notifications.loadError, {
            error: res.error ?? href,
          })
        );
      } catch (err) {
        addToast(
          'error',
          formatMessage(msg.notifications.loadError, {
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    },
    [
      activeDoc?.path,
      addToast,
      msg.notifications.loadError,
      openOrActivateDocument,
      preferences.language,
    ]
  );

  const handleMenuAction = useCallback(
    (action: MenuAction, payload?: unknown) => {
      if (typeof action === 'string' && action.startsWith('theme:')) {
        const themeId = action.slice('theme:'.length) as ThemeId;
        if (THEME_OPTIONS.some((t) => t.id === themeId)) {
          updatePreferences({ theme: themeId });
        }
        return;
      }

      switch (action) {
        case 'new-file':
          handleNewDocument();
          break;
        case 'open-file':
          void handleOpenFile();
          break;
        case 'open-folder':
          void handleOpenFolder();
          break;
        case 'open-recent-file':
          if (payload && typeof payload === 'object') {
            void handleOpenRecentFile(payload as RecentFileEntry);
          }
          break;
        case 'clear-recent-files':
          clearRecentFiles();
          break;
        case 'save':
          void handleSave(false);
          break;
        case 'save-as':
          void handleSaveAs();
          break;
        case 'open-export':
          setExportOpen(true);
          break;
        case 'export-html':
          void handleExportHtml();
          break;
        case 'export-pdf':
          void handleExportPdf();
          break;
        case 'export-markdown':
          void handleExportMarkdown();
          break;
        case 'preferences':
          setPreferencesOpen(true);
          break;
        case 'about':
          setAboutOpen(true);
          break;
        case 'check-updates':
          void handleCheckForUpdates();
          break;
        case 'diagram-gallery':
          setDiagramGalleryOpen(true);
          break;
        case 'insert-table':
          setInsertTableOpen(true);
          break;
        case 'insert-diagram':
          insertDiagramIntoActiveEditor(
            'mermaid',
            'flowchart TD\n    A[Start] --> B{Condition}\n    B -->|Yes| C[Process]\n    B -->|No| D[End]',
            msg.menu.items.insertMermaid
          );
          break;
        case 'insert-draw':
          insertDiagramIntoActiveEditor(
            'draw',
            JSON.stringify(getDefaultStarterDrawScene(), null, 2),
            msg.menu.items.insertDraw
          );
          break;
        case 'insert-diagram-preset': {
          const presetId = typeof payload === 'string' ? payload : '';
          const tpl =
            getDiagramTemplateById(presetId) ??
            DIAGRAM_TEMPLATES.find((t) => t.diagramType === presetId || t.id === presetId);
          if (tpl) {
            insertDiagramIntoActiveEditor(tpl.language, tpl.code, tpl.title[preferences.language]);
          }
          break;
        }
        case 'toggle-sidebar':
        case 'toggle-outline':
          setSidebarOpen((prev) =>
            action === 'toggle-outline' ? true : !prev
          );
          break;
        case 'toggle-source':
          handleToggleSourceMode();
          break;
        case 'toggle-focus-mode':
          updatePreferences({ focusMode: !preferences.focusMode });
          break;
        case 'toggle-typewriter-mode':
          updatePreferences({ typewriterMode: !preferences.typewriterMode });
          break;
        case 'zoom-in':
          updatePreferences({ fontSize: Math.min(24, preferences.fontSize + 1) });
          break;
        case 'zoom-out':
          updatePreferences({ fontSize: Math.max(12, preferences.fontSize - 1) });
          break;
        case 'zoom-reset':
          updatePreferences({ fontSize: DEFAULT_PREFERENCES.fontSize });
          break;
        case 'find':
          setFindState((prev) => ({ ...prev, isOpen: true, showReplace: false }));
          setFindFocusTrigger((n) => n + 1);
          break;
        case 'replace':
          setFindState((prev) => ({ ...prev, isOpen: true, showReplace: true }));
          setFindFocusTrigger((n) => n + 1);
          break;
        default:
          if (viewMode === 'wysiwyg') {
            typoraEditorRef.current?.applyMenuAction(action, payload);
          } else {
            sourceEditorRef.current?.applyMenuAction?.(action, payload);
          }
          break;
      }
    },
    [
      clearRecentFiles,
      handleCheckForUpdates,
      handleExportHtml,
      handleExportMarkdown,
      handleExportPdf,
      handleNewDocument,
      handleOpenFile,
      handleOpenFolder,
      handleOpenRecentFile,
      handleSave,
      handleSaveAs,
      handleToggleSourceMode,
      insertDiagramIntoActiveEditor,
      msg.menu.items.insertDraw,
      msg.menu.items.insertMermaid,
      preferences.focusMode,
      preferences.fontSize,
      preferences.language,
      preferences.typewriterMode,
      updatePreferences,
      viewMode,
    ]
  );

  // Keep latest menu action handler ref for Electron IPC menu events
  const menuActionRef = useRef(handleMenuAction);
  menuActionRef.current = handleMenuAction;

  useEffect(() => {
    if (!window.electronAPI?.onMenuAction) return;
    const unsubscribe = window.electronAPI.onMenuAction((action, payload) => {
      menuActionRef.current(action, payload);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F8') {
        e.preventDefault();
        menuActionRef.current('toggle-focus-mode');
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        menuActionRef.current('toggle-typewriter-mode');
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;

      const key = e.key.toLowerCase();

      if (key === 's') {
        e.preventDefault();
        menuActionRef.current(e.shiftKey ? 'save-as' : 'save');
      } else if (key === 'o') {
        e.preventDefault();
        menuActionRef.current(e.shiftKey ? 'open-folder' : 'open-file');
      } else if (key === 'n' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('new-file');
      } else if (key === '/' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('toggle-source');
      } else if (key === 'f' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('find');
      } else if (key === 'h' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('replace');
      } else if (key === ',' && !e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('preferences');
      } else if (key === 'l' && e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('toggle-sidebar');
      } else if (key === 'd' && e.shiftKey) {
        e.preventDefault();
        menuActionRef.current('diagram-gallery');
      } else if (
        key === '=' ||
        key === '+' ||
        e.code === 'Equal' ||
        e.code === 'NumpadAdd'
      ) {
        e.preventDefault();
        menuActionRef.current('zoom-in');
      } else if (
        key === '-' ||
        key === '_' ||
        e.code === 'Minus' ||
        e.code === 'NumpadSubtract'
      ) {
        e.preventDefault();
        menuActionRef.current('zoom-out');
      } else if (
        e.shiftKey &&
        (key === '0' || key === ')' || e.code === 'Digit0' || e.code === 'Numpad0')
      ) {
        e.preventDefault();
        menuActionRef.current('zoom-reset');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleFindNext = useCallback(() => {
    if (viewMode === 'wysiwyg') {
      typoraEditorRef.current?.findNext?.();
    } else {
      sourceEditorRef.current?.findNext();
    }
  }, [viewMode]);

  const handleFindPrevious = useCallback(() => {
    if (viewMode === 'wysiwyg') {
      typoraEditorRef.current?.findPrevious?.();
    } else {
      sourceEditorRef.current?.findPrevious();
    }
  }, [viewMode]);

  const handleReplace = useCallback(() => {
    if (viewMode === 'wysiwyg') {
      typoraEditorRef.current?.replaceCurrent?.();
    } else {
      sourceEditorRef.current?.replaceCurrent();
    }
  }, [viewMode]);

  const handleReplaceAll = useCallback(() => {
    if (viewMode === 'wysiwyg') {
      typoraEditorRef.current?.replaceAll?.();
    } else {
      sourceEditorRef.current?.replaceAll();
    }
  }, [viewMode]);

  const handleFindMatchesChange = useCallback((total: number, current: number) => {
    setFindState((prev) => {
      if (prev.totalMatches === total && prev.currentMatch === current) {
        return prev;
      }
      return { ...prev, totalMatches: total, currentMatch: current };
    });
  }, []);

  const handleCursorChange = useCallback((line: number, column: number) => {
    setCursorPos({ line, column });
  }, []);

  const handleWindowDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleWindowDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      if (e.defaultPrevented) return;
      const droppedFiles = e.dataTransfer?.files;
      if (!droppedFiles || droppedFiles.length === 0) return;

      const files = Array.from(droppedFiles);
      const markdownFiles = files.filter((file) =>
        isSupportedMarkdownFilename(file.name)
      );

      if (markdownFiles.length === 0 && isElectron) {
        const firstFile = files[0];
        const diskPath =
          window.electronAPI?.getPathForFile?.(firstFile) ||
          (firstFile as File & { path?: string }).path ||
          '';
        if (diskPath) {
          e.preventDefault();
          e.stopPropagation();
          await openTargetPathFromOS(diskPath);
        }
        return;
      }

      if (markdownFiles.length === 0) return;
      e.preventDefault();
      e.stopPropagation();

      for (const file of markdownFiles) {
        const diskPath = isElectron
          ? window.electronAPI?.getPathForFile?.(file) ||
            (file as File & { path?: string }).path ||
            ''
          : '';
        if (diskPath) {
          const opened = await openTargetPathFromOS(diskPath);
          if (opened) continue;
        }
        const imported = await importBrowserFileToWorkspace(file);
        if (imported) {
          openOrActivateDocument(imported);
        }
      }
    },
    [isElectron, openOrActivateDocument, openTargetPathFromOS]
  );

  return (
    <div
      className="app-shell"
      data-theme={preferences.theme}
      data-testid="app-shell"
      onDragOver={handleWindowDragOver}
      onDrop={(e) => void handleWindowDrop(e)}
    >
      <MenuBar
        language={preferences.language}
        docTitle={activeDoc?.title ?? msg.app.untitled}
        isDirty={Boolean(activeDoc?.isDirty)}
        isSample={Boolean(activeDoc?.isSample)}
        viewMode={viewMode}
        sidebarOpen={sidebarOpen}
        recentFiles={recentFiles}
        activeFilePath={activeDoc?.path ?? null}
        preferences={preferences}
        onAction={handleMenuAction}
      />

      <div className="app-body">
        <Sidebar
          isOpen={sidebarOpen}
          language={preferences.language}
          outline={outline}
          activeHeadingId={activeHeadingId}
          onCollapse={() => setSidebarOpen(false)}
          onSelectHeading={handleSelectHeading}
        />

        <main className="editor-workspace">
          {openDocs.length > 1 ? (
            <div className="editor-tabs" role="tablist" data-testid="editor-tabs">
              {openDocs.map((doc) => {
                const isActive = doc.id === activeDoc?.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`editor-tab${isActive ? ' active' : ''}`}
                    onClick={() => {
                      setActiveDocId(doc.id);
                      setStats(computeDocumentStats(doc.content));
                      setOutline(extractOutlineFromMarkdown(doc.content));
                    }}
                    onAuxClick={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        handleCloseTab(e, doc.id);
                      }
                    }}
                  >
                    <span className="editor-tab-title">{doc.title}</span>
                    {doc.isDirty ? <span className="file-tree-dirty" /> : null}
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label="Close tab"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        opacity: 0.65,
                        marginLeft: 2,
                      }}
                      onClick={(e) => handleCloseTab(e, doc.id)}
                    >
                      <X size={12} />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <FindReplaceBar
            findState={findState}
            language={preferences.language}
            focusTrigger={findFocusTrigger}
            onChange={(patch) => setFindState((prev) => ({ ...prev, ...patch }))}
            onNext={handleFindNext}
            onPrevious={handleFindPrevious}
            onReplace={handleReplace}
            onReplaceAll={handleReplaceAll}
            onClose={() => setFindState((prev) => ({ ...prev, isOpen: false }))}
          />

          <div
            style={{
              flex: '1 1 auto',
              minHeight: 0,
              display: viewMode === 'wysiwyg' ? 'flex' : 'none',
              flexDirection: 'column',
            }}
          >
            <TyporaEditor
              ref={typoraEditorRef}
              markdown={activeDoc?.content ?? ''}
              docKey={activeDoc?.id ?? 'default'}
              documentPath={activeDoc?.path ?? null}
              isVisible={viewMode === 'wysiwyg'}
              preferences={preferences}
              onChange={handleDocumentContentChange}
              onStatsChange={viewMode === 'wysiwyg' ? setStats : undefined}
              onOutlineChange={viewMode === 'wysiwyg' ? setOutline : undefined}
              onCursorChange={viewMode === 'wysiwyg' ? handleCursorChange : undefined}
              onOpenDiagramGallery={() => setDiagramGalleryOpen(true)}
              onSaveAssetImage={handleSaveAssetImage}
              onOpenLink={handleOpenEditorLink}
              onNotify={addToast}
              scrollToAnchorRequest={scrollToAnchorRequest}
              restoreCursorRequest={typoraCursorRestoreRequest}
              findState={viewMode === 'wysiwyg' ? findState : undefined}
              onFindMatchesChange={
                viewMode === 'wysiwyg' ? handleFindMatchesChange : undefined
              }
            />
          </div>

          {viewMode === 'source' ? (
            <SourceEditor
              ref={sourceEditorRef}
              markdown={activeDoc?.content ?? ''}
              docKey={activeDoc?.id ?? 'default'}
              preferences={preferences}
              restoreCursorRequest={sourceCursorRestoreRequest}
              onChange={handleDocumentContentChange}
              onStatsChange={setStats}
              onOutlineChange={setOutline}
              onCursorChange={handleCursorChange}
              findState={findState}
              onFindMatchesChange={handleFindMatchesChange}
            />
          ) : null}
        </main>
      </div>

      <StatusBar
        language={preferences.language}
        sidebarOpen={sidebarOpen}
        viewMode={viewMode}
        preferences={preferences}
        stats={stats}
        isDirty={Boolean(activeDoc?.isDirty)}
        cursorLine={cursorPos.line}
        cursorColumn={cursorPos.column}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        onToggleSourceMode={handleToggleSourceMode}
        onToggleFocusMode={() =>
          updatePreferences({ focusMode: !preferences.focusMode })
        }
        onToggleTypewriterMode={() =>
          updatePreferences({ typewriterMode: !preferences.typewriterMode })
        }
        onSelectTheme={(theme) => updatePreferences({ theme })}
      />

      <DiagramGalleryModal
        isOpen={diagramGalleryOpen}
        languageCode={preferences.language}
        isDarkTheme={isDarkTheme}
        onClose={() => setDiagramGalleryOpen(false)}
        onInsertTemplate={(template) =>
          insertDiagramIntoActiveEditor(
            template.language,
            template.code,
            template.title[preferences.language]
          )
        }
      />

      <PreferencesModal
        isOpen={preferencesOpen}
        preferences={preferences}
        onUpdate={updatePreferences}
        onReset={resetPreferences}
        onClose={() => setPreferencesOpen(false)}
      />

      <ExportModal
        isOpen={exportOpen}
        language={preferences.language}
        docTitle={activeDoc?.title ?? msg.app.untitled}
        theme={preferences.theme}
        stats={stats}
        isElectron={isElectron}
        isExporting={isExporting}
        onExportHtml={handleExportHtml}
        onExportPdf={handleExportPdf}
        onExportMarkdown={handleExportMarkdown}
        onClose={() => setExportOpen(false)}
      />

      <QuickInsertTableModal
        isOpen={insertTableOpen}
        language={preferences.language}
        onInsert={handleInsertTable}
        onClose={() => setInsertTableOpen(false)}
      />

      <AboutModal
        isOpen={aboutOpen}
        language={preferences.language}
        appInfo={appInfo}
        updateState={updateState}
        onCheckForUpdates={() => void handleCheckForUpdates()}
        onInstallUpdate={() => void handleInstallUpdate()}
        onDownloadUpdate={() => void handleDownloadUpdate()}
        onClose={() => setAboutOpen(false)}
      />

      <UnsavedChangesModal
        isOpen={Boolean(unsavedPrompt && promptDirtyDocs.length > 0)}
        mode={unsavedPrompt?.mode ?? 'app'}
        language={preferences.language}
        dirtyDocs={promptDirtyDocs}
        isSaving={isSavingPrompt}
        onSaveAndClose={() => void handleUnsavedSaveAndClose()}
        onDiscard={handleUnsavedDiscard}
        onCancel={handleUnsavedCancel}
      />

      {updateState &&
      (updateState.status === 'downloaded' ||
        updateState.status === 'downloading' ||
        (updateState.status === 'available' && updateState.isPortable)) &&
      dismissedUpdateVersion !== (updateState.latestVersion || '__active__') ? (
        <div
          className="update-banner"
          role="status"
          data-testid="update-banner"
        >
          <div className="update-banner-title">
            {updateState.status === 'downloading'
              ? formatMessage(msg.update.downloading, {
                  version: updateState.latestVersion || '',
                  percent: updateState.downloadPercent ?? 0,
                })
              : updateState.status === 'downloaded'
                ? formatMessage(msg.update.readyTitle, {
                    version: updateState.latestVersion || '',
                  })
                : formatMessage(msg.update.available, {
                    version: updateState.latestVersion || '',
                  })}
          </div>
          {updateState.status === 'downloading' ? (
            <div className="update-banner-progress">
              <div
                className="update-banner-progress-bar"
                style={{ width: `${updateState.downloadPercent ?? 0}%` }}
              />
            </div>
          ) : (
            <>
              <div className="update-banner-desc">
                {updateState.status === 'downloaded'
                  ? msg.update.readyDesc
                  : msg.update.portableHint}
              </div>
              <div className="update-banner-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() =>
                    setDismissedUpdateVersion(
                      updateState.latestVersion || '__active__'
                    )
                  }
                >
                  {msg.update.laterBtn}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  data-testid="update-banner-primary-btn"
                  onClick={() =>
                    void (updateState.status === 'downloaded'
                      ? handleInstallUpdate()
                      : handleDownloadUpdate())
                  }
                >
                  {updateState.status === 'downloaded'
                    ? msg.update.restartBtn
                    : msg.update.downloadBtn}
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
