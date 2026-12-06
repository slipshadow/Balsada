import React, { useEffect, useRef } from 'react';
import { Check, X } from 'lucide-react';
import { BalsadaTheme, FAVOURITE_THEMES, THEMES } from '../themes';

interface ThemePickerProps {
  currentId: string;
  onChoose: (id: string) => void;
  onClose: () => void;
}

/** A small drawing of the Balsada layout in the theme's own colours. */
function ThemeSwatch({ theme }: { theme: BalsadaTheme }) {
  const v = theme.vars;
  return (
    <svg className="theme-swatch" viewBox="0 0 160 100" aria-hidden="true">
      <rect width="160" height="100" fill={v['--bg']} />
      <rect width="160" height="44" fill={v['--banner-bg']} />
      <path d="M0 36 C 40 28 70 30 100 34 S 140 38 160 30 L160 44 L0 44 Z" fill={v['--banner-wave']} />
      <path d="M0 46 C 40 40 70 41 100 43 S 140 45 160 38 L160 100 L0 100 Z" fill={v['--bg']} />
      <rect width="30" height="100" fill={v['--rail-bg']} />
      <rect x="5" y="10" width="20" height="7" rx="3.5" fill={v['--rail-active-bg']} />
      <rect x="7" y="23" width="16" height="3" rx="1.5" fill={v['--rail-muted']} />
      <rect x="7" y="31" width="16" height="3" rx="1.5" fill={v['--rail-muted']} />
      <rect x="7" y="39" width="16" height="3" rx="1.5" fill={v['--rail-muted']} />
      <circle cx="54" cy="34" r="15" fill={v['--disc']} />
      <rect x="76" y="16" width="44" height="7" rx="2" fill={v['--banner-ink']} />
      <circle cx="144" cy="20" r="9" fill={v['--call-bg']} stroke={v['--call-ring']} strokeWidth="1.5" />
      <rect x="42" y="60" width="96" height="4" rx="2" fill={v['--text']} />
      <rect x="42" y="70" width="74" height="4" rx="2" fill={v['--muted']} />
      <rect x="42" y="84" width="104" height="9" rx="4.5" fill={v['--surface']} stroke={v['--border-strong']} />
    </svg>
  );
}

function ThemeCard({ theme, active, onChoose }: { theme: BalsadaTheme; active: boolean; onChoose: (id: string) => void }) {
  return (
    <button
      className={`theme-card ${active ? 'theme-card--active' : ''}`}
      onClick={() => onChoose(theme.id)}
      aria-pressed={active}
    >
      <ThemeSwatch theme={theme} />
      <span className="theme-card-name">
        {theme.name}
        {active && <Check size={14} aria-label="Current theme" />}
      </span>
      <span className="theme-card-num">#{theme.num}</span>
    </button>
  );
}

export const ThemePicker: React.FC<ThemePickerProps> = ({ currentId, onChoose, onClose }) => {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    dialogRef.current?.querySelector<HTMLButtonElement>('.theme-card--active')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const favourites = FAVOURITE_THEMES.map((n) => THEMES.find((t) => t.num === n)!).filter(Boolean);
  const covers = THEMES.filter((t) => t.num > 100 && !FAVOURITE_THEMES.includes(t.num));
  const rest = THEMES.filter((t) => t.num <= 100 && !FAVOURITE_THEMES.includes(t.num));
  const darkRest = rest.filter((t) => t.dark);
  const lightRest = rest.filter((t) => !t.dark);

  const section = (title: string, list: BalsadaTheme[]) => (
    <section className="theme-section" aria-label={title}>
      <h3 className="theme-section-title">{title}</h3>
      <div className="theme-grid">
        {list.map((t) => (
          <ThemeCard key={t.id} theme={t} active={t.id === currentId} onChoose={onChoose} />
        ))}
      </div>
    </section>
  );

  return (
    <div className="theme-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="theme-dialog" role="dialog" aria-modal="true" aria-labelledby="theme-dialog-title" ref={dialogRef}>
        <header className="theme-dialog-head">
          <div>
            <h2 id="theme-dialog-title">Themes</h2>
            <p>{THEMES.length} looks. Pick one and it applies right away.</p>
          </div>
          <button className="theme-close" onClick={onClose} aria-label="Close themes">
            <X size={18} />
          </button>
        </header>
        <div className="theme-dialog-body">
          {section('Favourites', favourites)}
          {section('Dark', darkRest)}
          {section('Light', lightRest)}
          {section('Cat covers', covers)}
        </div>
      </div>
    </div>
  );
};
