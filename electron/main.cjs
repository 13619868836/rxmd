'use strict';

const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  nativeImage,
  protocol,
  screen,
  shell,
} = require('electron');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

const MENU_ACTION_CHANNEL = 'typora:menu-action';
const OPEN_PATH_CHANNEL = 'typora:open-path';
const REQUEST_WINDOW_CLOSE_CHANNEL = 'typora:request-window-close';
const UPDATE_STATE_CHANNEL = 'typora:update-state';
const MEDIA_PREVIEW_DATA_CHANNEL = 'typora:media-preview-data';
const MEDIA_PREVIEW_READY_CHANNEL = 'typora:media-preview-ready';
const DEFAULT_DEV_SERVER_URL = 'http://localhost:5173';
const GITHUB_REPO_RELEASES_URL = 'https://github.com/13619868836/rxmd/releases';
const GITHUB_LATEST_RELEASE_URL = `${GITHUB_REPO_RELEASES_URL}/latest`;
const ALLOWED_TEXT_EXTENSIONS = new Set(['.md', '.markdown', '.txt', '.mdx']);
const MAX_TREE_DEPTH = 8;
const IMAGE_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'typora-local',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
]);

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {BrowserWindow | null} */
let mediaPreviewWindow = null;
/** @type {Record<string, unknown> | null} */
let latestMediaPreviewPayload = null;
let mediaPreviewReady = false;
/** @type {string | null} */
let pendingLaunchPath = null;
let rendererConsumedLaunchPath = false;
let hasUnsavedChanges = false;
let forceClosing = false;
let updaterInitialized = false;
let updaterCheckPromise = null;
let silentUpdateCheck = false;
/** @type {import('electron-updater').AppUpdater | null} */
let cachedAutoUpdater = null;
const isPortableBuild = Boolean(
  process.platform === 'win32' &&
    app.isPackaged &&
    process.env.PORTABLE_EXECUTABLE_FILE
);
/** @type {Record<string, unknown>} */
let currentUpdateState = {
  status: 'idle',
  currentVersion: app.getVersion() || '1.0.0',
  isPortable: isPortableBuild,
};

function getReleaseUrlForVersion(version) {
  const cleaned = typeof version === 'string' ? version.trim().replace(/^v/i, '') : '';
  if (!cleaned) return GITHUB_LATEST_RELEASE_URL;
  return `${GITHUB_REPO_RELEASES_URL}/tag/v${encodeURIComponent(cleaned)}`;
}

function normalizeReleaseNotes(notes) {
  if (!notes) return '';
  if (typeof notes === 'string') {
    return notes.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (Array.isArray(notes)) {
    return notes
      .map((item) =>
        item && typeof item.note === 'string'
          ? item.note.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
          : ''
      )
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function broadcastUpdateState(patch) {
  currentUpdateState = {
    ...currentUpdateState,
    ...patch,
    currentVersion: app.getVersion() || '1.0.0',
    isPortable: isPortableBuild,
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(UPDATE_STATE_CHANNEL, currentUpdateState);
  }
  return currentUpdateState;
}

function getAutoUpdater() {
  if (cachedAutoUpdater) return cachedAutoUpdater;
  const { autoUpdater } = require('electron-updater');
  cachedAutoUpdater = autoUpdater;
  return cachedAutoUpdater;
}

function initAutoUpdater() {
  if (updaterInitialized || !app.isPackaged) {
    return;
  }
  updaterInitialized = true;

  let autoUpdater;
  try {
    autoUpdater = getAutoUpdater();
  } catch (error) {
    broadcastUpdateState({
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  autoUpdater.autoDownload = !isPortableBuild;
  autoUpdater.autoInstallOnAppQuit = !isPortableBuild;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => {
    broadcastUpdateState({
      status: 'checking',
      error: undefined,
      checkedAt: Date.now(),
    });
  });

  autoUpdater.on('update-available', (info) => {
    broadcastUpdateState({
      status: 'available',
      latestVersion: info?.version || '',
      releaseName: info?.releaseName || '',
      releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
      releaseUrl: getReleaseUrlForVersion(info?.version),
      downloadPercent: 0,
      error: undefined,
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    broadcastUpdateState({
      status: 'not-available',
      latestVersion: info?.version || app.getVersion() || '1.0.0',
      error: undefined,
      checkedAt: Date.now(),
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    broadcastUpdateState({
      status: 'downloading',
      downloadPercent: Math.max(0, Math.min(100, Math.round(progress?.percent || 0))),
      bytesPerSecond: progress?.bytesPerSecond || 0,
      transferred: progress?.transferred || 0,
      total: progress?.total || 0,
      error: undefined,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    broadcastUpdateState({
      status: 'downloaded',
      latestVersion: info?.version || currentUpdateState.latestVersion || '',
      releaseName: info?.releaseName || currentUpdateState.releaseName || '',
      releaseNotes:
        normalizeReleaseNotes(info?.releaseNotes) ||
        currentUpdateState.releaseNotes ||
        '',
      releaseUrl: getReleaseUrlForVersion(
        info?.version || currentUpdateState.latestVersion
      ),
      downloadPercent: 100,
      error: undefined,
    });
  });

  autoUpdater.on('error', (err) => {
    if (silentUpdateCheck) {
      broadcastUpdateState({
        status: 'idle',
        error: undefined,
      });
      return;
    }
    broadcastUpdateState({
      status: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  });
}

async function runUpdateCheck({ silent = false } = {}) {
  if (!app.isPackaged) {
    return broadcastUpdateState({
      status: 'unsupported',
      error: 'dev-mode',
      checkedAt: Date.now(),
    });
  }

  initAutoUpdater();
  if (updaterCheckPromise) {
    if (!silent) {
      silentUpdateCheck = false;
    }
    return updaterCheckPromise;
  }

  silentUpdateCheck = Boolean(silent);
  updaterCheckPromise = (async () => {
    try {
      const autoUpdater = getAutoUpdater();
      await autoUpdater.checkForUpdates();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!silentUpdateCheck) {
        broadcastUpdateState({ status: 'error', error: message });
      } else {
        broadcastUpdateState({ status: 'idle', error: undefined });
      }
    } finally {
      silentUpdateCheck = false;
      updaterCheckPromise = null;
    }
    return currentUpdateState;
  })();

  return updaterCheckPromise;
}

function isOpenablePathCandidate(rawArg) {
  if (!rawArg || typeof rawArg !== 'string') return false;
  const trimmed = rawArg.trim();
  if (!trimmed || trimmed.startsWith('-')) return false;
  // Ignore non-file URI schemes such as devtools:// or http://
  if (
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) &&
    !trimmed.startsWith('file://') &&
    !/^[a-zA-Z]:[\\/]/.test(trimmed)
  ) {
    return false;
  }
  return true;
}

function resolveExistingOpenTarget(rawPath, cwd = process.cwd()) {
  if (!isOpenablePathCandidate(rawPath)) return null;
  let candidate = rawPath.trim();
  if (candidate.startsWith('file://')) {
    try {
      candidate = decodeURIComponent(new URL(candidate).pathname);
      if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(candidate)) {
        candidate = candidate.slice(1);
      }
    } catch {
      return null;
    }
  }

  const resolved = path.isAbsolute(candidate)
    ? path.resolve(candidate)
    : path.resolve(cwd, candidate);

  try {
    const stats = fs.statSync(resolved);
    if (stats.isFile()) {
      const ext = path.extname(resolved).toLowerCase();
      return ALLOWED_TEXT_EXTENSIONS.has(ext) ? resolved : null;
    }
    if (stats.isDirectory()) {
      return resolved;
    }
  } catch {
    // Ignore missing or inaccessible paths
  }
  return null;
}

function resolveLaunchTargetFromArgv(argv, cwd = process.cwd()) {
  if (!Array.isArray(argv)) return null;
  const startIndex = app.isPackaged ? 1 : 2;
  const appPath = path.resolve(app.getAppPath());
  const mainScriptPath = path.resolve(__filename);

  for (let i = startIndex; i < argv.length; i += 1) {
    const candidate = resolveExistingOpenTarget(argv[i], cwd);
    if (!candidate) continue;
    if (!app.isPackaged && (candidate === appPath || candidate === mainScriptPath)) {
      continue;
    }
    return candidate;
  }
  return null;
}

function resolveWindowIcon() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(process.resourcesPath || '', 'build', 'icon.png'),
    path.join(process.resourcesPath || '', 'build', 'icon.ico'),
  ];
  for (const iconPath of candidates) {
    if (!iconPath) continue;
    try {
      if (fs.existsSync(iconPath)) {
        const img = nativeImage.createFromPath(iconPath);
        if (!img.isEmpty()) {
          return img;
        }
        return iconPath;
      }
    } catch {
      // Try next icon candidate
    }
  }
  return undefined;
}

function focusMainWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    mainWindow.focus();
  } else if (app.isReady()) {
    createMainWindow();
  }
}

function enqueueOrDispatchOpenPath(targetPath) {
  if (!targetPath) return;
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    rendererConsumedLaunchPath &&
    !mainWindow.webContents.isLoading()
  ) {
    mainWindow.webContents.send(OPEN_PATH_CHANNEL, targetPath);
    focusMainWindow();
    return;
  }
  pendingLaunchPath = targetPath;
  if (app.isReady()) {
    focusMainWindow();
  }
}

function getUnsavedAssetsDir() {
  return path.join(app.getPath('userData'), 'unsaved-assets');
}

function getImageMimeType(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  return IMAGE_MIME_TYPES[ext] || 'application/octet-stream';
}

function safeDecodeUriComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function stripFileScheme(rawValue) {
  let value = String(rawValue || '').trim();
  if (!value) return '';
  if (value.startsWith('<') && value.endsWith('>') && value.length > 2) {
    value = value.slice(1, -1).trim();
  }
  if (/^file:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      value = safeDecodeUriComponent(parsed.pathname || '');
      if (parsed.hostname && parsed.hostname !== 'localhost') {
        value = `//${parsed.hostname}${value}`;
      } else if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(value)) {
        value = value.slice(1);
      }
    } catch {
      value = value.replace(/^file:\/\//i, '');
      if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(value)) {
        value = value.slice(1);
      }
    }
  } else if (process.platform === 'win32' && /^\/[A-Za-z]:[\\/]/.test(value)) {
    value = value.slice(1);
  }
  return value;
}

function isAbsoluteLocalPath(targetPath) {
  return (
    /^[A-Za-z]:[\\/]/.test(targetPath) ||
    /^\\\\/.test(targetPath) ||
    /^\/\//.test(targetPath) ||
    targetPath.startsWith('/')
  );
}

async function statIfFile(filePath) {
  try {
    const stats = await fs.promises.stat(filePath);
    return stats.isFile() ? filePath : null;
  } catch {
    return null;
  }
}

async function resolveTyporaLocalBaseDir(rawBase) {
  const cleaned = stripFileScheme(rawBase);
  if (
    !cleaned ||
    /^(virtual|samples):/i.test(cleaned) ||
    /^samples[\\/]/i.test(cleaned)
  ) {
    return getUnsavedAssetsDir();
  }

  const candidates = [cleaned];
  const decoded = safeDecodeUriComponent(cleaned);
  if (decoded !== cleaned) {
    candidates.push(decoded);
  }

  for (const candidate of candidates) {
    try {
      const resolved = path.resolve(candidate);
      const stats = await fs.promises.stat(resolved);
      if (stats.isDirectory()) {
        return resolved;
      }
      if (stats.isFile()) {
        return path.dirname(resolved);
      }
    } catch {
      // Try next base candidate
    }
  }

  if (isAbsoluteLocalPath(cleaned)) {
    return path.dirname(path.resolve(cleaned));
  }

  return getUnsavedAssetsDir();
}

async function resolveTyporaLocalFile(requestUrl) {
  let parsed;
  try {
    parsed = new URL(requestUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'typora-local:') {
    return null;
  }

  const rawSrc = parsed.searchParams.get('src') || '';
  const rawBase = parsed.searchParams.get('base') || '';
  const cleanSrc = stripFileScheme(rawSrc);
  if (!cleanSrc) {
    return null;
  }

  const srcCandidates = [cleanSrc];
  const decodedSrc = safeDecodeUriComponent(cleanSrc);
  if (decodedSrc !== cleanSrc) {
    srcCandidates.push(decodedSrc);
  }
  const withoutSuffix = cleanSrc.split(/[?#]/)[0];
  if (withoutSuffix && withoutSuffix !== cleanSrc) {
    srcCandidates.push(withoutSuffix);
    const decodedWithoutSuffix = safeDecodeUriComponent(withoutSuffix);
    if (decodedWithoutSuffix !== withoutSuffix) {
      srcCandidates.push(decodedWithoutSuffix);
    }
  }

  let baseDir = null;
  for (const candidate of srcCandidates) {
    let resolvedTarget;
    if (isAbsoluteLocalPath(candidate)) {
      resolvedTarget = path.resolve(candidate);
    } else {
      if (baseDir === null) {
        baseDir = await resolveTyporaLocalBaseDir(rawBase);
      }
      resolvedTarget = path.resolve(baseDir, candidate);
    }

    const existing = await statIfFile(resolvedTarget);
    if (existing) {
      return existing;
    }
  }

  return null;
}

function registerTyporaLocalProtocol() {
  protocol.handle('typora-local', async (request) => {
    try {
      const targetFile = await resolveTyporaLocalFile(request.url);
      if (!targetFile) {
        return new Response('Not Found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
      const data = await fs.promises.readFile(targetFile);
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': getImageMimeType(targetFile),
          'Cache-Control': 'no-cache',
        },
      });
    } catch {
      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  });
}

async function inlineTyporaLocalImages(html) {
  const source = String(html ?? '');
  if (!source.includes('typora-local://')) {
    return source;
  }

  const matches = Array.from(source.matchAll(/typora-local:\/\/[^\s"'<>)]+/g));
  if (matches.length === 0) {
    return source;
  }

  const replacements = new Map();
  for (const match of matches) {
    const rawToken = match[0];
    if (replacements.has(rawToken)) {
      continue;
    }
    const unescapedUrl = rawToken
      .replace(/&amp;/gi, '&')
      .replace(/&#38;/g, '&')
      .replace(/&#x26;/gi, '&');
    const filePath = await resolveTyporaLocalFile(unescapedUrl);
    if (!filePath) {
      continue;
    }
    try {
      const buf = await fs.promises.readFile(filePath);
      const mime = getImageMimeType(filePath);
      replacements.set(rawToken, `data:${mime};base64,${buf.toString('base64')}`);
    } catch {
      // Leave unresolved token untouched if file read fails
    }
  }

  if (replacements.size === 0) {
    return source;
  }

  return source.replace(/typora-local:\/\/[^\s"'<>)]+/g, (token) => {
    return replacements.get(token) || token;
  });
}

function getDialogWindow(event) {
  if (event && event.sender) {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (owner && !owner.isDestroyed()) {
      return owner;
    }
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }
  return BrowserWindow.getFocusedWindow() || undefined;
}

function sanitizeFilename(name, fallback = 'Untitled') {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\.+$/g, '')
    .trim();
  return cleaned || fallback;
}

function stripMarkdownExt(name) {
  return String(name || '').replace(/\.(md|markdown|mdx|txt)$/i, '');
}

function ensureSafeEntryName(rawName) {
  const cleaned = String(rawName || '').trim();
  if (
    !cleaned ||
    cleaned === '.' ||
    cleaned === '..' ||
    cleaned.includes('/') ||
    cleaned.includes('\\') ||
    /[<>:"/\\|?*\x00-\x1f]/.test(cleaned)
  ) {
    return null;
  }
  return cleaned;
}

function sortFileNodes(nodes) {
  return nodes.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    return a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

async function buildDirectoryTree(dirPath, depth = 0, visitedDirs = new Set()) {
  if (!dirPath || depth > MAX_TREE_DEPTH) {
    return [];
  }

  let realDir = dirPath;
  try {
    realDir = await fs.promises.realpath(dirPath);
  } catch {
    return [];
  }

  if (visitedDirs.has(realDir)) {
    return [];
  }
  visitedDirs.add(realDir);

  let entries;
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const nodes = [];
  for (const entry of entries) {
    const name = entry.name;
    // Filter hidden files/dirs and node_modules
    if (!name || name.startsWith('.') || name === 'node_modules') {
      continue;
    }

    const fullPath = path.join(dirPath, name);
    let stats;
    try {
      stats = await fs.promises.stat(fullPath);
    } catch {
      continue;
    }

    const isDirectory = stats.isDirectory();
    if (isDirectory) {
      const children =
        depth < MAX_TREE_DEPTH
          ? await buildDirectoryTree(fullPath, depth + 1, new Set(visitedDirs))
          : [];
      nodes.push({
        id: fullPath,
        name,
        path: fullPath,
        isDirectory: true,
        children,
        modifiedAt: stats.mtimeMs,
        size: 0,
        isSample: false,
      });
    } else if (stats.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (!ALLOWED_TEXT_EXTENSIONS.has(ext)) {
        continue;
      }
      nodes.push({
        id: fullPath,
        name,
        path: fullPath,
        isDirectory: false,
        extension: ext.slice(1),
        modifiedAt: stats.mtimeMs,
        size: stats.size,
        isSample: false,
      });
    }
  }

  return sortFileNodes(nodes);
}

function dispatchMenuAction(action, payload) {
  const target =
    (mainWindow && !mainWindow.isDestroyed() && mainWindow) ||
    BrowserWindow.getFocusedWindow() ||
    BrowserWindow.getAllWindows()[0];

  if (target && !target.isDestroyed()) {
    target.webContents.send(MENU_ACTION_CHANNEL, action, payload);
  }
}

function buildApplicationMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }

  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    {
      label: app.name || 'Rxmd',
      submenu: [
        {
          label: 'About Rxmd',
          click: () => dispatchMenuAction('about'),
        },
        {
          label: 'Check for Updates...',
          click: () => dispatchMenuAction('check-updates'),
        },
        { type: 'separator' },
        {
          label: 'Preferences...',
          accelerator: 'CmdOrCtrl+,',
          click: () => dispatchMenuAction('preferences'),
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        {
          label: 'New File',
          accelerator: 'CmdOrCtrl+N',
          click: () => dispatchMenuAction('new-file'),
        },
        {
          label: 'Open File...',
          accelerator: 'CmdOrCtrl+O',
          click: () => dispatchMenuAction('open-file'),
        },
        {
          label: 'Open Folder...',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => dispatchMenuAction('open-folder'),
        },
        { type: 'separator' },
        {
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => dispatchMenuAction('save'),
        },
        {
          label: 'Save As...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => dispatchMenuAction('save-as'),
        },
        { type: 'separator' },
        {
          label: 'Export',
          submenu: [
            {
              label: 'Export as HTML...',
              click: () => dispatchMenuAction('export-html'),
            },
            {
              label: 'Export as PDF...',
              click: () => dispatchMenuAction('export-pdf'),
            },
            {
              label: 'Export Markdown (.md)...',
              click: () => dispatchMenuAction('export-markdown'),
            },
          ],
        },
        { type: 'separator' },
        {
          label: 'Preferences...',
          accelerator: 'CmdOrCtrl+,',
          click: () => dispatchMenuAction('preferences'),
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', role: 'undo' },
        { label: 'Redo', role: 'redo' },
        { type: 'separator' },
        { label: 'Cut', role: 'cut' },
        { label: 'Copy', role: 'copy' },
        { label: 'Paste', role: 'paste' },
        {
          label: 'Copy as Markdown',
          click: () => dispatchMenuAction('copy-as-markdown'),
        },
        {
          label: 'Paste as Plain Text',
          click: () => dispatchMenuAction('paste-as-plain-text'),
        },
        { label: 'Select All', role: 'selectAll' },
        { type: 'separator' },
        {
          label: 'Find...',
          accelerator: 'CmdOrCtrl+F',
          click: () => dispatchMenuAction('find'),
        },
        {
          label: 'Find and Replace...',
          accelerator: 'CmdOrCtrl+H',
          click: () => dispatchMenuAction('replace'),
        },
      ],
    },
    {
      label: 'Paragraph',
      submenu: [
        {
          label: 'Heading 1',
          accelerator: 'CmdOrCtrl+1',
          registerAccelerator: false,
          click: () => dispatchMenuAction('heading-1'),
        },
        {
          label: 'Heading 2',
          accelerator: 'CmdOrCtrl+2',
          registerAccelerator: false,
          click: () => dispatchMenuAction('heading-2'),
        },
        {
          label: 'Heading 3',
          accelerator: 'CmdOrCtrl+3',
          registerAccelerator: false,
          click: () => dispatchMenuAction('heading-3'),
        },
        {
          label: 'Heading 4',
          accelerator: 'CmdOrCtrl+4',
          registerAccelerator: false,
          click: () => dispatchMenuAction('heading-4'),
        },
        {
          label: 'Heading 5',
          accelerator: 'CmdOrCtrl+5',
          registerAccelerator: false,
          click: () => dispatchMenuAction('heading-5'),
        },
        {
          label: 'Heading 6',
          accelerator: 'CmdOrCtrl+6',
          registerAccelerator: false,
          click: () => dispatchMenuAction('heading-6'),
        },
        {
          label: 'Paragraph',
          accelerator: 'CmdOrCtrl+0',
          registerAccelerator: false,
          click: () => dispatchMenuAction('paragraph'),
        },
        { type: 'separator' },
        {
          label: 'Blockquote',
          click: () => dispatchMenuAction('blockquote'),
        },
        {
          label: 'Code Fences',
          click: () => dispatchMenuAction('insert-code-block'),
        },
        {
          label: 'Math Block',
          accelerator: 'CmdOrCtrl+Shift+M',
          registerAccelerator: false,
          click: () => dispatchMenuAction('insert-math-block'),
        },
        { type: 'separator' },
        {
          label: 'Ordered List',
          click: () => dispatchMenuAction('ordered-list'),
        },
        {
          label: 'Unordered List',
          click: () => dispatchMenuAction('bullet-list'),
        },
        {
          label: 'Task List',
          click: () => dispatchMenuAction('task-list'),
        },
        {
          label: 'Table',
          accelerator: 'CmdOrCtrl+T',
          registerAccelerator: false,
          click: () => dispatchMenuAction('insert-table'),
        },
        {
          label: 'Horizontal Line',
          click: () => dispatchMenuAction('horizontal-rule'),
        },
        { type: 'separator' },
        {
          label: 'Table of Contents [TOC]',
          click: () => dispatchMenuAction('insert-toc'),
        },
        {
          label: 'YAML Front Matter',
          click: () => dispatchMenuAction('insert-frontmatter'),
        },
      ],
    },
    {
      label: 'Format',
      submenu: [
        {
          label: 'Bold',
          accelerator: 'CmdOrCtrl+B',
          registerAccelerator: false,
          click: () => dispatchMenuAction('bold'),
        },
        {
          label: 'Italic',
          accelerator: 'CmdOrCtrl+I',
          registerAccelerator: false,
          click: () => dispatchMenuAction('italic'),
        },
        {
          label: 'Underline',
          accelerator: 'CmdOrCtrl+U',
          registerAccelerator: false,
          click: () => dispatchMenuAction('underline'),
        },
        {
          label: 'Strikethrough',
          click: () => dispatchMenuAction('strike'),
        },
        {
          label: 'Highlight',
          click: () => dispatchMenuAction('highlight'),
        },
        {
          label: 'Inline Code',
          click: () => dispatchMenuAction('inline-code'),
        },
        {
          label: 'Inline Math',
          click: () => dispatchMenuAction('inline-math'),
        },
        {
          label: 'Subscript',
          click: () => dispatchMenuAction('subscript'),
        },
        {
          label: 'Superscript',
          click: () => dispatchMenuAction('superscript'),
        },
        { type: 'separator' },
        {
          label: 'Hyperlink',
          accelerator: 'CmdOrCtrl+K',
          registerAccelerator: false,
          click: () => dispatchMenuAction('link'),
        },
        {
          label: 'Image...',
          click: () => dispatchMenuAction('image'),
        },
        { type: 'separator' },
        {
          label: 'Clear Format',
          accelerator: 'CmdOrCtrl+\\',
          registerAccelerator: false,
          click: () => dispatchMenuAction('clear-format'),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Sidebar',
          accelerator: 'CmdOrCtrl+Shift+L',
          click: () => dispatchMenuAction('toggle-sidebar'),
        },
        {
          label: 'Outline',
          click: () => dispatchMenuAction('toggle-outline'),
        },
        {
          label: 'Source Code Mode',
          accelerator: 'CmdOrCtrl+/',
          click: () => dispatchMenuAction('toggle-source'),
        },
        { type: 'separator' },
        {
          label: 'Focus Mode',
          accelerator: 'F8',
          click: () => dispatchMenuAction('toggle-focus-mode'),
        },
        {
          label: 'Typewriter Mode',
          accelerator: 'F9',
          click: () => dispatchMenuAction('toggle-typewriter-mode'),
        },
        { type: 'separator' },
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => dispatchMenuAction('zoom-in'),
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => dispatchMenuAction('zoom-out'),
        },
        {
          label: 'Actual Size',
          accelerator: 'CmdOrCtrl+Shift+0',
          click: () => dispatchMenuAction('zoom-reset'),
        },
        { type: 'separator' },
        { label: 'Toggle Developer Tools', role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Themes',
      submenu: [
        {
          label: 'GitHub',
          click: () => dispatchMenuAction('theme:github'),
        },
        {
          label: 'Newsprint',
          click: () => dispatchMenuAction('theme:newsprint'),
        },
        {
          label: 'Night',
          click: () => dispatchMenuAction('theme:night'),
        },
        {
          label: 'Pixyll',
          click: () => dispatchMenuAction('theme:pixyll'),
        },
        {
          label: 'Whitey',
          click: () => dispatchMenuAction('theme:whitey'),
        },
        {
          label: 'Gothic',
          click: () => dispatchMenuAction('theme:gothic'),
        },
      ],
    },
    {
      label: 'Insert',
      submenu: [
        {
          label: 'Diagram & Whiteboard Gallery...',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => dispatchMenuAction('diagram-gallery'),
        },
        { type: 'separator' },
        {
          label: 'Mermaid Diagram',
          click: () => dispatchMenuAction('insert-diagram'),
        },
        {
          label: 'Interactive Whiteboard',
          click: () => dispatchMenuAction('insert-draw'),
        },
        {
          label: 'Table',
          click: () => dispatchMenuAction('insert-table'),
        },
        {
          label: 'Code Block',
          click: () => dispatchMenuAction('insert-code-block'),
        },
        {
          label: 'Math Block',
          click: () => dispatchMenuAction('insert-math-block'),
        },
        {
          label: 'Table of Contents [TOC]',
          click: () => dispatchMenuAction('insert-toc'),
        },
        {
          label: 'YAML Front Matter',
          click: () => dispatchMenuAction('insert-frontmatter'),
        },
        {
          label: 'Image...',
          click: () => dispatchMenuAction('image'),
        },
      ],
    },
    {
      label: 'Help',
      submenu: [
        {
          label: 'Diagram & Whiteboard Gallery...',
          click: () => dispatchMenuAction('diagram-gallery'),
        },
        { type: 'separator' },
        {
          label: 'Check for Updates...',
          click: () => dispatchMenuAction('check-updates'),
        },
        {
          label: 'About Rxmd',
          click: () => dispatchMenuAction('about'),
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

function checkUrlReachable(targetUrl, timeoutMs = 600) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(targetUrl);
      const client = parsed.protocol === 'https:' ? https : http;
      const req = client.request(
        {
          hostname: parsed.hostname,
          port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
          path: parsed.pathname || '/',
          method: 'HEAD',
          timeout: timeoutMs,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode >= 200 && res.statusCode < 500);
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
      req.end();
    } catch {
      resolve(false);
    }
  });
}

async function loadWindowContent(win, options = {}) {
  const distIndexPath = path.join(__dirname, '..', 'dist', 'index.html');
  const explicitDevUrl = process.env.VITE_DEV_SERVER_URL;
  const shouldTryDev = Boolean(explicitDevUrl) || !app.isPackaged;
  const devUrl = explicitDevUrl || DEFAULT_DEV_SERVER_URL;
  const query =
    options && options.query && typeof options.query === 'object'
      ? options.query
      : null;

  const buildDevTargetUrl = () => {
    if (!query) return devUrl;
    try {
      const parsed = new URL(devUrl);
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null) {
          parsed.searchParams.set(key, String(value));
        }
      }
      return parsed.toString();
    } catch {
      return devUrl;
    }
  };

  const devTargetUrl = buildDevTargetUrl();
  const loadFileOptions = query ? { query } : undefined;

  if (shouldTryDev) {
    const reachable = explicitDevUrl ? true : await checkUrlReachable(devUrl);
    if (reachable) {
      let fellBack = false;
      win.webContents.once('did-fail-load', () => {
        if (!fellBack && !win.isDestroyed() && fs.existsSync(distIndexPath)) {
          fellBack = true;
          win.loadFile(distIndexPath, loadFileOptions).catch(() => {});
        }
      });
      try {
        await win.loadURL(devTargetUrl);
        return;
      } catch {
        // Fallback to dist/index.html below
      }
    }
  }

  if (fs.existsSync(distIndexPath)) {
    await win.loadFile(distIndexPath, loadFileOptions);
    return;
  }

  // Last-resort attempt on devUrl if dist does not exist yet
  await win.loadURL(devTargetUrl).catch(() => {});
}

function attachNonMacKeyboardShortcuts(win) {
  if (process.platform === 'darwin' || !win || win.isDestroyed()) {
    return;
  }

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) {
      return;
    }

    const key = typeof input.key === 'string' ? input.key.toLowerCase() : '';
    const isF12 =
      (key === 'f12' || input.code === 'F12') &&
      !input.control &&
      !input.meta &&
      !input.alt &&
      !input.shift;
    const isCtrlShiftI =
      input.control &&
      !input.meta &&
      !input.alt &&
      input.shift &&
      (key === 'i' || input.code === 'KeyI');

    if (isF12 || isCtrlShiftI) {
      event.preventDefault();
      if (!win.isDestroyed()) {
        win.webContents.toggleDevTools();
      }
    }
    // Standard clipboard/undo/redo (Ctrl+Z/Y/C/V/X/A) and renderer shortcuts
    // (Ctrl+N/O/S/F/H/,///F8/F9, etc.) pass straight through to Chromium and
    // the renderer window keydown listeners without a native menu bar.
  });
}

function computeMediaPreviewBounds() {
  const anchorBounds =
    mainWindow && !mainWindow.isDestroyed()
      ? mainWindow.getBounds()
      : undefined;
  const display = anchorBounds
    ? screen.getDisplayMatching(anchorBounds)
    : screen.getPrimaryDisplay();
  const workArea = display.workArea;
  const targetW = Math.min(1600, Math.round(workArea.width * 0.88));
  const targetH = Math.min(1000, Math.round(workArea.height * 0.86));
  const width = Math.min(
    workArea.width,
    Math.max(Math.min(640, workArea.width), targetW)
  );
  const height = Math.min(
    workArea.height,
    Math.max(Math.min(480, workArea.height), targetH)
  );
  const x = Math.round(workArea.x + (workArea.width - width) / 2);
  const y = Math.round(workArea.y + (workArea.height - height) / 2);
  return { x, y, width, height, workArea };
}

function normalizeMediaPreviewPayload(rawPayload) {
  if (!rawPayload || typeof rawPayload !== 'object') {
    return null;
  }
  const kind = rawPayload.kind;
  const title =
    typeof rawPayload.title === 'string' && rawPayload.title.trim()
      ? rawPayload.title.trim().slice(0, 200)
      : undefined;
  const languageCode =
    rawPayload.languageCode === 'en-US' ? 'en-US' : 'zh-CN';
  const isDarkTheme = Boolean(rawPayload.isDarkTheme);
  const theme =
    typeof rawPayload.theme === 'string' && /^[a-z0-9-]+$/i.test(rawPayload.theme)
      ? rawPayload.theme
      : undefined;

  if (kind === 'svg') {
    if (typeof rawPayload.svgMarkup !== 'string' || !rawPayload.svgMarkup.trim()) {
      return null;
    }
    const fileStem =
      typeof rawPayload.fileStem === 'string' && rawPayload.fileStem.trim()
        ? rawPayload.fileStem.trim().slice(0, 120)
        : undefined;
    return {
      kind: 'svg',
      svgMarkup: rawPayload.svgMarkup,
      ...(title ? { title } : {}),
      ...(fileStem ? { fileStem } : {}),
      languageCode,
      isDarkTheme,
      ...(theme ? { theme } : {}),
    };
  }

  if (kind === 'image') {
    if (typeof rawPayload.src !== 'string' || !rawPayload.src.trim()) {
      return null;
    }
    return {
      kind: 'image',
      src: rawPayload.src,
      ...(typeof rawPayload.alt === 'string' ? { alt: rawPayload.alt } : {}),
      ...(typeof rawPayload.rawSrc === 'string' ? { rawSrc: rawPayload.rawSrc } : {}),
      ...(title ? { title } : {}),
      languageCode,
      isDarkTheme,
      ...(theme ? { theme } : {}),
    };
  }

  return null;
}

function resolvePreviewWindowTitle(payload) {
  if (payload.title) return payload.title;
  if (payload.kind === 'image') {
    return (
      (payload.alt && payload.alt.trim()) ||
      (payload.rawSrc && payload.rawSrc.trim()) ||
      (payload.languageCode === 'en-US' ? 'Image Preview' : '图片预览')
    );
  }
  return payload.languageCode === 'en-US' ? 'Diagram Preview' : '图表预览';
}

function openOrUpdateMediaPreview(payload) {
  latestMediaPreviewPayload = payload;
  const bgColor = payload.isDarkTheme ? '#1e222a' : '#ffffff';
  const winTitle = resolvePreviewWindowTitle(payload);

  if (mediaPreviewWindow && !mediaPreviewWindow.isDestroyed()) {
    mediaPreviewWindow.setBackgroundColor(bgColor);
    mediaPreviewWindow.setTitle(winTitle);
    if (mediaPreviewReady) {
      mediaPreviewWindow.webContents.send(
        MEDIA_PREVIEW_DATA_CHANNEL,
        latestMediaPreviewPayload
      );
    }
    if (mediaPreviewWindow.isMinimized()) {
      mediaPreviewWindow.restore();
    }
    mediaPreviewWindow.show();
    mediaPreviewWindow.focus();
    return { ok: true };
  }

  const { x, y, width, height, workArea } = computeMediaPreviewBounds();
  const isMac = process.platform === 'darwin';
  const windowIcon = resolveWindowIcon();
  mediaPreviewReady = false;

  const previewWin = new BrowserWindow({
    x,
    y,
    width,
    height,
    minWidth: Math.min(520, workArea.width),
    minHeight: Math.min(360, workArea.height),
    title: winTitle,
    icon: windowIcon,
    backgroundColor: bgColor,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mediaPreviewWindow = previewWin;

  if (!isMac) {
    previewWin.setMenuBarVisibility(false);
    attachNonMacKeyboardShortcuts(previewWin);
  }

  previewWin.once('ready-to-show', () => {
    if (!previewWin.isDestroyed()) {
      previewWin.show();
      previewWin.focus();
    }
  });

  previewWin.on('closed', () => {
    if (mediaPreviewWindow === previewWin) {
      mediaPreviewWindow = null;
      mediaPreviewReady = false;
      latestMediaPreviewPayload = null;
    }
  });

  previewWin.webContents.on('will-navigate', (event, targetUrl) => {
    const currentUrl = previewWin.webContents.getURL();
    if (currentUrl && targetUrl === currentUrl) {
      return;
    }
    event.preventDefault();
  });

  previewWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  loadWindowContent(previewWin, { query: { view: 'media-preview' } }).catch(
    () => {}
  );
  return { ok: true };
}

function createMainWindow() {
  rendererConsumedLaunchPath = false;
  hasUnsavedChanges = false;
  forceClosing = false;

  const isMac = process.platform === 'darwin';
  const windowIcon = resolveWindowIcon();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 660,
    title: 'Rxmd',
    icon: windowIcon,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
    },
  });

  if (!isMac) {
    mainWindow.setMenuBarVisibility(false);
    attachNonMacKeyboardShortcuts(mainWindow);
  }

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.on('close', (event) => {
    if (
      forceClosing ||
      !hasUnsavedChanges ||
      process.env.TYPORA_SKIP_CLOSE_CONFIRM === '1' ||
      !mainWindow ||
      mainWindow.isDestroyed() ||
      mainWindow.webContents.isCrashed()
    ) {
      return;
    }

    event.preventDefault();
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send(REQUEST_WINDOW_CLOSE_CHANNEL);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (mediaPreviewWindow && !mediaPreviewWindow.isDestroyed()) {
      mediaPreviewWindow.destroy();
    }
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const currentUrl = mainWindow ? mainWindow.webContents.getURL() : '';
    if (currentUrl && targetUrl === currentUrl) {
      return;
    }
    if (!app.isPackaged && targetUrl.startsWith(DEFAULT_DEV_SERVER_URL)) {
      return;
    }

    event.preventDefault();
    try {
      const parsed = new URL(targetUrl);
      if (
        parsed.protocol === 'http:' ||
        parsed.protocol === 'https:' ||
        parsed.protocol === 'mailto:' ||
        parsed.protocol === 'tel:'
      ) {
        shell.openExternal(targetUrl).catch(() => {});
      } else if (parsed.protocol === 'file:') {
        const droppedTarget = resolveExistingOpenTarget(targetUrl);
        if (droppedTarget) {
          enqueueOrDispatchOpenPath(droppedTarget);
        }
      }
    } catch {
      // Ignore malformed navigation URLs
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (
        parsed.protocol === 'http:' ||
        parsed.protocol === 'https:' ||
        parsed.protocol === 'mailto:' ||
        parsed.protocol === 'tel:'
      ) {
        shell.openExternal(url).catch(() => {});
      }
    } catch {
      // Ignore malformed external URLs
    }
    return { action: 'deny' };
  });

  loadWindowContent(mainWindow).catch(() => {});
}

function registerIpcHandlers() {
  ipcMain.handle('typora:open-file', async (event) => {
    const win = getDialogWindow(event);
    const result = await dialog.showOpenDialog(win, {
      title: 'Open Markdown File',
      properties: ['openFile'],
      filters: [
        {
          name: 'Markdown & Text',
          extensions: ['md', 'markdown', 'mdx', 'txt'],
        },
        { name: 'All Files', extensions: ['*'] },
      ],
    });

    if (result.canceled || !result.filePaths.length) {
      return null;
    }

    const filePath = result.filePaths[0];
    const content = await fs.promises.readFile(filePath, 'utf8');
    return {
      path: filePath,
      name: path.basename(filePath),
      content,
    };
  });

  ipcMain.handle('typora:open-folder', async (event) => {
    const win = getDialogWindow(event);
    const result = await dialog.showOpenDialog(win, {
      title: 'Open Folder',
      properties: ['openDirectory'],
    });

    if (result.canceled || !result.filePaths.length) {
      return null;
    }

    const folderPath = result.filePaths[0];
    const tree = await buildDirectoryTree(folderPath);
    return {
      path: folderPath,
      name: path.basename(folderPath) || folderPath,
      tree,
    };
  });

  ipcMain.handle('typora:read-dir', async (_event, dirPath) => {
    if (!dirPath || typeof dirPath !== 'string') {
      return [];
    }
    return buildDirectoryTree(dirPath);
  });

  ipcMain.handle('typora:read-file', async (_event, filePath) => {
    if (!filePath || typeof filePath !== 'string') {
      throw new Error('Invalid file path');
    }
    return fs.promises.readFile(filePath, 'utf8');
  });

  ipcMain.handle('typora:write-file', async (event, filePath, content) => {
    try {
      let targetPath = typeof filePath === 'string' ? filePath.trim() : '';
      if (!targetPath) {
        const win = getDialogWindow(event);
        const saveResult = await dialog.showSaveDialog(win, {
          title: 'Save Markdown File',
          defaultPath: 'Untitled.md',
          filters: [
            {
              name: 'Markdown & Text',
              extensions: ['md', 'markdown', 'mdx', 'txt'],
            },
            { name: 'All Files', extensions: ['*'] },
          ],
        });
        if (saveResult.canceled || !saveResult.filePath) {
          return { ok: false, canceled: true };
        }
        targetPath = saveResult.filePath;
      }

      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.promises.writeFile(targetPath, String(content ?? ''), 'utf8');
      return { ok: true, path: targetPath };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle(
    'typora:create-file',
    async (_event, dirPath, fileName, content = '') => {
      try {
        if (!dirPath || typeof dirPath !== 'string') {
          return { ok: false, error: 'Parent directory is required' };
        }
        const safeName = ensureSafeEntryName(fileName);
        if (!safeName) {
          return { ok: false, error: 'Invalid file name' };
        }
        const targetPath = path.join(dirPath, safeName);
        if (fs.existsSync(targetPath)) {
          return { ok: false, error: 'File already exists' };
        }
        await fs.promises.mkdir(dirPath, { recursive: true });
        await fs.promises.writeFile(targetPath, String(content ?? ''), 'utf8');
        return { ok: true, path: targetPath };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
  );

  ipcMain.handle('typora:create-folder', async (_event, dirPath, folderName) => {
    try {
      if (!dirPath || typeof dirPath !== 'string') {
        return { ok: false, error: 'Parent directory is required' };
      }
      const safeName = ensureSafeEntryName(folderName);
      if (!safeName) {
        return { ok: false, error: 'Invalid folder name' };
      }
      const targetPath = path.join(dirPath, safeName);
      if (fs.existsSync(targetPath)) {
        return { ok: false, error: 'Folder already exists' };
      }
      await fs.promises.mkdir(targetPath, { recursive: true });
      return { ok: true, path: targetPath };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('typora:rename-path', async (_event, oldPath, newPath) => {
    try {
      if (!oldPath || !newPath) {
        return { ok: false, error: 'Both oldPath and newPath are required' };
      }
      const resolvedOld = path.resolve(oldPath);
      const resolvedNew = path.resolve(newPath);
      if (resolvedOld === resolvedNew) {
        return { ok: true, path: resolvedNew };
      }
      if (!fs.existsSync(resolvedOld)) {
        return { ok: false, error: 'Source path does not exist' };
      }
      if (
        resolvedOld.toLowerCase() !== resolvedNew.toLowerCase() &&
        fs.existsSync(resolvedNew)
      ) {
        return { ok: false, error: 'Target path already exists' };
      }

      await fs.promises.mkdir(path.dirname(resolvedNew), { recursive: true });
      await fs.promises.rename(resolvedOld, resolvedNew);
      return { ok: true, path: resolvedNew };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('typora:delete-path', async (_event, targetPath) => {
    try {
      if (!targetPath || typeof targetPath !== 'string') {
        return { ok: false, error: 'Target path is required' };
      }
      const resolvedTarget = path.resolve(targetPath);
      try {
        await shell.trashItem(resolvedTarget);
      } catch {
        await fs.promises.rm(resolvedTarget, { recursive: true, force: true });
      }
      return { ok: true, path: resolvedTarget };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('typora:save-asset-image', async (_event, params) => {
    try {
      const { documentPath, folderName, fileName, dataBase64 } = params || {};
      const trimmedDocPath = typeof documentPath === 'string' ? documentPath.trim() : '';
      const isDiskDocPath =
        trimmedDocPath.length > 0 &&
        !/^(virtual|samples):/i.test(trimmedDocPath) &&
        !/^samples[\\/]/i.test(trimmedDocPath) &&
        path.isAbsolute(trimmedDocPath);
      const baseDir = isDiskDocPath
        ? path.dirname(path.resolve(trimmedDocPath))
        : getUnsavedAssetsDir();
      const safeFolder =
        typeof folderName === 'string' && folderName.trim()
          ? folderName.trim()
          : './assets';
      const targetDir = path.resolve(baseDir, safeFolder);

      const rawBaseName = path.basename(String(fileName || 'image.png'));
      const sanitizedBase = sanitizeFilename(rawBaseName, `image-${Date.now()}.png`);
      const parsedName = path.parse(sanitizedBase);
      const ext = parsedName.ext || '.png';
      const stem = parsedName.name || `image-${Date.now()}`;

      await fs.promises.mkdir(targetDir, { recursive: true });

      let finalFileName = `${stem}${ext}`;
      let targetFile = path.join(targetDir, finalFileName);
      if (fs.existsSync(targetFile)) {
        finalFileName = `${stem}-${Date.now()}${ext}`;
        targetFile = path.join(targetDir, finalFileName);
      }

      const cleanBase64 = String(dataBase64 || '').replace(
        /^data:[^;]+;base64,/i,
        ''
      );
      const buffer = Buffer.from(cleanBase64, 'base64');
      await fs.promises.writeFile(targetFile, buffer);

      let relativePath = path.relative(baseDir, targetFile).replace(/\\/g, '/');
      if (
        !relativePath.startsWith('./') &&
        !relativePath.startsWith('../') &&
        !path.isAbsolute(relativePath)
      ) {
        relativePath = `./${relativePath}`;
      }

      return {
        ok: true,
        relativePath,
        absolutePath: targetFile,
      };
    } catch (error) {
      return {
        ok: false,
        relativePath: '',
        absolutePath: '',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('typora:export-html', async (event, params) => {
    try {
      const { title, html, defaultPath } = params || {};
      const win = getDialogWindow(event);
      const suggestedName = defaultPath
        ? defaultPath
        : `${sanitizeFilename(stripMarkdownExt(title || 'Document'))}.html`;

      const saveResult = await dialog.showSaveDialog(win, {
        title: 'Export HTML',
        defaultPath: suggestedName,
        filters: [
          { name: 'HTML Document', extensions: ['html', 'htm'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      });

      if (saveResult.canceled || !saveResult.filePath) {
        return { ok: false, canceled: true };
      }

      const standaloneHtml = await inlineTyporaLocalImages(html);
      await fs.promises.writeFile(saveResult.filePath, standaloneHtml, 'utf8');
      return { ok: true, path: saveResult.filePath };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('typora:export-pdf', async (event, params) => {
    const { title, html, defaultPath } = params || {};
    const win = getDialogWindow(event);
    const suggestedName = defaultPath
      ? defaultPath
      : `${sanitizeFilename(stripMarkdownExt(title || 'Document'))}.pdf`;

    const saveResult = await dialog.showSaveDialog(win, {
      title: 'Export PDF',
      defaultPath: suggestedName,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });

    if (saveResult.canceled || !saveResult.filePath) {
      return { ok: false, canceled: true };
    }

    const tempHtmlPath = path.join(
      os.tmpdir(),
      `typora-pdf-${Date.now()}-${Math.random().toString(36).slice(2)}.html`
    );

    const pdfWindow = new BrowserWindow({
      show: false,
      width: 1024,
      height: 1280,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    try {
      const standaloneHtml = await inlineTyporaLocalImages(html);
      await fs.promises.writeFile(tempHtmlPath, standaloneHtml, 'utf8');
      await pdfWindow.loadFile(tempHtmlPath);
      await pdfWindow.webContents
        .executeJavaScript(
          'Promise.resolve(document.fonts ? document.fonts.ready : true).then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))'
        )
        .catch(() => {});

      const pdfBuffer = await pdfWindow.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize: 'A4',
      });

      await fs.promises.writeFile(saveResult.filePath, pdfBuffer);
      return { ok: true, path: saveResult.filePath };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      if (!pdfWindow.isDestroyed()) {
        pdfWindow.destroy();
      }
      await fs.promises.unlink(tempHtmlPath).catch(() => {});
    }
  });

  ipcMain.handle('typora:export-markdown', async (event, params) => {
    try {
      const { title, markdown, defaultPath } = params || {};
      const win = getDialogWindow(event);
      const suggestedName =
        typeof defaultPath === 'string' && defaultPath.trim()
          ? defaultPath.trim()
          : `${sanitizeFilename(stripMarkdownExt(title || 'Document'))}.md`;

      const saveResult = await dialog.showSaveDialog(win, {
        title: 'Export Markdown',
        defaultPath: suggestedName,
        filters: [
          {
            name: 'Markdown & Text',
            extensions: ['md', 'markdown', 'txt'],
          },
          { name: 'All Files', extensions: ['*'] },
        ],
      });

      if (saveResult.canceled || !saveResult.filePath) {
        return { ok: false, canceled: true };
      }

      await fs.promises.mkdir(path.dirname(saveResult.filePath), {
        recursive: true,
      });
      await fs.promises.writeFile(
        saveResult.filePath,
        String(markdown ?? ''),
        'utf8'
      );
      return { ok: true, path: saveResult.filePath };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('typora:show-item-in-folder', async (_event, targetPath) => {
    if (targetPath && typeof targetPath === 'string' && fs.existsSync(targetPath)) {
      shell.showItemInFolder(path.resolve(targetPath));
    }
  });

  ipcMain.handle('typora:consume-launch-path', async () => {
    rendererConsumedLaunchPath = true;
    const nextPath = pendingLaunchPath;
    pendingLaunchPath = null;
    return nextPath;
  });

  ipcMain.handle('typora:open-path-from-disk', async (_event, filePath) => {
    if (!filePath || typeof filePath !== 'string') {
      return null;
    }
    try {
      const resolved = path.resolve(filePath);
      const stats = await fs.promises.stat(resolved);
      if (!stats.isFile()) {
        return null;
      }
      const ext = path.extname(resolved).toLowerCase();
      if (!ALLOWED_TEXT_EXTENSIONS.has(ext)) {
        return null;
      }
      const content = await fs.promises.readFile(resolved, 'utf8');
      return {
        path: resolved,
        name: path.basename(resolved),
        content,
      };
    } catch {
      return null;
    }
  });

  ipcMain.handle('typora:open-folder-path', async (_event, dirPath) => {
    if (!dirPath || typeof dirPath !== 'string') {
      return null;
    }
    try {
      const resolved = path.resolve(dirPath);
      const stats = await fs.promises.stat(resolved);
      if (!stats.isDirectory()) {
        return null;
      }
      const tree = await buildDirectoryTree(resolved);
      return {
        path: resolved,
        name: path.basename(resolved) || resolved,
        tree,
      };
    } catch {
      return null;
    }
  });

  ipcMain.handle('typora:open-link-target', async (_event, params) => {
    const rawHref = typeof params?.href === 'string' ? params.href.trim() : '';
    const rawDocPath =
      typeof params?.documentPath === 'string' ? params.documentPath.trim() : '';
    let cleanHref = rawHref;
    if (
      cleanHref.startsWith('<') &&
      cleanHref.endsWith('>') &&
      cleanHref.length > 2
    ) {
      cleanHref = cleanHref.slice(1, -1).trim();
    }
    if (!cleanHref) {
      return { ok: false, reason: 'invalid' };
    }

    const isDiskDocPath =
      rawDocPath.length > 0 &&
      !/^(virtual|samples):/i.test(rawDocPath) &&
      !/^samples[\\/]/i.test(rawDocPath) &&
      path.isAbsolute(rawDocPath);

    const resolvePathCandidates = (rawPart) => {
      const uniqueInputs = [];
      const addInput = (val) => {
        if (val && !uniqueInputs.includes(val)) {
          uniqueInputs.push(val);
        }
      };
      addInput(rawPart);
      const decoded = safeDecodeUriComponent(rawPart);
      addInput(decoded);

      const candidates = [];
      let hadUnsavedRelative = false;
      for (const input of uniqueInputs) {
        if (isAbsoluteLocalPath(input)) {
          const resolved = path.resolve(input);
          if (!candidates.includes(resolved)) candidates.push(resolved);
        } else if (isDiskDocPath) {
          const baseDir = path.dirname(path.resolve(rawDocPath));
          const resolved = path.resolve(baseDir, input);
          if (!candidates.includes(resolved)) candidates.push(resolved);
        } else {
          hadUnsavedRelative = true;
        }
      }
      return { candidates, hadUnsavedRelative };
    };

    const findExistingTarget = async (candidates) => {
      for (const candidate of candidates) {
        try {
          const stats = await fs.promises.stat(candidate);
          return { path: candidate, stats };
        } catch {
          // Try next candidate
        }
      }
      return null;
    };

    let pathPart = cleanHref;
    let fragment = '';
    let resolvedInfo = null;
    let primaryTargetPath = cleanHref;
    let unsavedRelative = false;

    if (/^file:\/\//i.test(cleanHref)) {
      const hashIdx = cleanHref.indexOf('#');
      const baseUri = hashIdx >= 0 ? cleanHref.slice(0, hashIdx) : cleanHref;
      fragment =
        hashIdx >= 0
          ? safeDecodeUriComponent(cleanHref.slice(hashIdx + 1).trim())
          : '';
      pathPart = stripFileScheme(baseUri);
      const { candidates, hadUnsavedRelative } = resolvePathCandidates(pathPart);
      unsavedRelative = hadUnsavedRelative && candidates.length === 0;
      primaryTargetPath = candidates[0] || pathPart;
      resolvedInfo = await findExistingTarget(candidates);
    } else {
      const { candidates: fullCandidates, hadUnsavedRelative: fullUnsaved } =
        resolvePathCandidates(cleanHref);
      const fullMatch = await findExistingTarget(fullCandidates);
      if (fullMatch) {
        resolvedInfo = fullMatch;
        primaryTargetPath = fullMatch.path;
      } else {
        const hashIdx = cleanHref.indexOf('#');
        if (hashIdx >= 0) {
          pathPart = cleanHref.slice(0, hashIdx).trim();
          fragment = safeDecodeUriComponent(cleanHref.slice(hashIdx + 1).trim());
        }
        const { candidates, hadUnsavedRelative } = resolvePathCandidates(pathPart);
        unsavedRelative =
          (hadUnsavedRelative || fullUnsaved) && candidates.length === 0;
        primaryTargetPath = candidates[0] || pathPart;
        resolvedInfo = await findExistingTarget(candidates);
      }
    }

    if (unsavedRelative) {
      return {
        ok: false,
        reason: 'unsaved-document',
        targetPath: pathPart,
      };
    }

    if (!resolvedInfo) {
      return {
        ok: false,
        reason: 'not-found',
        targetPath: primaryTargetPath,
      };
    }

    try {
      if (resolvedInfo.stats.isDirectory()) {
        const openErr = await shell.openPath(resolvedInfo.path);
        if (openErr) {
          return {
            ok: false,
            reason: 'error',
            targetPath: resolvedInfo.path,
            error: openErr,
          };
        }
        return { ok: true, kind: 'external', path: resolvedInfo.path };
      }

      if (resolvedInfo.stats.isFile()) {
        const ext = path.extname(resolvedInfo.path).toLowerCase();
        if (ALLOWED_TEXT_EXTENSIONS.has(ext)) {
          const content = await fs.promises.readFile(resolvedInfo.path, 'utf8');
          return {
            ok: true,
            kind: 'document',
            file: {
              path: resolvedInfo.path,
              name: path.basename(resolvedInfo.path),
              content,
            },
            fragment,
          };
        }

        const openErr = await shell.openPath(resolvedInfo.path);
        if (openErr) {
          return {
            ok: false,
            reason: 'error',
            targetPath: resolvedInfo.path,
            error: openErr,
          };
        }
        return { ok: true, kind: 'external', path: resolvedInfo.path };
      }
    } catch (error) {
      return {
        ok: false,
        reason: 'error',
        targetPath: resolvedInfo.path,
        error: error instanceof Error ? error.message : String(error),
      };
    }

    return {
      ok: false,
      reason: 'not-found',
      targetPath: primaryTargetPath,
    };
  });

  ipcMain.on('typora:set-window-title', (event, title) => {
    const win = getDialogWindow(event);
    if (win && !win.isDestroyed() && typeof title === 'string' && title.trim()) {
      win.setTitle(title.trim());
    }
  });

  ipcMain.on('typora:set-dirty-state', (event, hasDirty) => {
    hasUnsavedChanges = Boolean(hasDirty);
    const win = getDialogWindow(event);
    if (win && !win.isDestroyed() && typeof win.setDocumentEdited === 'function') {
      win.setDocumentEdited(hasUnsavedChanges);
    }
  });

  ipcMain.on('typora:confirm-close', (event) => {
    const win = getDialogWindow(event);
    hasUnsavedChanges = false;
    forceClosing = true;
    if (win && !win.isDestroyed()) {
      win.close();
    }
  });

  ipcMain.handle('typora:get-app-info', async () => {
    return {
      name: 'Rxmd',
      version: app.getVersion() || '1.0.0',
      platform: process.platform,
      electronVersion: process.versions.electron || '',
      nodeVersion: process.versions.node || '',
      chromeVersion: process.versions.chrome || '',
      isElectron: true,
    };
  });

  ipcMain.handle('typora:get-update-state', async () => {
    return {
      ...currentUpdateState,
      currentVersion: app.getVersion() || '1.0.0',
      isPortable: isPortableBuild,
    };
  });

  ipcMain.handle('typora:check-for-updates', async () => {
    return runUpdateCheck({ silent: false });
  });

  ipcMain.handle('typora:download-update', async () => {
    if (!app.isPackaged) {
      return broadcastUpdateState({ status: 'unsupported', error: 'dev-mode' });
    }
    if (isPortableBuild) {
      const targetUrl =
        typeof currentUpdateState.releaseUrl === 'string' &&
        currentUpdateState.releaseUrl
          ? currentUpdateState.releaseUrl
          : GITHUB_LATEST_RELEASE_URL;
      await shell.openExternal(targetUrl).catch(() => {});
      return currentUpdateState;
    }
    initAutoUpdater();
    try {
      const autoUpdater = getAutoUpdater();
      await autoUpdater.downloadUpdate();
    } catch (error) {
      broadcastUpdateState({
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return currentUpdateState;
  });

  ipcMain.handle('typora:install-update', async () => {
    if (!app.isPackaged) {
      return { ok: false, error: 'dev-mode' };
    }
    if (isPortableBuild) {
      return { ok: false, error: 'portable-manual-update' };
    }
    if (currentUpdateState.status !== 'downloaded') {
      return { ok: false, error: 'update-not-downloaded' };
    }
    try {
      const autoUpdater = getAutoUpdater();
      hasUnsavedChanges = false;
      forceClosing = true;
      setImmediate(() => {
        autoUpdater.quitAndInstall(false, true);
      });
      return { ok: true };
    } catch (error) {
      forceClosing = false;
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('typora:open-external-url', async (_event, targetUrl) => {
    if (typeof targetUrl !== 'string' || !targetUrl.trim()) return false;
    try {
      const parsed = new URL(targetUrl.trim());
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return false;
      }
      await shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('typora:open-media-preview', async (_event, rawPayload) => {
    const payload = normalizeMediaPreviewPayload(rawPayload);
    if (!payload) {
      return { ok: false, error: 'Invalid media preview payload' };
    }
    try {
      return openOrUpdateMediaPreview(payload);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.on(MEDIA_PREVIEW_READY_CHANNEL, (event) => {
    if (
      mediaPreviewWindow &&
      !mediaPreviewWindow.isDestroyed() &&
      event.sender === mediaPreviewWindow.webContents
    ) {
      mediaPreviewReady = true;
      if (latestMediaPreviewPayload) {
        event.sender.send(
          MEDIA_PREVIEW_DATA_CHANNEL,
          latestMediaPreviewPayload
        );
      }
    }
  });
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.rxmd.app');
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  pendingLaunchPath = resolveLaunchTargetFromArgv(process.argv);

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    const targetPath = resolveExistingOpenTarget(filePath);
    if (targetPath) {
      enqueueOrDispatchOpenPath(targetPath);
    }
  });

  app.on('second-instance', (_event, argv, workingDirectory) => {
    const targetPath = resolveLaunchTargetFromArgv(argv, workingDirectory);
    if (targetPath) {
      enqueueOrDispatchOpenPath(targetPath);
    } else {
      focusMainWindow();
    }
  });

  app.whenReady().then(() => {
    registerTyporaLocalProtocol();
    if (process.platform === 'darwin') {
      buildApplicationMenu();
    } else {
      Menu.setApplicationMenu(null);
    }
    registerIpcHandlers();
    createMainWindow();

    if (app.isPackaged) {
      initAutoUpdater();
      setTimeout(() => {
        void runUpdateCheck({ silent: true });
      }, 4000);
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
