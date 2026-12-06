import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Plus, Save, Shuffle, Trash2, X } from 'lucide-react';
import { api, KokoroBase } from '../api';
import { LocalVoice } from '../types';

interface Row {
  base: string;
  weight: number;
}

interface VoiceMixerProps {
  voices: LocalVoice[];
  onSaved: (voiceName: string) => void;
  onClose: () => void;
}

const DEFAULT_TEXT = "Hi, it's me. I just picked out a brand new voice. What do you think?";

/**
 * Blend Kokoro voices into a new one: pick base voices, set how much of each, preview, then save it by name.
 * Saved voices appear in the persona voice list as "kokoro:<name>".
 */
export const VoiceMixer: React.FC<VoiceMixerProps> = ({ voices, onSaved, onClose }) => {
  const [bases, setBases] = useState<KokoroBase[]>([]);
  const [status, setStatus] = useState<{ available: boolean; model_dir: string } | null>(null);
  const [rows, setRows] = useState<Row[]>([
    { base: 'af_heart', weight: 60 },
    { base: 'bf_emma', weight: 40 },
  ]);
  const [onlyFemale, setOnlyFemale] = useState(true);
  const [text, setText] = useState(DEFAULT_TEXT);
  const [speed, setSpeed] = useState(1.0);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'' | 'preview' | 'save'>('');
  const [message, setMessage] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    api.kokoroStatus().then(setStatus).catch(() => setStatus({ available: false, model_dir: '' }));
    api.kokoroBases().then((r) => setBases(r.bases)).catch(() => setBases([]));
  }, []);

  const kokoroVoices = voices.filter((v) => v.engine === 'kokoro');
  const shown = bases.filter((b) => !onlyFemale || b.gender === 'Female');
  const byAccent = useMemo(() => {
    const groups: Record<string, KokoroBase[]> = {};
    for (const b of shown) (groups[b.accent] = groups[b.accent] || []).push(b);
    return groups;
  }, [shown]);

  const total = rows.reduce((s, r) => s + r.weight, 0) || 1;
  const mix = () => {
    const m: Record<string, number> = {};
    for (const r of rows) if (r.weight > 0) m[r.base] = (m[r.base] || 0) + r.weight / total;
    return m;
  };
  const label = (id: string) => {
    const b = bases.find((x) => x.id === id);
    return b ? `${b.label} (${b.accent})` : id;
  };

  const startFrom = (voiceName: string) => {
    const v = kokoroVoices.find((x) => x.name === voiceName);
    if (!v?.mix) return;
    setRows(Object.entries(v.mix).map(([base, w]) => ({ base, weight: Math.round(w * 100) })));
    setMessage(`Started from ${voiceName.replace('kokoro:', '')}.`);
  };

  const surprise = () => {
    const pool = bases.filter((b) => !onlyFemale || b.gender === 'Female');
    if (pool.length < 2) return;
    const n = 2 + Math.floor(Math.random() * 2);
    const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, n);
    setRows(picked.map((b) => ({ base: b.id, weight: 15 + Math.floor(Math.random() * 70) })));
    setMessage('');
  };

  const preview = async () => {
    setBusy('preview');
    setMessage('Making a preview (a few seconds)...');
    try {
      const wav = await api.kokoroPreview(mix(), text, speed);
      const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      audioRef.current?.pause();
      audioRef.current = new Audio(url);
      await audioRef.current.play();
      setMessage('');
    } catch (e: any) {
      setMessage(e?.message || 'Preview failed.');
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      const res = await api.kokoroSave(name.trim(), mix());
      setMessage(`Saved "${res.voice.name}" (${res.voice.accent}).`);
      onSaved('kokoro:' + res.voice.name);
      setName('');
    } catch (e: any) {
      setMessage(e?.message || 'Could not save.');
    } finally {
      setBusy('');
    }
  };

  if (status && !status.available) {
    return (
      <div className="mixer-card">
        <div className="mixer-head">
          <strong>Voice Mixer</strong>
          <button className="icon-btn" onClick={onClose}><X size={14} /></button>
        </div>
        <p className="hint-text">
          Kokoro isn't installed. Put the Kokoro multi-lang v1.0 model in {status.model_dir || 'Models/Kokoro'} (or set
          BALSADA_KOKORO_DIR) and restart Balsada.
        </p>
      </div>
    );
  }

  return (
    <div className="mixer-card">
      <div className="mixer-head">
        <strong>Voice Mixer</strong>
        <button className="icon-btn" onClick={onClose} title="Close mixer"><X size={14} /></button>
      </div>

      <label className="field-label">Start from a saved voice (optional)</label>
      <select className="select-input" value="" onChange={(e) => startFrom(e.target.value)}>
        <option value="">Pick one to remix...</option>
        {kokoroVoices.map((v) => (
          <option key={v.name} value={v.name}>{v.name.replace('kokoro:', '')} ({v.accent})</option>
        ))}
      </select>

      <div className="mixer-label-row">
        <label className="field-label">Ingredients</label>
        <label className="mixer-check">
          <input type="checkbox" checked={onlyFemale} onChange={(e) => setOnlyFemale(e.target.checked)} /> female only
        </label>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="mixer-row">
          <select
            className="select-input mixer-base"
            value={r.base}
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, base: e.target.value } : x)))}
          >
            {!shown.some((b) => b.id === r.base) && <option value={r.base}>{label(r.base)}</option>}
            {Object.entries(byAccent).map(([accent, list]) => (
              <optgroup key={accent} label={accent}>
                {list.map((b) => (
                  <option key={b.id} value={b.id}>{b.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={r.weight}
            className="range-input mixer-slider"
            onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, weight: parseInt(e.target.value, 10) } : x)))}
          />
          <span className="mixer-pct">{Math.round((r.weight / total) * 100)}%</span>
          {rows.length > 1 && (
            <button className="icon-btn" onClick={() => setRows(rows.filter((_, j) => j !== i))} title="Remove">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      ))}
      <div className="row-gap">
        {rows.length < 5 && (
          <button
            className="secondary-btn"
            onClick={() => setRows([...rows, { base: shown[0]?.id || 'af_bella', weight: 30 }])}
          >
            <Plus size={13} /> Add voice
          </button>
        )}
        <button className="secondary-btn" onClick={surprise} title="Random blend">
          <Shuffle size={13} /> Surprise me
        </button>
      </div>

      <label className="field-label">Test line</label>
      <input className="text-input" value={text} onChange={(e) => setText(e.target.value)} />
      <label className="field-label">Speed ({speed.toFixed(2)}x)</label>
      <input
        type="range" min={0.6} max={1.6} step={0.05} value={speed} className="range-input"
        onChange={(e) => setSpeed(parseFloat(e.target.value))}
      />
      <button className="secondary-btn" onClick={preview} disabled={busy !== ''}>
        <Play size={13} /> {busy === 'preview' ? 'Making preview...' : 'Preview'}
      </button>

      <label className="field-label">Name your voice</label>
      <div className="input-row">
        <input
          className="text-input flex-1" placeholder="e.g. Velvet Paris" value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary-btn" onClick={save} disabled={busy !== '' || !name.trim()}>
          <Save size={13} /> Save
        </button>
      </div>
      {message && <p className="hint-text">{message}</p>}
    </div>
  );
};
