import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CircleStop,
  FileText,
  FolderOpen,
  Globe,
  Mail,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Terminal,
  Trash2,
  X,
  MessageSquareShare,
} from 'lucide-react';
import { api, ComputerActionEvent } from '../api';

interface MuseComputerPanelProps {
  personaId: string;
  personaName: string;
  initialTab?: 'files' | 'terminal' | 'browser' | 'research';
  initialUrl?: string;
  liveAction?: ComputerActionEvent | null;
  onStopAgent?: () => void;
  onSendResearchToChat?: (summary: string) => void;
  onClose: () => void;
}

type ComputerTab = 'browser' | 'research' | 'files' | 'terminal';

interface BrowserTabItem {
  id: string;
  title: string;
  url: string;
}

export const MuseComputerPanel: React.FC<MuseComputerPanelProps> = ({
  personaId,
  personaName,
  initialTab = 'browser',
  initialUrl,
  liveAction,
  onStopAgent,
  onSendResearchToChat,
  onClose,
}) => {
  const [tab, setTab] = useState<ComputerTab>(initialTab);
  const [rootPath, setRootPath] = useState('');
  const [files, setFiles] = useState<Array<{ path: string; name: string; folder: string; size: number }>>([]);
  const [activeFile, setActiveFile] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [newFilePath, setNewFilePath] = useState('Notes/diary.md');
  const [statusMsg, setStatusMsg] = useState('');

  // Terminal state
  const [execMode, setExecMode] = useState<'python' | 'shell'>('python');
  const [cmdInput, setCmdInput] = useState(
    "import os\nprint('Hello from', os.getcwd())\nprint('Folders:', os.listdir('.'))"
  );
  const [termOutput, setTermOutput] = useState('');
  const [running, setRunning] = useState(false);

  // Real Chromium multi-tab browser state
  const [browserTabs, setBrowserTabs] = useState<BrowserTabItem[]>([
    { id: 'tab-1', title: 'reddit.com', url: initialUrl || 'https://www.reddit.com' },
    { id: 'tab-proton', title: 'Proton Mail', url: 'https://mail.proton.me' },
  ]);
  const [activeBrowserTabId, setActiveBrowserTabId] = useState(initialUrl?.includes('proton') ? 'tab-proton' : 'tab-1');
  const [urlBar, setUrlBar] = useState(initialUrl || 'https://www.reddit.com');
  const [userControl, setUserControl] = useState(true);
  const [browserActionLabel, setBrowserActionLabel] = useState('Browsing locally');
  const [browserLoading, setBrowserLoading] = useState(false);
  const webviewRef = useRef<any>(null);
  const userControlRef = useRef(userControl);
  useEffect(() => {
    userControlRef.current = userControl;
  }, [userControl]);

  // Web Research (Zero-API DuckDuckGo + Reader)
  const [researchQuery, setResearchQuery] = useState('');
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchHits, setResearchHits] = useState<Array<{ title: string; url: string; snippet: string }>>([]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialUrl) {
      if (initialUrl.includes('proton')) {
        setActiveBrowserTabId('tab-proton');
        setUrlBar(initialUrl);
      } else {
        const targetId = activeBrowserTabId === 'tab-proton' ? 'tab-1' : activeBrowserTabId;
        const host = (() => {
          try {
            return new URL(initialUrl).hostname.replace(/^www\./, '');
          } catch {
            return initialUrl;
          }
        })();
        setActiveBrowserTabId(targetId);
        setBrowserTabs((prev) => prev.map((t) => (t.id === targetId ? { ...t, url: initialUrl, title: host } : t)));
        setUrlBar(initialUrl);
        try {
          if (webviewRef.current?.loadURL) webviewRef.current.loadURL(initialUrl);
        } catch {
          // webview may still be mounting; src prop handles initial load
        }
      }
      setTab('browser');
    }
  }, [initialUrl]);

  // React to live companion computer actions: automatically take browser control, navigate, scroll, or open files/terminal
  useEffect(() => {
    if (!liveAction) return;
    if (liveAction.action === 'idle') {
      setUserControl(true);
      setBrowserActionLabel(`${personaName} finished browsing`);
      return;
    }
    if (liveAction.label) {
      setBrowserActionLabel(liveAction.label);
    }
    if (liveAction.action === 'browse' || liveAction.action === 'search') {
      setTab('browser');
      if (liveAction.status === 'running') {
        setUserControl(false);
      }
      if (liveAction.action === 'search') {
        if (liveAction.query) setResearchQuery(liveAction.query);
        setResearchLoading(liveAction.status === 'running');
        if (liveAction.results) setResearchHits(liveAction.results);
      }
      if (liveAction.url && /^https?:\/\//.test(liveAction.url)) {
        const u = liveAction.url;
        const host = (() => {
          try {
            return new URL(u).hostname.replace(/^www\./, '');
          } catch {
            return u;
          }
        })();
        const targetId = activeBrowserTabId === 'tab-proton' ? 'tab-1' : activeBrowserTabId;
        setActiveBrowserTabId(targetId);
        setBrowserTabs((prev) => prev.map((t) => (t.id === targetId ? { ...t, url: u, title: host } : t)));
        setUrlBar(u);
        try {
          if (webviewRef.current?.loadURL) webviewRef.current.loadURL(u);
        } catch {
          // webview will pick up updated src prop
        }
      }
      if (liveAction.status === 'done') {
        // Gentle reading scroll so the user can watch the companion scan the page, then hand control back
        const t1 = window.setTimeout(() => {
          try {
            webviewRef.current?.executeJavaScript?.('window.scrollBy({ top: 340, behavior: "smooth" });');
          } catch {
            // ignore
          }
        }, 700);
        const t2 = window.setTimeout(() => {
          setUserControl(true);
        }, 2400);
        return () => {
          window.clearTimeout(t1);
          window.clearTimeout(t2);
        };
      }
    } else if (liveAction.action === 'click' && liveAction.target) {
      setTab('browser');
      setUserControl(false);
      const q = JSON.stringify(liveAction.target.toLowerCase());
      try {
        webviewRef.current?.executeJavaScript?.(`(() => {
          const needle = ${q};
          const els = [...document.querySelectorAll('a, button, [role="button"], input[type="submit"], summary')];
          const hit = els.find(el => ((el.innerText || el.getAttribute('aria-label') || el.title || el.value || '').trim().toLowerCase()).includes(needle));
          if (!hit) return false;
          hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const prev = hit.style.outline;
          hit.style.outline = '3px solid #c86446';
          setTimeout(() => { hit.style.outline = prev; hit.click(); }, 450);
          return true;
        })()`);
      } catch {
        // ignore
      }
    } else if (liveAction.action === 'type' && liveAction.target && typeof liveAction.value === 'string') {
      setTab('browser');
      setUserControl(false);
      const fq = JSON.stringify(liveAction.target.toLowerCase());
      const vq = JSON.stringify(liveAction.value);
      try {
        webviewRef.current?.executeJavaScript?.(`(() => {
          const needle = ${fq};
          const val = ${vq};
          const els = [...document.querySelectorAll('input:not([type="hidden"]), textarea, [contenteditable="true"]')];
          const hit = els.find(el => ((el.placeholder || el.getAttribute('aria-label') || el.name || el.id || '').toLowerCase()).includes(needle)) || els[0];
          if (!hit) return false;
          hit.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const prev = hit.style.outline;
          hit.style.outline = '3px solid #c86446';
          hit.focus();
          if (hit.isContentEditable) {
            hit.textContent = val;
          } else {
            hit.value = val;
          }
          hit.dispatchEvent(new Event('input', { bubbles: true }));
          hit.dispatchEvent(new Event('change', { bubbles: true }));
          setTimeout(() => { hit.style.outline = prev; }, 700);
          return true;
        })()`);
      } catch {
        // ignore
      }
    } else if (liveAction.action === 'scroll') {
      setTab('browser');
      setUserControl(false);
      const delta = liveAction.direction === 'up' ? -460 : 460;
      try {
        webviewRef.current?.executeJavaScript?.(`window.scrollBy({ top: ${delta}, behavior: "smooth" });`);
      } catch {
        // ignore
      }
    } else if (liveAction.action === 'write_file' && liveAction.path) {
      setTab('files');
      refreshFiles().then(() => openFile(liveAction.path!)).catch(() => {});
    } else if (liveAction.action === 'run_python') {
      setTab('terminal');
      const out = [liveAction.stdout, liveAction.stderr].filter(Boolean).join('\n').trim() || '(no output)';
      setTermOutput(out);
    }
  }, [liveAction]);

  const activeBrowserTab = browserTabs.find((t) => t.id === activeBrowserTabId) || browserTabs[0];

  // Keep URL bar, tab title, and loading state live with Electron <webview> events
  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv || tab !== 'browser') return;
    const syncNav = (ev: any) => {
      const nextUrl = typeof ev?.url === 'string' ? ev.url : '';
      if (!nextUrl || !/^https?:\/\//.test(nextUrl)) return;
      setUrlBar(nextUrl);
      const host = (() => {
        try {
          return new URL(nextUrl).hostname.replace(/^www\./, '');
        } catch {
          return nextUrl;
        }
      })();
      setBrowserTabs((prev) =>
        prev.map((t) => (t.id === activeBrowserTabId ? { ...t, url: nextUrl, title: t.id === 'tab-proton' ? 'Proton Mail' : host } : t))
      );
    };
    const onTitle = (ev: any) => {
      const nextTitle = typeof ev?.title === 'string' ? ev.title.trim() : '';
      if (!nextTitle) return;
      setBrowserTabs((prev) =>
        prev.map((t) => (t.id === activeBrowserTabId && t.id !== 'tab-proton' ? { ...t, title: nextTitle.slice(0, 28) } : t))
      );
    };
    const onStart = () => setBrowserLoading(true);
    const onStop = () => setBrowserLoading(false);
    const onFinish = () => {
      setBrowserLoading(false);
      if (!userControlRef.current) {
        window.setTimeout(() => {
          try {
            wv.executeJavaScript?.('window.scrollBy({ top: 300, behavior: "smooth" });');
          } catch {
            // ignore
          }
        }, 500);
      }
    };
    wv.addEventListener?.('did-navigate', syncNav);
    wv.addEventListener?.('did-navigate-in-page', syncNav);
    wv.addEventListener?.('page-title-updated', onTitle);
    wv.addEventListener?.('did-start-loading', onStart);
    wv.addEventListener?.('did-stop-loading', onStop);
    wv.addEventListener?.('did-finish-load', onFinish);
    return () => {
      wv.removeEventListener?.('did-navigate', syncNav);
      wv.removeEventListener?.('did-navigate-in-page', syncNav);
      wv.removeEventListener?.('page-title-updated', onTitle);
      wv.removeEventListener?.('did-start-loading', onStart);
      wv.removeEventListener?.('did-stop-loading', onStop);
      wv.removeEventListener?.('did-finish-load', onFinish);
    };
  }, [tab, activeBrowserTabId, personaId]);

  const refreshFiles = useCallback(async () => {
    try {
      const res = await api.computerList(personaId);
      setRootPath(res.root);
      setFiles(res.files);
    } catch {
      // ignore
    }
  }, [personaId]);

  useEffect(() => {
    refreshFiles();
    setActiveFile('');
    setFileContent('');
  }, [personaId, refreshFiles]);

  const openFile = async (path: string) => {
    const res = await api.computerRead(personaId, path);
    if (res.ok) {
      setActiveFile(path);
      setFileContent(res.content);
    }
  };

  const saveCurrentFile = async () => {
    if (!activeFile) return;
    await api.computerWrite(personaId, activeFile, fileContent);
    setStatusMsg(`Saved ${activeFile}`);
    setTimeout(() => setStatusMsg(''), 2000);
    refreshFiles();
  };

  const createFile = async () => {
    const clean = newFilePath.trim();
    if (!clean) return;
    await api.computerWrite(personaId, clean, `# ${clean.split('/').pop()}\n\n`);
    await refreshFiles();
    await openFile(clean);
  };

  const runCommand = async () => {
    if (!cmdInput.trim()) return;
    setRunning(true);
    try {
      const res = await api.computerExec(personaId, cmdInput, execMode);
      setTermOutput(
        [res.stdout?.trimEnd(), res.stderr ? `[stderr]\n${res.stderr.trimEnd()}` : '', `[exit ${res.exit_code}]`]
          .filter(Boolean)
          .join('\n')
      );
      refreshFiles();
    } catch (err: any) {
      setTermOutput(`Error: ${err?.message || err}`);
    } finally {
      setRunning(false);
    }
  };

  const navigateActiveTab = (rawUrl: string) => {
    let target = rawUrl.trim();
    if (!target) return;
    if (!target.startsWith('http://') && !target.startsWith('https://')) {
      if (target.includes('.') && !target.includes(' ')) {
        target = `https://${target}`;
      } else {
        target = `https://duckduckgo.com/?q=${encodeURIComponent(target)}`;
      }
    }
    setUrlBar(target);
    const host = (() => {
      try {
        return new URL(target).hostname.replace(/^www\./, '');
      } catch {
        return target;
      }
    })();
    setBrowserActionLabel(`Viewing ${host}`);
    setBrowserTabs((prev) =>
      prev.map((t) => (t.id === activeBrowserTabId ? { ...t, url: target, title: host } : t))
    );
  };

  const runWebResearch = async () => {
    if (!researchQuery.trim()) return;
    setResearchLoading(true);
    try {
      const res = await api.computerSearch(researchQuery.trim());
      setResearchHits(res.results || []);
    } finally {
      setResearchLoading(false);
    }
  };

  const activeHost = (() => {
    try {
      return new URL(activeBrowserTab.url).hostname.replace(/^www\./, '');
    } catch {
      return activeBrowserTab.url;
    }
  })();

  return (
    <div className="computer-panel">
      {/* Top computer / browser bar */}
      <div className="muse-browser-topbar">
        <div className="browser-top-left">
          <div className="browser-top-title">
            {tab === 'browser' ? browserActionLabel : `${personaName}'s Computer`}
          </div>
          <div className="browser-top-sub">
            {tab === 'browser'
              ? `${userControl ? 'Interactive' : 'Working'} · ${activeHost}`
              : 'Private local sandbox · survives restarts'}
          </div>
        </div>
        <div className="browser-top-right">
          {tab === 'browser' && !userControl && (
            <button
              className="browser-stop-btn"
              onClick={() => {
                webviewRef.current?.stop?.();
                onStopAgent?.();
                setUserControl(true);
                setBrowserActionLabel('Stopped — under your control');
              }}
            >
              <CircleStop size={14} /> Stop
            </button>
          )}
          {tab === 'browser' && (
            <button
              className="muse-blue-btn"
              style={{ height: 32, padding: '0 13px', fontSize: 12.5 }}
              onClick={() => setUserControl((v) => !v)}
            >
              {userControl ? 'Browser under your control' : 'Take control of the browser'}
            </button>
          )}
          <button className="fmt-btn" onClick={onClose} title="Close">
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Mode Switcher Strip (Browser · Research · Files · Terminal · Proton Mail shortcut) */}
      <div className="computer-mode-strip">
        <button
          className={`fmt-btn ${tab === 'browser' ? 'fmt-btn--active' : ''}`}
          onClick={() => setTab('browser')}
        >
          <Globe size={14} /> Browser
        </button>
        <button
          className={`fmt-btn ${tab === 'research' ? 'fmt-btn--active' : ''}`}
          onClick={() => setTab('research')}
        >
          <Search size={14} /> Research
        </button>
        <button
          className={`fmt-btn ${tab === 'files' ? 'fmt-btn--active' : ''}`}
          onClick={() => setTab('files')}
        >
          <FolderOpen size={14} /> Files
        </button>
        <button
          className={`fmt-btn ${tab === 'terminal' ? 'fmt-btn--active' : ''}`}
          onClick={() => setTab('terminal')}
        >
          <Terminal size={14} /> Terminal
        </button>
        <button
          className="fmt-btn"
          style={{ marginLeft: 'auto' }}
          onClick={() => {
            setTab('browser');
            setActiveBrowserTabId('tab-proton');
            setUrlBar('https://mail.proton.me');
          }}
          title="Open Proton Mail (no phone number required)"
        >
          <Mail size={14} /> Proton Mail
        </button>
      </div>

      {/* 1. REAL CHROMIUM BROWSER TAB (with per-companion persistent session!) */}
      {tab === 'browser' && (
        <div className="computer-browser-pane">
          <div className="browser-tabs-strip">
            {browserTabs.map((bt) => (
              <div
                key={bt.id}
                className={`browser-tab-pill ${bt.id === activeBrowserTabId ? 'browser-tab-pill--active' : ''}`}
              >
                <button
                  className="browser-tab-label"
                  onClick={() => {
                    setActiveBrowserTabId(bt.id);
                    setUrlBar(bt.url);
                  }}
                >
                  <Globe size={12} />
                  <span className="truncate">{bt.title}</span>
                </button>
                {browserTabs.length > 1 && (
                  <button
                    className="browser-tab-x"
                    onClick={() => {
                      const next = browserTabs.filter((x) => x.id !== bt.id);
                      setBrowserTabs(next);
                      if (bt.id === activeBrowserTabId && next[0]) {
                        setActiveBrowserTabId(next[0].id);
                        setUrlBar(next[0].url);
                      }
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            ))}
            <button
              className="fmt-btn"
              title="New tab"
              onClick={() => {
                const nid = `tab-${Date.now()}`;
                setBrowserTabs((prev) => [...prev, { id: nid, title: 'duckduckgo.com', url: 'https://duckduckgo.com' }]);
                setActiveBrowserTabId(nid);
                setUrlBar('https://duckduckgo.com');
              }}
            >
              <Plus size={14} />
            </button>
          </div>

          <div className="browser-nav-bar">
            <button className="fmt-btn" onClick={() => webviewRef.current?.goBack?.()} title="Back">
              <ArrowLeft size={14} />
            </button>
            <button className="fmt-btn" onClick={() => webviewRef.current?.goForward?.()} title="Forward">
              <ArrowRight size={14} />
            </button>
            <button className="fmt-btn" onClick={() => webviewRef.current?.reload?.()} title="Reload">
              <RotateCw size={13} className={browserLoading ? 'spin-ic' : ''} />
            </button>
            <input
              className="browser-url-input"
              value={urlBar}
              onChange={(e) => setUrlBar(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') navigateActiveTab(urlBar);
              }}
              placeholder="Search or enter URL (e.g. mail.proton.me, reddit.com)..."
            />
            <button
              className="fmt-btn"
              title={`Share this page with ${personaName}`}
              aria-label={`Share this page with ${personaName}`}
              onClick={async () => {
                // "Sign in" connectors: you choose what your companion sees, one page at a time.
                try {
                  const page: { title: string; url: string; text: string } = await webviewRef.current?.executeJavaScript(
                    '({ title: document.title, url: location.href, text: (document.querySelector("main") || document.body).innerText.slice(0, 6000) })',
                  );
                  if (!page) return;
                  onSendResearchToChat?.(
                    `Here's the page I have open, "${page.title}" (${page.url}):\n\n${page.text.trim().slice(0, 3500)}\n\nPlease read it and help me with it.`,
                  );
                } catch {
                  /* page not ready yet */
                }
              }}
            >
              <MessageSquareShare size={14} />
            </button>
          </div>

          {/* Electron <webview> loads Reddit, Proton Mail, and any site with persistent per-companion cookies */}
          <div
            style={{
              position: 'relative',
              flex: 1,
              minHeight: 0,
              display: 'flex',
              outline: userControl ? 'none' : '2px solid var(--accent-solid, #c86446)',
              outlineOffset: '-2px',
              borderRadius: 6,
              overflow: 'hidden',
            }}
          >
            {React.createElement('webview', {
              ref: webviewRef,
              src: activeBrowserTab.url,
              partition: `persist:muse_${personaId}`,
              className: 'comp-browser-frame',
              allowpopups: 'true',
              style: { pointerEvents: userControl ? 'auto' : 'none', flex: 1 },
            })}
            {!userControl && (
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  bottom: 14,
                  transform: 'translateX(-50%)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '7px 14px',
                  borderRadius: 999,
                  background: 'rgba(20, 17, 16, 0.9)',
                  color: '#f4ece4',
                  border: '1px solid rgba(255, 238, 224, 0.18)',
                  fontSize: 12.5,
                  fontWeight: 500,
                  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
                  pointerEvents: 'none',
                  zIndex: 10,
                  maxWidth: '90%',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: 'var(--accent-solid, #c86446)',
                    flexShrink: 0,
                  }}
                />
                <span>{browserActionLabel}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. LIVE WEB RESEARCH TAB (Zero-API DuckDuckGo Search + Read Page + Hand to the local model) */}
      {tab === 'research' && (
        <div className="research-pane">
          <div className="comp-editor-bar">
            <input
              className="text-input"
              value={researchQuery}
              onChange={(e) => setResearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runWebResearch();
              }}
              placeholder="Search the web for research (zero API)..."
            />
            <button
              className="muse-blue-btn"
              style={{ height: 30, fontSize: 12 }}
              onClick={runWebResearch}
              disabled={researchLoading}
            >
              <Search size={13} /> {researchLoading ? 'Searching...' : 'Search'}
            </button>
          </div>
          <div className="research-results">
            {researchHits.length === 0 && (
              <div className="comp-empty">
                Search any topic above to pull live web results, open pages in {personaName}&apos;s browser, or send research straight to {personaName} in Chat.
              </div>
            )}
            {researchHits.map((hit, idx) => (
              <div key={idx} className="research-card">
                <div className="research-title">{hit.title}</div>
                <div className="research-url">{hit.url}</div>
                <p className="research-snippet">{hit.snippet}</p>
                <div className="row-gap">
                  <button
                    className="secondary-btn"
                    onClick={() => {
                      setTab('browser');
                      navigateActiveTab(hit.url);
                    }}
                  >
                    <Globe size={12} /> Open in Browser
                  </button>
                  {onSendResearchToChat && (
                    <button
                      className="secondary-btn"
                      onClick={async () => {
                        const page = await api.computerBrowse(hit.url);
                        onSendResearchToChat(
                          `Here is research I found from "${hit.title}" (${hit.url}):\n\n${(page.text || hit.snippet).slice(0, 1400)}\n\nPlease summarize the key takeaways and save any important points.`
                        );
                      }}
                    >
                      <Monitor size={12} /> Send to {personaName}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. PERSISTENT LOCAL FILES TAB */}
      {tab === 'files' && (
        <div className="computer-files-layout">
          <div className="computer-sidebar">
            <div className="comp-subhead">
              <span>Storage ({files.length})</span>
              <button className="icon-btn" onClick={refreshFiles} title="Refresh">
                <RefreshCw size={13} />
              </button>
            </div>
            <div className="input-row" style={{ padding: '0 8px 8px' }}>
              <input
                className="text-input"
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                placeholder="Notes/file.md"
              />
              <button className="icon-btn" onClick={createFile} title="Create file">
                <Plus size={14} />
              </button>
            </div>
            <div className="comp-file-list">
              {files.map((f) => (
                <div
                  key={f.path}
                  className={`comp-file-row ${activeFile === f.path ? 'comp-file-row--active' : ''}`}
                >
                  <button className="comp-file-btn" onClick={() => openFile(f.path)}>
                    <FileText size={13} />
                    <span className="truncate">{f.path}</span>
                  </button>
                  <button
                    className="icon-btn"
                    onClick={async () => {
                      await api.computerDelete(personaId, f.path);
                      if (activeFile === f.path) {
                        setActiveFile('');
                        setFileContent('');
                      }
                      refreshFiles();
                    }}
                    title="Delete"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
            <div className="comp-root-hint" title={rootPath}>
              100% private · survives restarts
            </div>
          </div>

          <div className="computer-editor-pane">
            {activeFile ? (
              <>
                <div className="comp-editor-bar">
                  <span className="truncate">{activeFile}</span>
                  <div className="row-gap">
                    {statusMsg && <span className="item-sub">{statusMsg}</span>}
                    <button
                      className="muse-pill-btn muse-pill-btn--primary"
                      style={{ height: 28, fontSize: 12 }}
                      onClick={saveCurrentFile}
                    >
                      <Save size={13} /> Save
                    </button>
                  </div>
                </div>
                <textarea
                  className="notes-editor"
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                />
              </>
            ) : (
              <div className="comp-empty">
                Select a file on the left, create a new one, or ask {personaName} in Chat to write a file or run Python.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. SANDBOXED TERMINAL TAB */}
      {tab === 'terminal' && (
        <div className="computer-term-pane">
          <div className="comp-editor-bar">
            <div className="row-gap">
              <button
                className={`chip-btn ${execMode === 'python' ? 'chip-btn--active' : ''}`}
                onClick={() => setExecMode('python')}
              >
                Python
              </button>
              <button
                className={`chip-btn ${execMode === 'shell' ? 'chip-btn--active' : ''}`}
                onClick={() => setExecMode('shell')}
              >
                PowerShell
              </button>
            </div>
            <button
              className="muse-pill-btn muse-pill-btn--primary"
              style={{ height: 28, fontSize: 12 }}
              onClick={runCommand}
              disabled={running}
            >
              <Play size={12} /> {running ? 'Running...' : 'Run'}
            </button>
          </div>
          <textarea
            className="term-input"
            rows={5}
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder={execMode === 'python' ? 'Write Python to run inside this computer...' : 'Enter PowerShell command...'}
          />
          <pre className="term-output">{termOutput || `Ready inside ${rootPath || 'sandbox'}`}</pre>
        </div>
      )}
    </div>
  );
};
