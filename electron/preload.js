const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  loadCredentials: () => ipcRenderer.invoke('credentials:load'),
  saveCredentials: (creds) => ipcRenderer.invoke('credentials:save', creds),
  testCredentials: () => ipcRenderer.invoke('credentials:test'),

  list: (opts) => ipcRenderer.invoke('s3:list', opts),
  upload: (opts) => ipcRenderer.invoke('s3:upload', opts || {}),
  mkdir: (prefix) => ipcRenderer.invoke('s3:mkdir', { prefix }),
  delete: (key) => ipcRenderer.invoke('s3:delete', { key }),
  deleteMany: (keys) => ipcRenderer.invoke('s3:deleteMany', { keys }),

  onUploadStart: (cb) => ipcRenderer.on('s3:upload-start', (_e, data) => cb(data)),
  onUploadProgress: (cb) => ipcRenderer.on('s3:upload-progress', (_e, data) => cb(data)),
  onUploadFinish: (cb) => ipcRenderer.on('s3:upload-finish', (_e, data) => cb(data)),
  onUploadError: (cb) => ipcRenderer.on('s3:upload-error', (_e, data) => cb(data)),
});
