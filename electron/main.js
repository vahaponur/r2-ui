const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const keytar = require('keytar');
const { S3Client, ListObjectsV2Command, DeleteObjectCommand, DeleteObjectsCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');

const SERVICE = 'r2-ui';
const ACCOUNT = 'default';

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 720,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

async function getStoredCredentials() {
  try {
    const raw = await keytar.getPassword(SERVICE, ACCOUNT);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed;
  } catch (e) {
    console.error('Failed to load credentials', e);
    return null;
  }
}

async function saveCredentials(creds) {
  // creds: { accountId, accessKeyId, secretAccessKey, bucket }
  if (!creds || !creds.accountId || !creds.accessKeyId || !creds.secretAccessKey || !creds.bucket) {
    throw new Error('Missing credential fields');
  }
  await keytar.setPassword(SERVICE, ACCOUNT, JSON.stringify(creds));
  return true;
}

function createS3Client({ accountId, accessKeyId, secretAccessKey }) {
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  return new S3Client({
    region: 'auto',
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
}

ipcMain.handle('credentials:load', async () => {
  return (await getStoredCredentials()) || null;
});

ipcMain.handle('credentials:save', async (_e, creds) => {
  await saveCredentials(creds);
  return { ok: true };
});

ipcMain.handle('s3:list', async (_e, { prefix = '', continuationToken = undefined } = {}) => {
  const creds = await getStoredCredentials();
  if (!creds) throw new Error('Credentials not set');
  const { bucket } = creds;
  const s3 = createS3Client(creds);
  const cmd = new ListObjectsV2Command({
    Bucket: bucket,
    Prefix: prefix || undefined,
    Delimiter: '/',
    ContinuationToken: continuationToken,
    MaxKeys: 1000,
  });
  const out = await s3.send(cmd);
  return {
    prefixes: (out.CommonPrefixes || []).map(p => p.Prefix),
    objects: (out.Contents || []).map(o => ({
      key: o.Key,
      size: Number(o.Size || 0),
      lastModified: o.LastModified ? new Date(o.LastModified).toISOString() : null,
    })).filter(o => o.key !== prefix),
    nextContinuationToken: out.IsTruncated ? out.NextContinuationToken : null,
  };
});

ipcMain.handle('s3:mkdir', async (_e, { prefix }) => {
  const creds = await getStoredCredentials();
  if (!creds) throw new Error('Credentials not set');
  const { bucket } = creds;
  const s3 = createS3Client(creds);
  const key = prefix.endsWith('/') ? prefix : `${prefix}/`;
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: '' }));
  return { ok: true };
});

ipcMain.handle('s3:delete', async (_e, { key }) => {
  const creds = await getStoredCredentials();
  if (!creds) throw new Error('Credentials not set');
  const { bucket } = creds;
  const s3 = createS3Client(creds);
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  return { ok: true };
});

ipcMain.handle('s3:deleteMany', async (_e, { keys }) => {
  const creds = await getStoredCredentials();
  if (!creds) throw new Error('Credentials not set');
  const { bucket } = creds;
  const s3 = createS3Client(creds);
  const objects = keys.map(Key => ({ Key }));
  await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects, Quiet: true } }));
  return { ok: true };
});

ipcMain.handle('s3:upload', async (_e, { filePath, key, prefix = '', contentType }) => {
  const creds = await getStoredCredentials();
  if (!creds) throw new Error('Credentials not set');
  const { bucket } = creds;
  const s3 = createS3Client(creds);

  const sessionId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    if (!filePath && !key) {
      // open file dialog if not provided
      const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile', 'multiSelections'] });
      if (result.canceled || !result.filePaths.length) return { canceled: true };

      // prepare files + totals
      const files = result.filePaths.map(fp => {
        const stat = fs.statSync(fp);
        return {
          path: fp,
          base: path.basename(fp).replace(/\\/g, '/'),
          size: stat.size,
          key: ((prefix ? (prefix.endsWith('/') ? prefix : prefix + '/') : '') + path.basename(fp).replace(/\\/g, '/'))
        };
      });
      const totalBytes = files.reduce((a, f) => a + (f.size || 0), 0);
      let overallLoaded = 0;
      const loadedByKey = Object.create(null);

      mainWindow.webContents.send('s3:upload-start', { sessionId, totalBytes, fileCount: files.length });

      const startOne = (f) => {
        loadedByKey[f.key] = 0;
        const stream = fs.createReadStream(f.path);
        const uploader = new Upload({ client: s3, params: { Bucket: bucket, Key: f.key, Body: stream, ContentType: contentType } });
        uploader.on('httpUploadProgress', (p) => {
          const loaded = Number(p.loaded || 0);
          const prev = Number(loadedByKey[f.key] || 0);
          if (loaded >= prev) {
            const delta = loaded - prev;
            overallLoaded += delta;
            loadedByKey[f.key] = loaded;
            const percent = totalBytes ? Math.min(100, Math.round((overallLoaded / totalBytes) * 100)) : 0;
            mainWindow.webContents.send('s3:upload-progress', {
              sessionId,
              overallLoaded,
              totalBytes,
              percent,
              file: f.base,
              fileLoaded: loaded,
              fileTotal: f.size,
              key: f.key,
            });
          }
        });
        return uploader.done();
      };

      // parallel uploads with small concurrency limit
      const concurrency = Math.min(4, files.length);
      let idx = 0;
      const workers = new Array(concurrency).fill(0).map(async () => {
        while (idx < files.length) {
          const f = files[idx++];
          await startOne(f);
        }
      });
      await Promise.all(workers);

      mainWindow.webContents.send('s3:upload-finish', { sessionId });
      return { ok: true };
    } else {
      // single file
      const stat = filePath ? fs.statSync(filePath) : { size: 0 };
      mainWindow.webContents.send('s3:upload-start', { sessionId, totalBytes: stat.size || 0, fileCount: 1 });
      let lastLoaded = 0;
      let overallLoaded = 0;
      const stream = fs.createReadStream(filePath);
      const uploader = new Upload({ client: s3, params: { Bucket: bucket, Key: key, Body: stream, ContentType: contentType } });
      uploader.on('httpUploadProgress', (p) => {
        const loaded = Number(p.loaded || 0);
        if (loaded >= lastLoaded) {
          const delta = loaded - lastLoaded;
          overallLoaded += delta;
          lastLoaded = loaded;
          const percent = stat.size ? Math.min(100, Math.round((overallLoaded / stat.size) * 100)) : 0;
          mainWindow.webContents.send('s3:upload-progress', {
            sessionId,
            overallLoaded,
            totalBytes: stat.size || 0,
            percent,
            file: path.basename(filePath).replace(/\\/g, '/'),
            fileLoaded: loaded,
            fileTotal: stat.size || 0,
            key,
          });
        }
      });
      await uploader.done();
      mainWindow.webContents.send('s3:upload-finish', { sessionId });
      return { ok: true };
    }
  } catch (e) {
    mainWindow.webContents.send('s3:upload-error', { sessionId, error: String(e?.message || e) });
    throw e;
  }
});

// Optional helper to test creds
ipcMain.handle('credentials:test', async () => {
  const creds = await getStoredCredentials();
  if (!creds) return { ok: false, error: 'Credentials not set' };
  try {
    const s3 = createS3Client(creds);
    await s3.send(new ListObjectsV2Command({ Bucket: creds.bucket, MaxKeys: 1 }));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});
