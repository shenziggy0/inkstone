const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron');
const methods = ['bootstrap', 'newDocument', 'openDocument', 'openPath', 'openFolder', 'openFolderPath', 'refreshFolder', 'activeFolder', 'updateDocument', 'saveDocument', 'closeDocument', 'importDocument', 'exportDocument', 'exportResultAction', 'lastExport', 'copySelectionImage', 'insertImage', 'settings', 'openExternal', 'revealDocument', 'renameDocument', 'trashDocument', 'history', 'drainPending', 'finishQuit', 'cancelQuit', 'quitAck', 'listThemes', 'readTheme', 'openThemesFolder', 'listHistory', 'readHistory', 'reloadDocument', 'acceptExternalChange', 'detachDocument', 'zoom', 'fullscreen', 'reopenClosed', 'writeClipboard', 'readClipboardText', 'readClipboardPayload', 'capabilities', 'copyImage', 'copyImageContent', 'copyImagePath', 'chooseImageRoot', 'insertLocalImages', 'imageReveal', 'imageDelete', 'imageCopyTo', 'imageMoveTo', 'imageBulk', 'uploadImages', 'newWindow', 'moveTabToNewWindow', 'mergeAllWindows', 'duplicateDocument', 'moveDocumentTo', 'fileInfo', 'revealInTree', 'reopenWithEncoding', 'appMenu', 'searchFolder', 'cancelSearch', 'recentFiles', 'clearRecent', 'saveSession', 'createEntry', 'renameEntry', 'trashEntry', 'revealPath', 'fileMenu', 'resolveLink', 'openLocalFile', 'pathKind', 'dropLink', 'importPath', 'togglePinFolder', 'shortcutDefinitions'];
methods.push('listWritingNotes', 'updateWritingNote');
methods.push('deskOverview', 'deskTrack', 'deskFlag', 'resumeDraft', 'previewLink', 'scanResources', 'resourceAction',
  'publishCards', 'publishPost', 'publishDraft', 'assistantSettings', 'saveAssistantSettings', 'requestAssistant', 'cancelAssistant');
const api = Object.fromEntries(methods.map(name => [name, (...args) => ipcRenderer.invoke(`inkstone:${name}`, ...args)]));
api.getZoomFactor = () => webFrame?.getZoomFactor?.();
// Electron 32+ removed File.path; webUtils resolves the absolute path of a
// dropped native File inside the isolated preload world.
api.filePath = file => {
  try { return webUtils?.getPathForFile?.(file) || ''; } catch { return ''; }
};
api.onCommand = callback => {
  const listener = (_event, command, payload) => callback(command, payload);
  ipcRenderer.on('inkstone:command', listener);
  return () => ipcRenderer.removeListener('inkstone:command', listener);
};
api.onFullScreen = callback => {
  // The window overlay buttons disappear in full screen; the renderer then drops
  // the space it reserves for them.
  const listener = (_event, active) => callback(!!active);
  ipcRenderer.on('inkstone:full-screen', listener);
  return () => ipcRenderer.removeListener('inkstone:full-screen', listener);
};
api.onExternalChange = callback => {
  // `kind` is 'modified' or 'deleted'; the renderer queues prompts one by one.
  const listener = (_event, id, kind) => callback(id, kind || 'modified');
  ipcRenderer.on('inkstone:external-change', listener);
  return () => ipcRenderer.removeListener('inkstone:external-change', listener);
};
api.onFolderChanged = callback => {
  // Sent when a scan finds that the file tree on disk changed.
  const listener = (_event, folder) => callback(folder);
  ipcRenderer.on('inkstone:folder-changed', listener);
  return () => ipcRenderer.removeListener('inkstone:folder-changed', listener);
};
api.onWritingNotesChanged = callback => {
  const listener = (_event, id) => callback(id);
  ipcRenderer.on('inkstone:writing-notes-changed', listener);
  return () => ipcRenderer.removeListener('inkstone:writing-notes-changed', listener);
};
contextBridge.exposeInMainWorld('desktop', api);
