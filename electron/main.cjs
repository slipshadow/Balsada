const { app, BrowserWindow, dialog, ipcMain, screen, session, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');

let mainWindow = null;
let backendProc = null;
let normalBounds = null;

const isDev = (process.env.BALSADA_DEV || process.env.MUSE_DEV) === '1' || !app.isPackaged;
const BACKEND_URL = 'http://127.0.0.1:8765/api/health';

function checkBackend() {
  return new Promise((resolve) => {
    const req = http.get(BACKEND_URL, (res) => {
      resolve(res.statusCode === 200);
      res.resume();
    });
    req.on('error', () => resolve(false));
    req.setTimeout(800, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureBackendRunning() {
  if (await checkBackend()) return;
  const serverPath = path.join(__dirname, '..', 'backend', 'server.py');
  // The backend's output goes to backend/backend.log (overwritten each start) so a crash leaves a reason behind.
  let out = 'ignore';
  try {
    out = require('fs').openSync(path.join(__dirname, '..', 'backend', 'backend.log'), 'w');
  } catch {}
  backendProc = spawn('python', [serverPath], {
    cwd: path.join(__dirname, '..'),
    stdio: ['ignore', out, out],
    windowsHide: true,
  });

  // Wait up to 8 seconds for local FastAPI server to come up
  for (let i = 0; i < 20; i++) {
    if (await checkBackend()) return;
    await new Promise((r) => setTimeout(r, 400));
  }
}

// data/.secret_token, re-read every few seconds in case the backend wrote a new one.
let appKey = null;
let appKeyAt = 0;
function readAppKey() {
  if (!appKey || Date.now() - appKeyAt > 5000) {
    try { appKey = require('fs').readFileSync(path.join(__dirname, '..', 'data', '.secret_token'), 'utf8').trim() || null; } catch { appKey = null; }
    appKeyAt = Date.now();
  }
  return appKey;
}

function createWindow() {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  const initW = Math.min(1260, Math.max(880, Math.floor(sw * 0.84)));
  const initH = Math.min(820, Math.max(620, Math.floor(sh * 0.86)));

  mainWindow = new BrowserWindow({
    width: initW,
    height: initH,
    minWidth: 390,
    minHeight: 560,
    frame: false,
    backgroundColor: '#0b0d14',
    title: 'Balsada',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  // Allow local microphone access for zero-API voice calls
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === 'media' || permission === 'audioCapture') {
      return callback(true);
    }
    callback(false);
  });

  // The backend refuses API calls from web pages (anything sending an Origin header) unless they carry
  // the app key. Add it only to requests from this window itself, never from its <webview> browser panes.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['http://127.0.0.1:8765/*', 'http://localhost:8765/*'] },
    (details, callback) => {
      const key = mainWindow && !mainWindow.isDestroyed() && details.webContentsId === mainWindow.webContents.id ? readAppKey() : null;
      if (key) details.requestHeaders['X-Balsada-Key'] = key;
      callback({ requestHeaders: details.requestHeaders });
    },
  );

  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  if (process.env.VITE_DEV_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_URL);
  } else {
    mainWindow.loadFile(distIndex);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('win:minimize', () => mainWindow?.minimize());
ipcMain.on('win:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.handle('dialog:pickFolder', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Local Models Folder',
  });
  return res.canceled ? null : res.filePaths[0] || null;
});

// Token that unlocks the backend's secure store (passwords, API keys, cards). The backend writes it to
// data/.secret_token; only this app (same Windows user) can read it, web pages cannot.
ipcMain.handle('secrets:token', async () => {
  try {
    return require('fs').readFileSync(path.join(__dirname, '..', 'data', '.secret_token'), 'utf8').trim();
  } catch {
    return null;
  }
});

ipcMain.handle('shell:openExternal', async (_ev, url) => {
  if (typeof url === 'string' && /^https:\/\//.test(url)) await shell.openExternal(url);
});

ipcMain.on('win:close', () => mainWindow?.close());
ipcMain.on('win:alwaysOnTop', (_ev, flag) => {
  mainWindow?.setAlwaysOnTop(Boolean(flag), 'floating');
});
ipcMain.on('win:compactMode', (_ev, compact) => {
  if (!mainWindow) return;
  const { width: sw, height: sh, x: sx, y: sy } = screen.getPrimaryDisplay().workArea;
  if (compact) {
    normalBounds = mainWindow.getBounds();
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    const cw = 420;
    const ch = Math.min(760, sh - 24);
    mainWindow.setBounds({
      x: sx + sw - cw - 12,
      y: sy + Math.floor((sh - ch) / 2),
      width: cw,
      height: ch,
    });
  } else if (normalBounds) {
    mainWindow.setBounds(normalBounds);
  }
});

// Browser bridge: lets the backend read pages with the signed-in session of a companion's browser pane
// (persist:muse_<persona>). /render loads any public web page in a hidden window (no local addresses);
// the plain fetch is reddit.com only. Token-protected, localhost only. Port and token go to data/.browser_bridge.json, readable by this Windows user only.
const BRIDGE_HOSTS = [/(^|\.)reddit\.com$/i];

// Local and private addresses a page load must never reach (protects this computer's own services).
function isPrivateHost(host) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  return (
    !h ||
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h === '::1' ||
    /^f[cd][0-9a-f]{2}:/.test(h) ||
    /^fe80:/.test(h)
  );
}

// Loads a page in a hidden window with the companion's own browser session (its cookies and logins), runs the
// page's scripts like a normal browser, then returns its readable text and links. One page at a time.
let renderQueue = Promise.resolve();
function renderPage(url, persona) {
  const job = renderQueue.then(
    () =>
      new Promise((resolve) => {
        const win = new BrowserWindow({
          show: false,
          width: 1280,
          height: 900,
          webPreferences: {
            partition: `persist:muse_${persona || 'muse-default'}`,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            javascript: true,
          },
        });
        win.webContents.setAudioMuted(true);
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        // Redirects to local addresses are refused too.
        win.webContents.on('will-redirect', (ev, u) => {
          try {
            if (isPrivateHost(new URL(u).hostname)) ev.preventDefault();
          } catch {
            ev.preventDefault();
          }
        });
        let finished = false;
        const finish = async (error) => {
          if (finished) return;
          finished = true;
          clearTimeout(hard);
          let out = { ok: false, url, title: '', text: '', links: [], error: error || '' };
          try {
            if (!error) {
              await new Promise((r) => setTimeout(r, 1000)); // let late scripts fill the page
              const data = await win.webContents.executeJavaScript(
                `(() => {
                  const main = document.querySelector('main, article, [role=main]');
                  const mainText = main ? main.innerText || '' : '';
                  const raw = mainText.length > 500 ? mainText : document.body.innerText || '';
                  const text = raw.replace(/\\n{3,}/g, '\\n\\n');
                  const links = [...document.querySelectorAll('a[href]')]
                    .map(a => [(a.innerText || a.title || '').trim().replace(/\\s+/g, ' '), a.href])
                    .filter(([t, h]) => t && t.length > 2 && /^https?:/.test(h))
                    .slice(0, 60);
                  return { title: document.title, url: location.href, text: text.slice(0, 30000), links };
                })()`,
                true,
              );
              out = { ok: true, error: '', ...data };
            }
          } catch (e) {
            out.error = String(e && e.message ? e.message : e);
          }
          try {
            win.destroy();
          } catch {}
          resolve(out);
        };
        const hard = setTimeout(() => finish(''), 20000); // slow page: read whatever has loaded
        // Read once the page's own content is in: full load, or 2.5 s after the document is ready (ads and
        // trackers can keep a page "loading" for a long time).
        win.webContents.once('did-finish-load', () => finish(''));
        win.webContents.once('dom-ready', () => setTimeout(() => finish(''), 2500));
        win.webContents.once('did-fail-load', (_e, code, desc, _u, isMain) => {
          if (isMain && code !== -3) finish(`Couldn't load the page (${desc || code}).`);
        });
        win.loadURL(url, { userAgent: win.webContents.getUserAgent().replace(/Electron\/\S+\s?/, '') }).catch(() => {});
      }),
  );
  renderQueue = job.catch(() => {});
  return job;
}

// Performs a signed-in Reddit action (join subreddit or post comment) in the companion's own browser session.
function performRedditAction(action, targetUrl, text, persona) {
  const job = renderQueue.then(
    () =>
      new Promise((resolve) => {
        const win = new BrowserWindow({
          show: false,
          width: 1280,
          height: 900,
          webPreferences: {
            partition: `persist:muse_${persona || 'muse-default'}`,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            javascript: true,
          },
        });
        win.webContents.setAudioMuted(true);
        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        let done = false;
        const finish = async (err) => {
          if (done) return;
          done = true;
          clearTimeout(hard);
          let out = { ok: false, action, url: targetUrl, detail: err || '' };
          try {
            if (!err) {
              await new Promise((r) => setTimeout(r, 1800));
              if (action === 'join_subreddit') {
                const res = await win.webContents.executeJavaScript(
                  `(() => {
                    const btns = [...document.querySelectorAll('button, shreddit-join-button')];
                    for (const b of btns) {
                      const t = (b.innerText || b.getAttribute('aria-label') || '').trim().toLowerCase();
                      if (t === 'joined' || t === 'leave') return { ok: true, detail: 'Already joined' };
                      if (t === 'join') { b.click(); return { ok: true, detail: 'Clicked Join' }; }
                    }
                    return { ok: false, detail: 'Join button not found (make sure companion is signed into Reddit in Browser)' };
                  })()`,
                  true,
                );
                out = { action, url: targetUrl, ...res };
              } else if (action === 'comment_reddit') {
                const payloadText = JSON.stringify(String(text || ''));
                const res = await win.webContents.executeJavaScript(
                  `(() => {
                    const msg = ${payloadText};
                    const box = document.querySelector('div[contenteditable="true"][role="textbox"], textarea[name="text"], shreddit-composer div[contenteditable="true"]');
                    if (!box) return { ok: false, detail: 'Comment box not found (make sure companion is signed into Reddit in Browser)' };
                    box.focus();
                    if (box.isContentEditable) {
                      document.execCommand('insertText', false, msg);
                    } else {
                      box.value = msg;
                      box.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    const submit = [...document.querySelectorAll('button[type="submit"], button')]
                      .find(b => /^(comment|reply|save)$/i.test((b.innerText || '').trim()));
                    if (!submit) return { ok: false, detail: 'Typed comment but Submit button was not found' };
                    submit.click();
                    return { ok: true, detail: 'Posted comment' };
                  })()`,
                  true,
                );
                await new Promise((r) => setTimeout(r, 1200));
                out = { action, url: targetUrl, ...res };
              }
            }
          } catch (e) {
            out.detail = String(e && e.message ? e.message : e);
          }
          try {
            win.destroy();
          } catch {}
          resolve(out);
        };
        const hard = setTimeout(() => finish(''), 20000);
        win.webContents.once('did-finish-load', () => finish(''));
        win.webContents.once('dom-ready', () => setTimeout(() => finish(''), 3000));
        win.webContents.once('did-fail-load', (_e, code, desc, _u, isMain) => {
          if (isMain && code !== -3) finish(`Could not load Reddit (${desc || code})`);
        });
        win.loadURL(targetUrl, { userAgent: win.webContents.getUserAgent().replace(/Electron\/\S+\s?/, '') }).catch(() => {});
      }),
  );
  renderQueue = job.catch(() => {});
  return job;
}

function startBrowserBridge() {
  const fs = require('fs');
  const token = require('crypto').randomBytes(24).toString('hex');
  const server = http.createServer(async (req, res) => {
    const fail = (code, msg) => {
      res.writeHead(code, { 'Content-Type': 'text/plain' });
      res.end(msg);
    };
    try {
      if (req.method !== 'GET' || req.headers['x-bridge-token'] !== token) return fail(403, 'forbidden');
      const q = new URL(req.url, 'http://127.0.0.1');
      const target = new URL(q.searchParams.get('url') || '');
      const persona = (q.searchParams.get('persona') || '').replace(/[^\w-]/g, '');
      if (q.pathname === '/act') {
        if (target.protocol !== 'https:' || !BRIDGE_HOSTS.some((h) => h.test(target.hostname))) return fail(400, 'host not allowed');
        const action = q.searchParams.get('action') || '';
        const text = q.searchParams.get('text') || '';
        if (action !== 'join_subreddit' && action !== 'comment_reddit') return fail(400, 'action not allowed');
        const actRes = await performRedditAction(action, target.toString(), text, persona);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(actRes));
      }
      if (q.pathname === '/render') {
        if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname)) return fail(400, 'address not allowed');
        const page = await renderPage(target.toString(), persona);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(page));
      }
      if (target.protocol !== 'https:' || !BRIDGE_HOSTS.some((h) => h.test(target.hostname))) return fail(400, 'host not allowed');
      const ses = session.fromPartition(`persist:muse_${persona || 'muse-default'}`);
      const r = await ses.fetch(target.toString(), { headers: { Accept: 'application/json' } });
      const body = Buffer.from(await r.arrayBuffer()).subarray(0, 4 * 1024 * 1024);
      res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/octet-stream' });
      res.end(body);
    } catch (e) {
      fail(500, String(e && e.message ? e.message : e));
    }
  });
  server.listen(0, '127.0.0.1', () => {
    const file = path.join(__dirname, '..', 'data', '.browser_bridge.json');
    try {
      fs.writeFileSync(file, JSON.stringify({ port: server.address().port, token }), { mode: 0o600 });
    } catch (e) {
      console.error('browser bridge: could not write', file, e);
    }
  });
}

app.whenReady().then(async () => {
  startBrowserBridge();
  await ensureBackendRunning();
  createWindow();
  // Watchdog: if the backend stops (crash, killed), start it again so search, downloads and chat keep working.
  setInterval(async () => {
    if (quitting || restarting || (await checkBackend())) return;
    restarting = true;
    try {
      await new Promise((r) => setTimeout(r, 2000));
      if (!quitting && !(await checkBackend())) await ensureBackendRunning();
    } finally {
      restarting = false;
    }
  }, 6000);
});
let quitting = false;
let restarting = false;
app.on('before-quit', () => {
  quitting = true;
});

function stopBackend() {
  if (!backendProc || backendProc.killed || backendProc.exitCode !== null) return;
  if (process.platform === 'win32') {
    // End the whole tree: the backend plus the local llama-server it started (it holds the model in RAM).
    try {
      require('child_process').spawnSync('taskkill', ['/PID', String(backendProc.pid), '/T', '/F'], { windowsHide: true });
    } catch {
      backendProc.kill();
    }
  } else {
    backendProc.kill();
  }
}

app.on('before-quit', stopBackend);

app.on('window-all-closed', () => {
  stopBackend();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
