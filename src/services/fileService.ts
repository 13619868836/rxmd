import {
  SAMPLE_DOCUMENTS,
  getSampleDocumentByPath,
} from '../samples/demoDocs';
import type {
  ElectronFileResult,
  ElectronFolderResult,
  ElectronOperationResult,
  FileNode,
  OpenDocument,
  SaveAssetImageResult,
} from '../types/typora';

export const VIRTUAL_WORKSPACE_ROOT = 'virtual://workspace';
export const VIRTUAL_SAMPLES_DIR = 'samples';
const VIRTUAL_STORAGE_KEY = 'typora_studio_virtual_workspace_v1';
const ALLOWED_EXTENSIONS = new Set(['md', 'markdown', 'mdx', 'txt']);

export interface WorkspaceSnapshot {
  rootPath: string;
  path: string;
  name: string;
  tree: FileNode[];
  initialDocument: OpenDocument;
  isVirtual: boolean;
}

export interface FolderResult {
  rootPath: string;
  path: string;
  name: string;
  tree: FileNode[];
  isVirtual: boolean;
}

export interface SaveDocumentResult extends ElectronOperationResult {
  document?: OpenDocument;
}

interface VirtualEntry {
  path: string;
  name: string;
  isDirectory: boolean;
  content?: string;
  modifiedAt: number;
  size: number;
  isSample?: boolean;
  sampleKey?: string;
}

interface VirtualWorkspaceStore {
  version: 1;
  seeded: boolean;
  entries: Record<string, VirtualEntry>;
}

let memoryStoreFallback: VirtualWorkspaceStore | null = null;

export function isElectronEnvironment(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronAPI);
}

function isVirtualPath(targetPath: string | null | undefined): boolean {
  if (!targetPath) return false;
  return (
    targetPath === VIRTUAL_WORKSPACE_ROOT ||
    targetPath.startsWith('virtual://') ||
    targetPath === VIRTUAL_SAMPLES_DIR ||
    targetPath.startsWith(`${VIRTUAL_SAMPLES_DIR}/`) ||
    targetPath.startsWith(`${VIRTUAL_SAMPLES_DIR}\\`)
  );
}

function normalizeVirtualPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/([^:])\/+/g, '$1/')
    .replace(/\/+$/, '');
}

function getBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function getParentPath(filePath: string): string {
  const hasBackslash = filePath.includes('\\') && !filePath.includes('/');
  const sep = hasBackslash ? '\\' : '/';
  const cleaned = filePath.replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  if (idx < 0) return '';
  if (idx === 0) return sep;
  return cleaned.slice(0, idx);
}

/**
 * Return the parent directory of a file or folder path, preserving path separator style.
 */
export function getParentDirectoryPath(filePath: string): string {
  return getParentPath(filePath);
}

/**
 * Check whether a file name or path has a supported Markdown or plain-text extension.
 */
export function isSupportedMarkdownFilename(filename: string): boolean {
  const ext = getExtension(getBasename(String(filename || '')));
  return ALLOWED_EXTENSIONS.has(ext);
}

function joinPathPreservingStyle(parentDir: string, name: string): string {
  if (!parentDir) return name;
  const useBackslash = parentDir.includes('\\') && !parentDir.includes('/');
  const sep = useBackslash ? '\\' : '/';
  const cleanedParent = parentDir.replace(/[\\/]+$/, '');
  return `${cleanedParent}${sep}${name}`;
}

function stripMarkdownExtension(filename: string): string {
  return filename.replace(/\.(md|markdown|mdx|txt)$/i, '') || filename;
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

function sanitizeEntryName(rawName: string, fallback = 'Untitled'): string {
  const cleaned = String(rawName || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

function ensureMarkdownFileName(rawName: string): string {
  const clean = sanitizeEntryName(rawName, 'Untitled.md');
  const ext = getExtension(clean);
  if (ext && ALLOWED_EXTENSIONS.has(ext)) {
    return clean;
  }
  if (!ext) {
    return `${clean}.md`;
  }
  return clean;
}

function createSeedStore(): VirtualWorkspaceStore {
  const now = Date.now();
  const entries: Record<string, VirtualEntry> = {
    [VIRTUAL_SAMPLES_DIR]: {
      path: VIRTUAL_SAMPLES_DIR,
      name: '示例文档 (Samples)',
      isDirectory: true,
      modifiedAt: now,
      size: 0,
      isSample: true,
    },
  };

  for (const doc of SAMPLE_DOCUMENTS) {
    const filePath = `${VIRTUAL_SAMPLES_DIR}/${doc.filename}`;
    entries[filePath] = {
      path: filePath,
      name: doc.filename,
      isDirectory: false,
      content: doc.content,
      modifiedAt: now,
      size: doc.content.length,
      isSample: true,
      sampleKey: doc.id,
    };
  }

  return {
    version: 1,
    seeded: true,
    entries,
  };
}

function readVirtualStore(): VirtualWorkspaceStore {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(VIRTUAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<VirtualWorkspaceStore>;
        if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
          const store: VirtualWorkspaceStore = {
            version: 1,
            seeded: Boolean(parsed.seeded),
            entries: parsed.entries as Record<string, VirtualEntry>,
          };
          memoryStoreFallback = store;
          return store;
        }
      }
      const seeded = createSeedStore();
      writeVirtualStore(seeded);
      return seeded;
    } catch {
      // Fallback to memory store when localStorage is blocked/unavailable
    }
  }

  if (memoryStoreFallback) {
    return memoryStoreFallback;
  }

  const seeded = createSeedStore();
  writeVirtualStore(seeded);
  return seeded;
}

function writeVirtualStore(store: VirtualWorkspaceStore): void {
  memoryStoreFallback = store;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(VIRTUAL_STORAGE_KEY, JSON.stringify(store));
    } catch {
      // Ignore storage quota / restricted environment errors
    }
  }
}

function sortNodes(nodes: FileNode[]): FileNode[] {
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

function buildVirtualTreeForDir(
  store: VirtualWorkspaceStore,
  dirPath: string
): FileNode[] {
  const normalizedDir = normalizeVirtualPath(dirPath);
  const isWorkspaceRoot =
    !normalizedDir || normalizedDir === VIRTUAL_WORKSPACE_ROOT;

  const entries = Object.values(store.entries);

  const buildSubtree = (parentKey: string): FileNode[] => {
    const children: FileNode[] = [];

    for (const entry of entries) {
      const entryPath = normalizeVirtualPath(entry.path);
      const slashIdx = entryPath.lastIndexOf('/');
      const entryParent = slashIdx >= 0 ? entryPath.slice(0, slashIdx) : '';

      const matchesParent =
        parentKey === ''
          ? entryParent === '' || entryParent === VIRTUAL_WORKSPACE_ROOT
          : entryParent === parentKey;

      if (!matchesParent) {
        continue;
      }

      if (entry.isDirectory) {
        children.push({
          id: entry.sampleKey || entry.path,
          name: entry.name,
          path: entry.path,
          isDirectory: true,
          children: buildSubtree(entryPath),
          modifiedAt: entry.modifiedAt,
          size: 0,
          isSample: entry.isSample,
        });
      } else {
        children.push({
          id: entry.sampleKey || entry.path,
          name: entry.name,
          path: entry.path,
          isDirectory: false,
          extension: getExtension(entry.name) || 'md',
          modifiedAt: entry.modifiedAt,
          size: entry.size,
          isSample: entry.isSample,
        });
      }
    }

    return sortNodes(children);
  };

  return buildSubtree(isWorkspaceRoot ? '' : normalizedDir);
}

function findFirstFileNode(nodes: FileNode[]): FileNode | null {
  for (const node of nodes) {
    if (!node.isDirectory) {
      return node;
    }
    if (node.children?.length) {
      const found = findFirstFileNode(node.children);
      if (found) return found;
    }
  }
  return null;
}

function entryToOpenDocument(entry: VirtualEntry): OpenDocument {
  const content = entry.content ?? '';
  return {
    id: entry.sampleKey || entry.path,
    title: stripMarkdownExtension(entry.name),
    path: entry.path,
    content,
    savedContent: content,
    isDirty: false,
    isSample: Boolean(entry.isSample),
    sampleKey: entry.sampleKey,
    lastSavedAt: entry.modifiedAt,
  };
}

function createUntitledDocument(): OpenDocument {
  const sample = SAMPLE_DOCUMENTS[0];
  if (sample) {
    return {
      id: sample.id,
      title: stripMarkdownExtension(sample.filename),
      path: `${VIRTUAL_SAMPLES_DIR}/${sample.filename}`,
      content: sample.content,
      savedContent: sample.content,
      isDirty: false,
      isSample: true,
      sampleKey: sample.id,
      lastSavedAt: Date.now(),
    };
  }
  return {
    id: `untitled-${Date.now()}`,
    title: 'Untitled',
    path: null,
    content: '',
    savedContent: '',
    isDirty: false,
    isSample: false,
    lastSavedAt: null,
  };
}

function resolveVirtualParentDir(parentDir: string): string {
  const normalized = normalizeVirtualPath(parentDir || '');
  if (!normalized || normalized === VIRTUAL_WORKSPACE_ROOT) {
    return '';
  }
  return normalized;
}

function ensureVirtualParentExists(
  store: VirtualWorkspaceStore,
  parentPath: string
): void {
  if (!parentPath || parentPath === VIRTUAL_WORKSPACE_ROOT) return;
  const parts = parentPath.split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!store.entries[current]) {
      store.entries[current] = {
        path: current,
        name: part === VIRTUAL_SAMPLES_DIR ? '示例文档 (Samples)' : part,
        isDirectory: true,
        modifiedAt: Date.now(),
        size: 0,
        isSample: current === VIRTUAL_SAMPLES_DIR,
      };
    }
  }
}

function pickUniqueVirtualPath(
  store: VirtualWorkspaceStore,
  basePath: string
): string {
  if (!store.entries[basePath]) {
    return basePath;
  }
  const ext = getExtension(basePath);
  const stem = ext ? basePath.slice(0, -(ext.length + 1)) : basePath;
  let counter = 1;
  while (counter < 1000) {
    const candidate = ext ? `${stem}-${counter}.${ext}` : `${stem}-${counter}`;
    if (!store.entries[candidate]) {
      return candidate;
    }
    counter += 1;
  }
  return ext ? `${stem}-${Date.now()}.${ext}` : `${stem}-${Date.now()}`;
}

async function readBlobAsDataUrl(file: File | Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () =>
        reject(reader.error || new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  const mime = file.type || 'image/png';
  return `data:${mime};base64,${base64}`;
}

function mimeToExtension(mimeType: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'image/bmp': 'bmp',
  };
  return map[mimeType.toLowerCase()] || 'png';
}

/**
 * Load the initial workspace tree and starter document.
 */
export async function loadInitialWorkspace(): Promise<WorkspaceSnapshot> {
  const store = readVirtualStore();
  const tree = buildVirtualTreeForDir(store, VIRTUAL_WORKSPACE_ROOT);

  const preferredPath = `${VIRTUAL_SAMPLES_DIR}/${SAMPLE_DOCUMENTS[0]?.filename ?? ''}`;
  let initialEntry = store.entries[preferredPath];
  if (!initialEntry || initialEntry.isDirectory) {
    const firstNode = findFirstFileNode(tree);
    if (firstNode) {
      initialEntry = store.entries[firstNode.path];
    }
  }

  const initialDocument = initialEntry
    ? entryToOpenDocument(initialEntry)
    : createUntitledDocument();

  return {
    rootPath: VIRTUAL_WORKSPACE_ROOT,
    path: VIRTUAL_WORKSPACE_ROOT,
    name: 'Typora Workspace',
    tree,
    initialDocument,
    isVirtual: true,
  };
}

function electronFileResultToOpenDocument(
  result: ElectronFileResult
): OpenDocument {
  return {
    id: result.path,
    title: stripMarkdownExtension(result.name),
    path: result.path,
    content: result.content,
    savedContent: result.content,
    isDirty: false,
    isSample: false,
    lastSavedAt: Date.now(),
  };
}

function electronFolderResultToFolderResult(
  result: ElectronFolderResult
): FolderResult {
  return {
    rootPath: result.path,
    path: result.path,
    name: result.name,
    tree: result.tree,
    isVirtual: false,
  };
}

/**
 * Import a browser File object into the persistent virtual workspace and open it.
 */
export async function importBrowserFileToWorkspace(
  file: File
): Promise<OpenDocument | null> {
  try {
    const content = await file.text();
    const store = readVirtualStore();
    const safeName = ensureMarkdownFileName(file.name);
    const targetPath = pickUniqueVirtualPath(store, safeName);
    const now = Date.now();
    const entry: VirtualEntry = {
      path: targetPath,
      name: getBasename(targetPath),
      isDirectory: false,
      content,
      modifiedAt: now,
      size: content.length,
      isSample: false,
    };
    store.entries[targetPath] = entry;
    writeVirtualStore(store);
    return entryToOpenDocument(entry);
  } catch {
    return null;
  }
}

/**
 * Open a Markdown/text file directly from a disk path in Electron.
 */
export async function openDocumentFromDiskPath(
  filePath: string
): Promise<OpenDocument | null> {
  if (!isElectronEnvironment() || !filePath || isVirtualPath(filePath)) {
    return null;
  }
  const result = await window.electronAPI!.openPathFromDisk(filePath);
  return result ? electronFileResultToOpenDocument(result) : null;
}

/**
 * Open a workspace folder directly from a disk path in Electron.
 */
export async function openFolderFromDiskPath(
  dirPath: string
): Promise<FolderResult | null> {
  if (!isElectronEnvironment() || !dirPath || isVirtualPath(dirPath)) {
    return null;
  }
  const api = window.electronAPI!;
  if (api.openFolderPath) {
    const result = await api.openFolderPath(dirPath);
    return result ? electronFolderResultToFolderResult(result) : null;
  }
  const tree = await api.readDir(dirPath);
  return {
    rootPath: dirPath,
    path: dirPath,
    name: getBasename(dirPath) || dirPath,
    tree,
    isVirtual: false,
  };
}

/**
 * Open a Markdown/text file from local disk (Electron dialog or browser file input).
 */
export async function openLocalFile(): Promise<OpenDocument | null> {
  if (isElectronEnvironment()) {
    const result = await window.electronAPI!.openFile();
    return result ? electronFileResultToOpenDocument(result) : null;
  }

  if (typeof document === 'undefined') {
    return null;
  }

  return new Promise<OpenDocument | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,.mdx,.txt,text/markdown,text/plain';
    input.style.display = 'none';

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('focus', handleWindowFocus);
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };

    const finish = (doc: OpenDocument | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(doc);
    };

    const handleWindowFocus = () => {
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish(null);
        }
      }, 300);
    };

    input.addEventListener('cancel', () => finish(null));
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      finish(await importBrowserFileToWorkspace(file));
    });

    document.body.appendChild(input);
    window.addEventListener('focus', handleWindowFocus, { once: true });
    input.click();
  });
}

/**
 * Open a folder in Electron or load/refresh the persistent virtual workspace in browser mode.
 */
export async function openLocalFolder(): Promise<FolderResult | null> {
  if (isElectronEnvironment()) {
    const result = await window.electronAPI!.openFolder();
    return result ? electronFolderResultToFolderResult(result) : null;
  }

  const store = readVirtualStore();
  return {
    rootPath: VIRTUAL_WORKSPACE_ROOT,
    path: VIRTUAL_WORKSPACE_ROOT,
    name: 'Typora Workspace',
    tree: buildVirtualTreeForDir(store, VIRTUAL_WORKSPACE_ROOT),
    isVirtual: true,
  };
}

/**
 * Refresh the file tree for a given folder path.
 */
export async function refreshFolder(dirPath: string): Promise<FileNode[]> {
  if (isElectronEnvironment() && dirPath && !isVirtualPath(dirPath)) {
    return window.electronAPI!.readDir(dirPath);
  }
  const store = readVirtualStore();
  return buildVirtualTreeForDir(store, dirPath || VIRTUAL_WORKSPACE_ROOT);
}

/**
 * Read a document from a FileNode or path string.
 */
export async function readDocument(
  nodeOrPath: FileNode | string
): Promise<OpenDocument> {
  const targetPath =
    typeof nodeOrPath === 'string' ? nodeOrPath : nodeOrPath.path;
  const nodeName =
    typeof nodeOrPath === 'string' ? getBasename(targetPath) : nodeOrPath.name;

  if (isElectronEnvironment() && !isVirtualPath(targetPath)) {
    const content = await window.electronAPI!.readFile(targetPath);
    return {
      id: targetPath,
      title: stripMarkdownExtension(nodeName),
      path: targetPath,
      content,
      savedContent: content,
      isDirty: false,
      isSample: false,
      lastSavedAt: Date.now(),
    };
  }

  const store = readVirtualStore();
  const normalized = normalizeVirtualPath(targetPath);
  const entry = store.entries[normalized] || store.entries[targetPath];
  if (entry && !entry.isDirectory) {
    return entryToOpenDocument(entry);
  }

  const sample = getSampleDocumentByPath(normalized);
  if (sample) {
    return {
      id: sample.id,
      title: stripMarkdownExtension(sample.filename),
      path: `${VIRTUAL_SAMPLES_DIR}/${sample.filename}`,
      content: sample.content,
      savedContent: sample.content,
      isDirty: false,
      isSample: true,
      sampleKey: sample.id,
      lastSavedAt: Date.now(),
    };
  }

  throw new Error(`Document not found: ${targetPath}`);
}

/**
 * Save changes to an open document. Prompts Save dialog in Electron if untitled.
 */
export async function saveDocument(
  doc: OpenDocument
): Promise<SaveDocumentResult> {
  if (isElectronEnvironment() && !isVirtualPath(doc.path)) {
    const result = await window.electronAPI!.writeFile(
      doc.path || '',
      doc.content
    );
    if (!result.ok || !result.path) {
      return result;
    }
    const now = Date.now();
    return {
      ok: true,
      path: result.path,
      document: {
        ...doc,
        id: result.path,
        title: stripMarkdownExtension(getBasename(result.path)),
        path: result.path,
        savedContent: doc.content,
        isDirty: false,
        isSample: false,
        lastSavedAt: now,
      },
    };
  }

  const store = readVirtualStore();
  let targetPath = doc.path ? normalizeVirtualPath(doc.path) : '';
  if (!targetPath) {
    const baseName = ensureMarkdownFileName(doc.title || 'Untitled');
    targetPath = pickUniqueVirtualPath(store, baseName);
  }

  const parent = getParentPath(targetPath);
  if (parent) {
    ensureVirtualParentExists(store, parent);
  }

  const existing = store.entries[targetPath];
  const now = Date.now();
  const fileName = getBasename(targetPath);
  store.entries[targetPath] = {
    path: targetPath,
    name: fileName,
    isDirectory: false,
    content: doc.content,
    modifiedAt: now,
    size: doc.content.length,
    isSample: existing?.isSample ?? Boolean(doc.isSample),
    sampleKey: existing?.sampleKey ?? doc.sampleKey,
  };
  writeVirtualStore(store);

  return {
    ok: true,
    path: targetPath,
    document: {
      ...doc,
      id: existing?.sampleKey || targetPath,
      title: stripMarkdownExtension(fileName),
      path: targetPath,
      savedContent: doc.content,
      isDirty: false,
      lastSavedAt: now,
    },
  };
}

/**
 * Save a document to a new path (Electron Save dialog or new virtual workspace copy).
 */
export async function saveDocumentAs(
  doc: OpenDocument,
  fallbackName?: string
): Promise<SaveDocumentResult> {
  if (isElectronEnvironment()) {
    const result = await window.electronAPI!.writeFile('', doc.content);
    if (!result.ok || !result.path) {
      return result;
    }
    const now = Date.now();
    return {
      ok: true,
      path: result.path,
      document: {
        ...doc,
        id: result.path,
        title: stripMarkdownExtension(getBasename(result.path)),
        path: result.path,
        savedContent: doc.content,
        isDirty: false,
        isSample: false,
        lastSavedAt: now,
      },
    };
  }

  const store = readVirtualStore();
  const baseName = ensureMarkdownFileName(
    fallbackName || `${stripMarkdownExtension(doc.title || 'Untitled')}-copy.md`
  );
  const parent = doc.path ? getParentPath(normalizeVirtualPath(doc.path)) : '';
  const initialCandidate = parent ? `${parent}/${baseName}` : baseName;
  const targetPath = pickUniqueVirtualPath(store, initialCandidate);
  const now = Date.now();
  const fileName = getBasename(targetPath);

  if (parent) {
    ensureVirtualParentExists(store, parent);
  }

  store.entries[targetPath] = {
    path: targetPath,
    name: fileName,
    isDirectory: false,
    content: doc.content,
    modifiedAt: now,
    size: doc.content.length,
    isSample: false,
  };
  writeVirtualStore(store);

  return {
    ok: true,
    path: targetPath,
    document: {
      ...doc,
      id: targetPath,
      title: stripMarkdownExtension(fileName),
      path: targetPath,
      savedContent: doc.content,
      isDirty: false,
      isSample: false,
      lastSavedAt: now,
    },
  };
}

/**
 * Create a new Markdown/text file in the specified directory.
 */
export async function createNewFile(
  parentDir: string,
  fileName: string,
  content = ''
): Promise<ElectronOperationResult> {
  const safeName = ensureMarkdownFileName(fileName);

  if (isElectronEnvironment() && parentDir && !isVirtualPath(parentDir)) {
    return window.electronAPI!.createFile(parentDir, safeName, content);
  }

  const store = readVirtualStore();
  const resolvedParent = resolveVirtualParentDir(parentDir);
  if (resolvedParent) {
    ensureVirtualParentExists(store, resolvedParent);
  }

  const targetPath = resolvedParent ? `${resolvedParent}/${safeName}` : safeName;
  if (store.entries[targetPath]) {
    return { ok: false, error: 'File already exists' };
  }

  const now = Date.now();
  store.entries[targetPath] = {
    path: targetPath,
    name: safeName,
    isDirectory: false,
    content,
    modifiedAt: now,
    size: content.length,
    isSample: false,
  };
  writeVirtualStore(store);
  return { ok: true, path: targetPath };
}

/**
 * Create a new folder in the specified directory.
 */
export async function createNewFolder(
  parentDir: string,
  folderName: string
): Promise<ElectronOperationResult> {
  const safeName = sanitizeEntryName(folderName, '');
  if (!safeName) {
    return { ok: false, error: 'Folder name is required' };
  }

  if (isElectronEnvironment() && parentDir && !isVirtualPath(parentDir)) {
    return window.electronAPI!.createFolder(parentDir, safeName);
  }

  const store = readVirtualStore();
  const resolvedParent = resolveVirtualParentDir(parentDir);
  if (resolvedParent) {
    ensureVirtualParentExists(store, resolvedParent);
  }

  const targetPath = resolvedParent ? `${resolvedParent}/${safeName}` : safeName;
  if (store.entries[targetPath]) {
    return { ok: false, error: 'Folder already exists' };
  }

  store.entries[targetPath] = {
    path: targetPath,
    name: safeName,
    isDirectory: true,
    modifiedAt: Date.now(),
    size: 0,
    isSample: false,
  };
  writeVirtualStore(store);
  return { ok: true, path: targetPath };
}

/**
 * Rename a file or folder. Accepts either a new entry name or full target path.
 */
export async function renameEntry(
  oldPath: string,
  newName: string
): Promise<ElectronOperationResult> {
  const trimmedName = String(newName || '').trim();
  if (!oldPath || !trimmedName) {
    return { ok: false, error: 'Invalid path or new name' };
  }

  const isExplicitPath = trimmedName.includes('/') || trimmedName.includes('\\');
  const computedNewPath = isExplicitPath
    ? trimmedName
    : joinPathPreservingStyle(
        getParentPath(oldPath),
        sanitizeEntryName(trimmedName, getBasename(oldPath))
      );

  if (isElectronEnvironment() && !isVirtualPath(oldPath)) {
    return window.electronAPI!.renamePath(oldPath, computedNewPath);
  }

  const store = readVirtualStore();
  const normalizedOld = normalizeVirtualPath(oldPath);
  const normalizedNew = normalizeVirtualPath(computedNewPath);

  const existing = store.entries[normalizedOld];
  if (!existing) {
    return { ok: false, error: 'Entry not found' };
  }
  if (normalizedOld === normalizedNew) {
    return { ok: true, path: normalizedNew };
  }
  if (store.entries[normalizedNew]) {
    return { ok: false, error: 'Target already exists' };
  }

  const now = Date.now();
  const updatedEntries: Record<string, VirtualEntry> = {};
  const oldPrefix = `${normalizedOld}/`;

  for (const [key, entry] of Object.entries(store.entries)) {
    if (key === normalizedOld) {
      updatedEntries[normalizedNew] = {
        ...entry,
        path: normalizedNew,
        name: getBasename(normalizedNew),
        modifiedAt: now,
      };
    } else if (existing.isDirectory && key.startsWith(oldPrefix)) {
      const movedPath = `${normalizedNew}/${key.slice(oldPrefix.length)}`;
      updatedEntries[movedPath] = {
        ...entry,
        path: movedPath,
        modifiedAt: now,
      };
    } else {
      updatedEntries[key] = entry;
    }
  }

  store.entries = updatedEntries;
  writeVirtualStore(store);
  return { ok: true, path: normalizedNew };
}

/**
 * Delete a file or folder (uses OS Trash in Electron, or removes from virtual store).
 */
export async function deleteEntry(
  targetPath: string
): Promise<ElectronOperationResult> {
  if (!targetPath) {
    return { ok: false, error: 'Target path is required' };
  }

  if (isElectronEnvironment() && !isVirtualPath(targetPath)) {
    return window.electronAPI!.deletePath(targetPath);
  }

  const store = readVirtualStore();
  const normalized = normalizeVirtualPath(targetPath);
  if (!store.entries[normalized]) {
    return { ok: false, error: 'Entry not found' };
  }

  const prefix = `${normalized}/`;
  for (const key of Object.keys(store.entries)) {
    if (key === normalized || key.startsWith(prefix)) {
      delete store.entries[key];
    }
  }

  writeVirtualStore(store);
  return { ok: true, path: normalized };
}

/**
 * Save a pasted or dropped image asset relative to the document (or inline data URL in browser mode).
 */
export async function saveImageAsset(
  docPath: string | null,
  folderName: string,
  file: File | Blob
): Promise<SaveAssetImageResult> {
  try {
    const dataUrl = await readBlobAsDataUrl(file);
    const rawFileName =
      file instanceof File && file.name
        ? file.name
        : `image-${Date.now()}.${mimeToExtension(file.type || 'image/png')}`;
    const safeFileName = sanitizeEntryName(
      rawFileName,
      `image-${Date.now()}.png`
    );

    if (isElectronEnvironment() && (!docPath || !isVirtualPath(docPath))) {
      return window.electronAPI!.saveAssetImage({
        documentPath: docPath,
        folderName: folderName || './assets',
        fileName: safeFileName,
        dataBase64: dataUrl,
      });
    }

    return {
      ok: true,
      relativePath: dataUrl,
      absolutePath: dataUrl,
    };
  } catch (error) {
    return {
      ok: false,
      relativePath: '',
      absolutePath: '',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export interface ResolvedLocalLinkResult {
  ok: boolean;
  kind?: 'document' | 'external';
  document?: OpenDocument;
  fragment?: string;
  reason?:
    | 'not-found'
    | 'unsaved-document'
    | 'browser-unsupported'
    | 'invalid'
    | 'error';
  targetPath?: string;
  error?: string;
}

function safeDecodeUriPart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isAbsoluteOsPath(target: string): boolean {
  return (
    /^[A-Za-z]:[\\/]/.test(target) ||
    /^\\\\/.test(target) ||
    /^\/\//.test(target) ||
    target.startsWith('/') ||
    /^file:\/\//i.test(target)
  );
}

function resolveVirtualRelativePath(
  baseDocPath: string | null | undefined,
  relPart: string
): string {
  const cleaned = normalizeVirtualPath(relPart);
  const rawBase =
    baseDocPath && isVirtualPath(baseDocPath)
      ? normalizeVirtualPath(getParentPath(baseDocPath))
      : '';
  const baseSegments =
    rawBase && rawBase !== VIRTUAL_WORKSPACE_ROOT
      ? rawBase.split('/').filter(Boolean)
      : [];
  for (const seg of cleaned.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      baseSegments.pop();
    } else {
      baseSegments.push(seg);
    }
  }
  return baseSegments.join('/');
}

function tryReadVirtualLinkTarget(
  baseDocPath: string | null | undefined,
  pathPart: string
): OpenDocument | null {
  const store = readVirtualStore();
  const candidates = [pathPart];
  const decoded = safeDecodeUriPart(pathPart);
  if (decoded !== pathPart) {
    candidates.push(decoded);
  }

  for (const candidate of candidates) {
    const resolved = resolveVirtualRelativePath(baseDocPath, candidate);
    if (!resolved) continue;
    const entry = store.entries[resolved];
    if (entry && !entry.isDirectory) {
      return entryToOpenDocument(entry);
    }
    const sample = getSampleDocumentByPath(resolved);
    if (sample) {
      return {
        id: sample.id,
        title: stripMarkdownExtension(sample.filename),
        path: `${VIRTUAL_SAMPLES_DIR}/${sample.filename}`,
        content: sample.content,
        savedContent: sample.content,
        isDirty: false,
        isSample: true,
        sampleKey: sample.id,
        lastSavedAt: Date.now(),
      };
    }
  }
  return null;
}

/**
 * Resolve and open a local/relative file link (with optional `#anchor` fragment).
 * In Electron, Markdown/text files open in-app and other files/folders open via OS default handler.
 */
export async function resolveAndOpenLocalLink(
  href: string,
  documentPath: string | null
): Promise<ResolvedLocalLinkResult> {
  let cleanHref = String(href ?? '').trim();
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

  const hashIdx = cleanHref.indexOf('#');
  const pathPart =
    hashIdx >= 0 ? cleanHref.slice(0, hashIdx).trim() : cleanHref;
  const fragment =
    hashIdx >= 0 ? safeDecodeUriPart(cleanHref.slice(hashIdx + 1).trim()) : '';

  if (
    documentPath &&
    isVirtualPath(documentPath) &&
    !isAbsoluteOsPath(pathPart)
  ) {
    const virtualDoc = tryReadVirtualLinkTarget(documentPath, pathPart);
    if (virtualDoc) {
      return {
        ok: true,
        kind: 'document',
        document: virtualDoc,
        fragment,
      };
    }
  }

  if (isElectronEnvironment()) {
    if (typeof window.electronAPI?.openLinkTarget === 'function') {
      const res = await window.electronAPI.openLinkTarget({
        href: cleanHref,
        documentPath,
      });
      if (res.ok && res.kind === 'document' && res.file) {
        return {
          ok: true,
          kind: 'document',
          document: electronFileResultToOpenDocument(res.file),
          fragment: res.fragment ?? '',
        };
      }
      return {
        ok: res.ok,
        kind: res.kind,
        reason: res.reason,
        targetPath: res.targetPath ?? res.path,
        error: res.error,
      };
    }

    if (isAbsoluteOsPath(pathPart)) {
      const normalizedTarget = pathPart.replace(/^file:\/\//i, '');
      const doc = await openDocumentFromDiskPath(normalizedTarget);
      if (doc) {
        return { ok: true, kind: 'document', document: doc, fragment };
      }
      return {
        ok: false,
        reason: 'not-found',
        targetPath: normalizedTarget,
      };
    }

    if (!documentPath || isVirtualPath(documentPath)) {
      return {
        ok: false,
        reason: 'unsaved-document',
        targetPath: pathPart,
      };
    }

    const parentDir = getParentDirectoryPath(documentPath);
    const joined = joinPathPreservingStyle(parentDir, safeDecodeUriPart(pathPart));
    const doc = await openDocumentFromDiskPath(joined);
    if (doc) {
      return { ok: true, kind: 'document', document: doc, fragment };
    }
    return { ok: false, reason: 'not-found', targetPath: joined };
  }

  if (!isAbsoluteOsPath(pathPart)) {
    const virtualDoc = tryReadVirtualLinkTarget(documentPath, pathPart);
    if (virtualDoc) {
      return {
        ok: true,
        kind: 'document',
        document: virtualDoc,
        fragment,
      };
    }
  }

  if (!documentPath) {
    return {
      ok: false,
      reason: 'unsaved-document',
      targetPath: pathPart,
    };
  }

  if (isVirtualPath(documentPath)) {
    return {
      ok: false,
      reason: 'not-found',
      targetPath: resolveVirtualRelativePath(
        documentPath,
        safeDecodeUriPart(pathPart)
      ),
    };
  }

  return {
    ok: false,
    reason: 'browser-unsupported',
    targetPath: safeDecodeUriPart(pathPart),
  };
}
