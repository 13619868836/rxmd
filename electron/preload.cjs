'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

const MENU_ACTION_CHANNEL = 'typora:menu-action';
const OPEN_PATH_CHANNEL = 'typora:open-path';
const REQUEST_WINDOW_CLOSE_CHANNEL = 'typora:request-window-close';
const UPDATE_STATE_CHANNEL = 'typora:update-state';
const MEDIA_PREVIEW_DATA_CHANNEL = 'typora:media-preview-data';

function subscribeChannel(channel, callback) {
  if (typeof callback !== 'function') {
    return () => {};
  }
  const listener = (_event, ...args) => {
    callback(...args);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

/**
 * Expose a narrow, context-isolated bridge matching ElectronAPI in src/types/typora.ts.
 */
contextBridge.exposeInMainWorld('electronAPI', {
  openFile: () => ipcRenderer.invoke('typora:open-file'),
  openFolder: () => ipcRenderer.invoke('typora:open-folder'),
  openPathFromDisk: (filePath) =>
    ipcRenderer.invoke('typora:open-path-from-disk', filePath),
  openFolderPath: (dirPath) =>
    ipcRenderer.invoke('typora:open-folder-path', dirPath),
  openLinkTarget: (params) =>
    ipcRenderer.invoke('typora:open-link-target', params),
  consumeLaunchPath: () => ipcRenderer.invoke('typora:consume-launch-path'),
  onOpenPath: (callback) => subscribeChannel(OPEN_PATH_CHANNEL, callback),
  setWindowTitle: (title) => ipcRenderer.send('typora:set-window-title', title),
  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file) || '';
      }
    } catch {
      // Ignore files without a backing disk path
    }
    return '';
  },
  setDirtyState: (hasDirty, dirtyTitles, language) =>
    ipcRenderer.send('typora:set-dirty-state', hasDirty, dirtyTitles, language),
  onRequestWindowClose: (callback) =>
    subscribeChannel(REQUEST_WINDOW_CLOSE_CHANNEL, callback),
  confirmClose: () => ipcRenderer.send('typora:confirm-close'),
  readDir: (dirPath) => ipcRenderer.invoke('typora:read-dir', dirPath),
  readFile: (filePath) => ipcRenderer.invoke('typora:read-file', filePath),
  writeFile: (filePath, content) =>
    ipcRenderer.invoke('typora:write-file', filePath, content),
  createFile: (dirPath, fileName, content = '') =>
    ipcRenderer.invoke('typora:create-file', dirPath, fileName, content),
  createFolder: (dirPath, folderName) =>
    ipcRenderer.invoke('typora:create-folder', dirPath, folderName),
  renamePath: (oldPath, newPath) =>
    ipcRenderer.invoke('typora:rename-path', oldPath, newPath),
  deletePath: (targetPath) => ipcRenderer.invoke('typora:delete-path', targetPath),
  saveAssetImage: (params) => ipcRenderer.invoke('typora:save-asset-image', params),
  exportHtml: (params) => ipcRenderer.invoke('typora:export-html', params),
  exportPdf: (params) => ipcRenderer.invoke('typora:export-pdf', params),
  exportMarkdown: (params) => ipcRenderer.invoke('typora:export-markdown', params),
  showItemInFolder: (targetPath) =>
    ipcRenderer.invoke('typora:show-item-in-folder', targetPath),
  onMenuAction: (callback) => subscribeChannel(MENU_ACTION_CHANNEL, callback),
  getAppInfo: () => ipcRenderer.invoke('typora:get-app-info'),
  checkForUpdates: () => ipcRenderer.invoke('typora:check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('typora:download-update'),
  installUpdate: () => ipcRenderer.invoke('typora:install-update'),
  getUpdateState: () => ipcRenderer.invoke('typora:get-update-state'),
  openExternalUrl: (url) => ipcRenderer.invoke('typora:open-external-url', url),
  onUpdateState: (callback) => subscribeChannel(UPDATE_STATE_CHANNEL, callback),
  openMediaPreview: (payload) =>
    ipcRenderer.invoke('typora:open-media-preview', payload),
  onMediaPreviewData: (callback) =>
    subscribeChannel(MEDIA_PREVIEW_DATA_CHANNEL, callback),
  notifyMediaPreviewReady: () => ipcRenderer.send('typora:media-preview-ready'),
});
