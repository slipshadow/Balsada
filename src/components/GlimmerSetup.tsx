import React, { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCw } from 'lucide-react';
import { api, GlimmerStatus } from '../api';

interface GlimmerSetupProps {
  backendReady: boolean;
  onReady: () => void;
}

const gb = (n: number) => (n / 1024 ** 3).toFixed(1);

function eta(left: number, speed: number): string {
  if (speed <= 0) return '';
  const min = Math.round(left / speed / 60);
  return min < 1 ? 'under a minute left' : min < 90 ? `about ${min} min left` : `about ${Math.round(min / 60)} h left`;
}

/**
 * First-start banner: Balsada fetches its default model (Muse Glimmer quant, llama.cpp server, persona add-ons) by itself.
 * Shows progress, lets the user pause/resume, and hides once everything is in place.
 */
export const GlimmerSetup: React.FC<GlimmerSetupProps> = ({ backendReady, onReady }) => {
  const [st, setSt] = useState<GlimmerStatus | null>(null);
  const wasReady = useRef<boolean | null>(null);

  useEffect(() => {
    if (!backendReady) return;
    let stop = false;
    const tick = async () => {
      try {
        const s = await api.glimmerStatus();
        if (stop) return;
        setSt(s);
        if (wasReady.current === false && s.complete) onReady();   // just finished: refresh models & personas
        wasReady.current = s.complete;
      } catch {
        /* backend restarting */
      }
    };
    tick();
    const id = window.setInterval(tick, 1500);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [backendReady, onReady]);

  if (!st || st.complete) return null;

  const busy = st.state === 'downloading' || st.state === 'checking' || st.state === 'starting';
  const pct = st.total ? Math.min(100, (st.done / st.total) * 100) : 0;
  let line = `Balsada needs ${st.missing.join(', ')} (${gb(st.download_bytes)} GB) to run on this computer.`;
  if (st.state === 'checking') line = `Checking the part of ${st.item} already downloaded...`;
  if (st.state === 'downloading')
    line = `Downloading ${st.item}: ${gb(st.done)} of ${gb(st.total)} GB` +
      (st.speed ? ` · ${(st.speed / 1024 ** 2).toFixed(1)} MB/s · ${eta(st.total - st.done, st.speed)}` : '');
  if (st.state === 'paused') line = `Paused at ${gb(st.done)} of ${gb(st.total)} GB of ${st.item}. It picks up where it stopped.`;

  return (
    <div className="glimmer-setup">
      <Download size={15} />
      <div className="glimmer-setup-main">
        <strong>Getting Balsada ready</strong>
        <span className="glimmer-setup-line">{line}</span>
        {(busy || st.state === 'paused') && (
          <div className="glimmer-bar"><div className="glimmer-bar-fill" style={{ width: `${pct}%` }} /></div>
        )}
        {st.state === 'error' && <span className="glimmer-setup-error">{st.error}</span>}
        <span className="glimmer-setup-where">Saved to {st.models_dir}</span>
      </div>
      {busy ? (
        <button className="secondary-btn" onClick={async () => setSt(await api.glimmerPause())}>
          <Pause size={13} /> Pause
        </button>
      ) : (
        <button className="primary-btn" onClick={async () => setSt(await api.glimmerStart())}>
          {st.state === 'error' ? <RotateCw size={13} /> : <Play size={13} />}{' '}
          {st.state === 'error' ? 'Try again' : st.state === 'paused' ? 'Resume' : 'Download'}
        </button>
      )}
    </div>
  );
};
