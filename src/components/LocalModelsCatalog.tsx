import { useEffect, useState } from 'react';
import { Check, Cpu, Download, ImageIcon, MemoryStick, Pause, RefreshCw, Trash2, TriangleAlert, Zap } from 'lucide-react';
import { api, type CatalogModel, type HfDownload, type ModelCatalog } from '../api';

const gb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`);
const busy = (d?: HfDownload) => !!d && (d.status === 'queued' || d.status === 'checking' || d.status === 'downloading');
const ctx = (n?: number) => (!n ? '' : n >= 1024 * 1024 ? `Up to ${Math.round(n / 1024 / 1024)}M context` : `Up to ${Math.round(n / 1024)}K context`);
const jobKey = (m: CatalogModel) => (m.kind === 'image' ? `catalog/${m.id}` : `${m.repo}/${m.file}`);

const FIT = {
  gpu: { label: 'Fits your graphics card', cls: 'lm-tag--good', Icon: Zap },
  ram: { label: 'Uses system RAM', cls: 'lm-tag--warn', Icon: MemoryStick },
  too_big: { label: 'Too big for this machine', cls: 'lm-tag--bad', Icon: TriangleAlert },
  unknown: { label: "Couldn't check", cls: '', Icon: TriangleAlert },
} as const;

/** One-click downloads of hand-picked local models: chat models for Balsada, FLUX image models. */
export function LocalModelsCatalog({ onModelsChanged, onToast }: { onModelsChanged: () => void; onToast: (m: string) => void }) {
  const [cat, setCat] = useState<ModelCatalog | null>(null);
  const [jobs, setJobs] = useState<HfDownload[]>([]);
  const [checking, setChecking] = useState(false);
  const [err, setErr] = useState('');

  const load = (refresh = false) => {
    setChecking(true);
    return api
      .modelCatalog(refresh)
      .then((c) => {
        setCat(c);
        setErr('');
      })
      .catch((e) => setErr(e.message || String(e)))
      .finally(() => setChecking(false));
  };
  const refreshJobs = () =>
    api
      .hfDownloads()
      .then((s) =>
        setJobs((old) => {
          const finished = s.downloads.some((d) => d.status === 'done' && busy(old.find((o) => o.key === d.key)));
          if (finished) {
            onModelsChanged();
            void load();
          }
          return s.downloads;
        }),
      )
      .catch(() => {});

  useEffect(() => {
    void load();
    void refreshJobs();
  }, []);
  // the server answers from its saved list and checks Hugging Face in the background; pick that up when it lands
  useEffect(() => {
    if (!cat?.refreshing) return;
    const t = setTimeout(() => void load(), 8000);
    return () => clearTimeout(t);
  }, [cat]);
  const anyBusy = jobs.some(busy);
  useEffect(() => {
    if (!anyBusy) return;
    const t = setInterval(refreshJobs, 1500);
    return () => clearInterval(t);
  }, [anyBusy]);

  const get = async (m: CatalogModel) => {
    try {
      await api.catalogDownload(m.id);
      await refreshJobs();
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };
  const remove = async (m: CatalogModel) => {
    const where = 'this computer';
    if (!window.confirm(`Delete ${m.name} (${gb(m.size)}) from ${where}? You can download it again later.`)) return;
    try {
      await api.catalogRemove(m.id);
      onModelsChanged();
      await load();
      onToast(`Deleted ${m.name}`);
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  const hw = cat?.hardware;
  const row = (m: CatalogModel) => {
    const job = jobs.find((j) => j.key === jobKey(m));
    const fit = FIT[m.fit] || FIT.unknown;
    const have = m.downloaded || job?.status === 'done';
    return (
      <li key={m.id} className="lm-row">
        <div className="lm-main">
          <strong className="lm-name">{m.name}</strong>
          <span className="lm-blurb">{m.error || m.blurb}</span>
          <span className="lm-tags">
            {m.kind === 'image' && (
              <span className="lm-tag">
                <ImageIcon size={12} /> Makes images
              </span>
            )}
            {!m.error && (
              <span className={`lm-tag ${fit.cls}`}>
                <fit.Icon size={12} /> {fit.label}
              </span>
            )}
            {m.context ? <span className="lm-tag">{ctx(m.context)}</span> : null}
            {m.quant && <span className="lm-tag lm-tag--quiet">{m.quant}</span>}
          </span>
          {busy(job) && job && (
            <span className="lm-progress">
              <span className="glimmer-bar">
                <span className="glimmer-bar-fill" style={{ width: `${job.progress}%` }} />
              </span>
              <span className="lm-progress__text">
                {job.status === 'downloading'
                  ? `${job.progress}% · ${gb(job.done)} of ${gb(job.total)}${job.speed ? ` · ${gb(job.speed)}/s` : ''}`
                  : job.detail || 'Starting…'}
              </span>
            </span>
          )}
          {job && !busy(job) && job.status !== 'done' && job.detail && <span className="lm-blurb">{job.detail}</span>}
        </div>
        <div className="lm-act">
          {have ? (
            <>
              <span className="set-pill is-ok">
                <Check size={12} /> Downloaded
              </span>
              <button className="set-icon-btn" onClick={() => remove(m)} aria-label={`Delete ${m.name}`} title="Delete">
                <Trash2 size={15} />
              </button>
            </>
          ) : busy(job) && job ? (
            <button className="set-btn set-btn--ghost" onClick={() => api.hfPause(job.key).then(refreshJobs)}>
              <Pause size={14} /> Pause
            </button>
          ) : (
            <button
              className="set-btn set-btn--ghost lm-get"
              onClick={() => get(m)}
              disabled={!!m.error || !m.size || m.fit === 'too_big'}
              title={m.fit === 'too_big' ? 'This model needs more memory than this computer has' : undefined}
            >
              <Download size={14} /> {job?.status === 'paused' || job?.status === 'error' ? 'Resume' : 'Download'}
              {m.size ? ` · ${gb(m.size)}` : ''}
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="lm">
      <div className="lm-head">
        <span className="lm-hw">
          <Cpu size={14} />
          {hw
            ? `${hw.gpu ? `${hw.gpu.replace(/^NVIDIA GeForce /, '')} · ${gb(hw.vram)} graphics memory · ` : ''}${Math.round(hw.ram / 1024 ** 3)} GB RAM`
            : 'Checking this computer…'}
        </span>
        <button className="set-btn set-btn--ghost" onClick={() => load(true)} disabled={checking}>
          <RefreshCw size={14} className={checking ? 'spin' : ''} /> {checking && !cat ? 'Checking Hugging Face…' : 'Check again'}
        </button>
      </div>
      {err && <p className="set-hint">{err}</p>}
      {!cat && !err && <p className="set-hint">Looking up sizes on Hugging Face. The first time takes about a minute.</p>}

      {cat && (
        <>
          <h4 className="lm-section">Chat models</h4>
          <ul className="lm-list">{cat.chat.map(row)}</ul>

          <h4 className="lm-section">Image models</h4>
          <p className="set-hint">
            {`FLUX downloads into Balsada's models folder: ${cat.hardware.image_dir}`}
          </p>
          <ul className="lm-list">{cat.image.map(row)}</ul>
        </>
      )}
    </div>
  );
}
