import { useEffect, useState } from 'react';
import { Download, ExternalLink, Play } from 'lucide-react';
import { api, type LmStudioStatus } from '../api';

const SUGGESTED = ['qwen3-8b', 'qwen3-4b', 'google/gemma-3-4b', 'meta-llama-3.1-8b-instruct'];

function openLink(url: string) {
  if (window.museDesktop?.openExternal) window.museDesktop.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}

/** LM Studio at a glance: is it running, start it, download models through it. */
export function LmStudioCard({ onModelsChanged }: { onModelsChanged: () => void }) {
  const [st, setSt] = useState<LmStudioStatus | null>(null);
  const [model, setModel] = useState('');
  const [err, setErr] = useState('');

  const refresh = () =>
    api
      .lmStudio()
      .then((s) => {
        setSt((old) => {
          if (old && (!old.server && s.server)) onModelsChanged();
          if (old && old.downloads.some((d) => d.status === 'downloading') && !s.downloads.some((d) => d.status === 'downloading'))
            onModelsChanged();
          return s;
        });
        setErr('');
      })
      .catch((e) => setErr(e.message || String(e)));

  useEffect(() => {
    refresh();
  }, []);
  const busy = !!st && (st.starting || st.downloads.some((d) => d.status === 'queued' || d.status === 'downloading'));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [busy]);

  const start = async () => {
    try {
      setSt(await api.lmStudioStart());
    } catch (e: any) {
      setErr(e.message || String(e));
    }
  };
  const download = async (name: string) => {
    if (!name.trim()) return;
    try {
      await api.lmStudioDownload(name.trim());
      setModel('');
      refresh();
    } catch (e: any) {
      setErr(e.message || String(e));
    }
  };

  const line = !st
    ? 'Checking…'
    : st.server
      ? `Connected · ${st.models.length} model${st.models.length === 1 ? '' : 's'} ready`
      : st.starting
        ? 'Starting LM Studio…'
        : st.damaged
          ? 'Installed, but damaged: some of its files are missing'
          : st.installed
            ? 'Installed, server off'
            : 'Not installed';

  return (
    <>
      <label className="field-label">LM Studio</label>
      <div className="engine-grid">
        <div className={`engine-pill ${st?.server ? 'engine-pill--on' : ''}`}>
          <span className={`dot ${st?.server ? 'dot--green' : 'dot--muted'}`} />
          <span>{line}</span>
        </div>
      </div>
      {(st?.error || err) && <p className="muted-sm">{st?.error || err}</p>}
      <div className="input-row">
        {st && !st.server && st.installed && !st.damaged && (
          <button className="secondary-btn" onClick={start} disabled={st.starting}>
            <Play size={14} /> Start
          </button>
        )}
        {st && (!st.installed || st.damaged) && (
          <button className="secondary-btn" onClick={() => openLink('https://lmstudio.ai/download')}>
            <ExternalLink size={14} /> {st.damaged ? 'Reinstall LM Studio' : 'Get LM Studio'}
          </button>
        )}
      </div>
      {st?.server && (
      <div className="input-row">
        <input
          className="text-input"
          placeholder="Download into LM Studio (e.g. qwen3-8b)"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && download(model)}
          list="lm-suggest"
          aria-label="Model to download with LM Studio"
        />
        <datalist id="lm-suggest">
          {SUGGESTED.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <button className="secondary-btn" onClick={() => download(model)} disabled={!model.trim()}>
          <Download size={14} /> Download
        </button>
      </div>
      )}
      {st?.downloads.map((d) => (
        <p key={d.model} className="muted-sm">
          {d.model}: {d.status === 'downloading' ? `${d.progress}%` : d.status} {d.detail && `· ${d.detail}`}
        </p>
      ))}
    </>
  );
}
