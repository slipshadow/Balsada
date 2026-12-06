import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Download, Pause, Search } from 'lucide-react';
import { api, type HfDownload, type HfFile } from '../api';

const SUGGESTED = ['Qwen3 8B', 'Gemma 3 4B', 'Llama 3.1 8B Instruct', 'Mistral Nemo', 'Phi 4 mini'];

const gb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`);
const busy = (d: HfDownload) => d.status === 'queued' || d.status === 'checking' || d.status === 'downloading';

/** Search Hugging Face for GGUF models and download one straight into Balsada's models folder. */
export function ModelDownloader({ onModelsChanged }: { onModelsChanged: () => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<{ id: string; downloads: number | null }[] | null>(null);
  const [repo, setRepo] = useState<{ repo: string; files: HfFile[]; recommended: string; ram: number; image?: boolean; image_dir?: string } | null>(null);
  const [jobs, setJobs] = useState<HfDownload[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  const refreshJobs = () =>
    api
      .hfDownloads()
      .then((s) => {
        setJobs((old) => {
          if (old.some(busy) && s.downloads.some((d) => d.status === 'done' && old.find((o) => o.key === d.key && busy(o))))
            onModelsChanged();
          return s.downloads;
        });
      })
      .catch(() => {});

  useEffect(() => {
    refreshJobs();
  }, []);
  const anyBusy = jobs.some(busy);
  useEffect(() => {
    if (!anyBusy) return;
    const t = setInterval(refreshJobs, 1500);
    return () => clearInterval(t);
  }, [anyBusy]);

  const run = async (fn: () => Promise<void>) => {
    setLoading(true);
    setErr('');
    try {
      await fn();
    } catch (e: any) {
      setErr(e.message || String(e));
    } finally {
      setLoading(false);
    }
  };
  const search = (text: string) =>
    text.trim() &&
    run(async () => {
      (document.activeElement as HTMLElement | null)?.blur(); // close the suggestion popup so it can't eat the next click
      setRepo(null);
      const r = await api.hfSearch(text.trim());
      setResults(r.results);
      if (r.results.length === 1 && text.includes('/')) await open(r.results[0].id);
    });
  const open = async (id: string) => {
    const r = await api.hfFiles(id);
    setRepo(r);
  };
  const get = (file: string) =>
    repo &&
    run(async () => {
      await api.hfDownload(repo.repo, file);
      await refreshJobs();
    });

  return (
    <>
      <label className="field-label">Download a model</label>
      <p className="muted-sm">From Hugging Face, free, no account needed. Chat models run on Balsada's own engine; image models (FLUX, SDXL) go into Balsada's models folder.</p>
      <div className="input-row">
        <input
          className="text-input"
          placeholder="Search, e.g. qwen3 8b, or paste a Hugging Face link"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && search(q)}
          list="hf-suggest"
          aria-label="Search Hugging Face for a model"
        />
        <datalist id="hf-suggest">
          {SUGGESTED.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <button className="secondary-btn" onClick={() => search(q)} disabled={!q.trim() || loading}>
          <Search size={14} /> {loading ? 'Searching…' : 'Search'}
        </button>
      </div>
      {err && <p className="muted-sm">{err}</p>}

      {repo ? (
        <div className="hf-list">
          <button className="hf-row hf-row--back" onClick={() => setRepo(null)}>
            <ArrowLeft size={14} /> <strong>{repo.repo}</strong>
          </button>
          {repo.files.length === 0 && <p className="muted-sm">No model files Balsada can use in this repo.</p>}
          {repo.image && repo.files.length > 0 && (
            <p className="muted-sm">Image model: files go into Balsada's models folder ({repo.image_dir}). Get the diffusion model plus a text encoder and VAE.</p>
          )}
          {repo.files.map((f) => {
            const tooBig = repo.ram > 0 && f.size > repo.ram * 0.8;
            const job = jobs.find((j) => j.key === `${repo.repo}/${f.file}`);
            return (
              <div key={f.file} className="hf-row">
                <span className="hf-name" title={f.file}>
                  {f.name}
                  {f.file === repo.recommended && <em className="hf-tag">recommended</em>}
                  {f.folder && <em className="hf-tag">{f.folder.replace('_', ' ')}</em>}
                  {tooBig && <em className="hf-tag hf-tag--warn">bigger than your memory</em>}
                </span>
                <span className="hf-size">{gb(f.size)}</span>
                {f.downloaded || job?.status === 'done' ? (
                  <span className="hf-size">
                    <Check size={14} /> Have it
                  </span>
                ) : (
                  <button className="secondary-btn" onClick={() => get(f.file)} disabled={loading || (!!job && busy(job))}>
                    <Download size={14} /> {job?.status === 'paused' || job?.status === 'error' ? 'Resume' : 'Get'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        results && (
          <div className="hf-list">
            {results.length === 0 && <p className="muted-sm">Nothing found. Try a shorter name.</p>}
            {results.map((r) => (
              <button key={r.id} className="hf-row" onClick={() => run(() => open(r.id))}>
                <span className="hf-name">{r.id}</span>
                {r.downloads != null && <span className="hf-size">{r.downloads.toLocaleString()} downloads</span>}
              </button>
            ))}
          </div>
        )
      )}

      {jobs.map((d) => (
        <div key={d.key} className="hf-job">
          <div className="hf-row">
            <span className="hf-name" title={d.repo}>
              {d.name}
            </span>
            <span className="hf-size">
              {d.status === 'downloading'
                ? `${d.progress}% · ${gb(d.done)} of ${gb(d.total)}${d.speed ? ` · ${gb(d.speed)}/s` : ''}`
                : d.status === 'done'
                  ? 'Ready'
                  : d.status}
            </span>
            {busy(d) && (
              <button className="icon-btn" title="Pause" onClick={() => api.hfPause(d.key).then(refreshJobs)}>
                <Pause size={14} />
              </button>
            )}
          </div>
          {busy(d) && (
            <div className="glimmer-bar">
              <div className="glimmer-bar-fill" style={{ width: `${d.progress}%` }} />
            </div>
          )}
          {d.detail && d.status !== 'downloading' && <p className="muted-sm">{d.detail}</p>}
        </div>
      ))}
    </>
  );
}
