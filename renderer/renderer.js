const state = {
  prefix: '',
  continuationToken: null,
};

const listEl = document.getElementById('list');
const prefixEl = document.getElementById('prefix');
const footerStatus = document.getElementById('footer-status');
const progWrap = document.getElementById('upload-progress');
const progBar = document.getElementById('progress-bar');
const progText = document.getElementById('progress-text');

function fmtSize(n) {
  if (n == null) return '';
  const units = ['B','KB','MB','GB','TB'];
  let i=0; let v=Number(n);
  while (v >= 1024 && i < units.length-1) { v/=1024; i++; }
  return `${v.toFixed(v>=10||i===0?0:1)} ${units[i]}`;
}

function setStatus(text) { footerStatus.textContent = text; }

async function ensureCreds() {
  const creds = await window.api.loadCredentials();
  if (!creds) openCreds();
}

function renderHeader() {
  const head = document.createElement('div');
  head.className = 'item header';
  head.innerHTML = `
    <div></div>
    <div>Ad</div>
    <div>Boyut</div>
    <div>Son Değişiklik</div>
    <div>İşlemler</div>
  `;
  return head;
}

function renderRow(obj, isPrefix) {
  const div = document.createElement('div');
  div.className = 'item';
  const name = isPrefix ? obj.replace(state.prefix, '').replace(/\/$/, '') + '/' : obj.key.replace(state.prefix, '');
  const icon = isPrefix ? '📁' : '📄';
  const size = isPrefix ? '' : fmtSize(obj.size);
  const date = isPrefix ? '' : (obj.lastModified || '');

  div.innerHTML = `
    <div>${icon}</div>
    <div class="name">${name}</div>
    <div class="size">${size}</div>
    <div class="date">${date}</div>
    <div class="ops"></div>
  `;

  if (isPrefix) {
    div.style.cursor = 'pointer';
    div.addEventListener('click', () => {
      state.prefix = obj;
      prefixEl.value = state.prefix;
      refresh();
    });
  } else {
    const ops = div.querySelector('.ops');
    const del = document.createElement('button');
    del.textContent = 'Sil';
    del.style.background = '#3a0a0a';
    del.style.borderColor = '#7f1d1d';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!confirm('Silinsin mi?')) return;
      try {
        await window.api.delete(obj.key);
        refresh();
      } catch (err) {
        alert('Silme hatası: ' + err);
      }
    });
    ops.appendChild(del);
  }
  return div;
}

async function refresh() {
  setStatus('Listeleniyor...');
  listEl.innerHTML = '';
  listEl.appendChild(renderHeader());
  try {
    const res = await window.api.list({ prefix: state.prefix });
    const { prefixes, objects } = res;

    // add .. up one level
    if (state.prefix) {
      const up = document.createElement('div');
      up.className = 'item';
      up.style.cursor = 'pointer';
      up.innerHTML = `<div>⬆️</div><div class="name">..</div><div></div><div></div><div></div>`;
      up.addEventListener('click', () => {
        const p = state.prefix.endsWith('/') ? state.prefix.slice(0, -1) : state.prefix;
        const idx = p.lastIndexOf('/');
        state.prefix = idx >= 0 ? p.slice(0, idx+1) : '';
        prefixEl.value = state.prefix;
        refresh();
      });
      listEl.appendChild(up);
    }

    for (const p of prefixes) listEl.appendChild(renderRow(p, true));
    for (const o of objects) listEl.appendChild(renderRow(o, false));
    setStatus(`Klasör: ${state.prefix || '/'} | ${objects.length} dosya, ${prefixes.length} klasör`);
  } catch (err) {
    console.error(err);
    setStatus('Hata: ' + (err?.message || err));
  }
}

// Buttons
document.getElementById('btn-refresh').addEventListener('click', refresh);
document.getElementById('btn-go').addEventListener('click', () => {
  state.prefix = prefixEl.value || '';
  if (state.prefix && !state.prefix.endsWith('/')) state.prefix += '/';
  refresh();
});
document.getElementById('btn-upload').addEventListener('click', async () => {
  try {
    // creds var mı kontrol
    const creds = await window.api.loadCredentials();
    if (!creds) {
      setStatus('Önce Ayarlar’dan bilgileri kaydet.');
      // modalı aç
      const modal = document.getElementById('cred-section');
      modal.classList.remove('hidden');
      return;
    }

    setStatus('Dosya seçin...');
    const res = await window.api.upload({ prefix: state.prefix });
    if (res && res.canceled) {
      setStatus('Yükleme iptal edildi');
      return;
    }
    // progress eventleri gelecektir; finish’te yenileyeceğiz
  } catch (err) {
    setStatus('Yükleme hatası');
    alert('Yükleme hatası: ' + (err?.message || err));
  }
});
document.getElementById('btn-mkdir').addEventListener('click', async () => {
  const name = prompt('Klasör adı');
  if (!name) return;
  const prefix = (state.prefix || '') + name + '/';
  try {
    await window.api.mkdir(prefix);
    refresh();
  } catch (err) {
    alert('Klasör oluşturma hatası: ' + err);
  }
});

// Credentials modal
const modal = document.getElementById('cred-section');
const openCreds = () => modal.classList.remove('hidden');
const closeCreds = () => modal.classList.add('hidden');
document.getElementById('btn-credentials').addEventListener('click', async () => {
  const creds = await window.api.loadCredentials();
  if (creds) fillCreds(creds);
  openCreds();
});
document.getElementById('btn-close-creds').addEventListener('click', closeCreds);
document.getElementById('btn-save-creds').addEventListener('click', async () => {
  const creds = collectCreds();
  try {
    await window.api.saveCredentials(creds);
    setCredStatus('Kaydedildi.');
    closeCreds();
    refresh();
  } catch (err) {
    setCredStatus('Hata: ' + (err?.message || err));
  }
});
document.getElementById('btn-test-creds').addEventListener('click', async () => {
  setCredStatus('Test ediliyor...');
  const res = await window.api.testCredentials();
  if (res.ok) setCredStatus('Başarılı!'); else setCredStatus('Hata: ' + res.error);
});

function setCredStatus(t) { document.getElementById('cred-status').textContent = t; }
function fillCreds(c) {
  document.getElementById('accountId').value = c.accountId || '';
  document.getElementById('accessKeyId').value = c.accessKeyId || '';
  document.getElementById('secretAccessKey').value = c.secretAccessKey || '';
  document.getElementById('bucket').value = c.bucket || '';
}
function collectCreds() {
  return {
    accountId: document.getElementById('accountId').value.trim(),
    accessKeyId: document.getElementById('accessKeyId').value.trim(),
    secretAccessKey: document.getElementById('secretAccessKey').value.trim(),
    bucket: document.getElementById('bucket').value.trim(),
  };
}

// init
ensureCreds().then(refresh);

// Upload progress events
window.api.onUploadStart(({ totalBytes, fileCount }) => {
  progWrap.classList.remove('hidden');
  progBar.style.width = '0%';
  progText.textContent = `0% — ${fileCount} dosya`; 
});

window.api.onUploadProgress(({ percent, overallLoaded, totalBytes, file, fileLoaded, fileTotal }) => {
  progBar.style.width = `${percent}%`;
  const loadedMB = (overallLoaded / (1024*1024)).toFixed(1);
  const totalMB = (totalBytes / (1024*1024)).toFixed(1);
  const filePerc = fileTotal ? Math.min(100, Math.round((fileLoaded / fileTotal) * 100)) : 0;
  progText.textContent = `${percent}% — ${loadedMB}/${totalMB} MB — ${file} (${filePerc}%)`;
});

window.api.onUploadFinish(() => {
  progBar.style.width = '100%';
  progText.textContent = `Yükleme tamamlandı`;
  setStatus('Yükleme tamamlandı');
  setTimeout(() => {
    progWrap.classList.add('hidden');
    progBar.style.width = '0%';
    progText.textContent = '0%';
  }, 800);
  refresh();
});

window.api.onUploadError(({ error }) => {
  setStatus('Yükleme hatası: ' + error);
  alert('Yükleme hatası: ' + error);
  progWrap.classList.add('hidden');
  progBar.style.width = '0%';
  progText.textContent = '0%';
});
