import './settings-page.css';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Settings as SettingsIcon,
  Cpu,
  LayoutGrid,
  Wallet,
  ShieldCheck,
  Hand,
  Smartphone,
  Globe,
  MessageCircle,
  Lock,
  Mic,
  HelpCircle,
  FileCheck,
  X,
  Eye,
  EyeOff,
  Trash2,
  Plus,
  Copy,
  ExternalLink,
  RefreshCw,
  CreditCard,
  KeyRound,
  Server,
  Cloud,
  Monitor,
  Sun,
  Moon,
  Camera,
  Volume2,
  Check,
  Puzzle,
} from 'lucide-react';
import { ModelDownloader } from './ModelDownloader';
import { LocalModelsCatalog } from './LocalModelsCatalog';
import { LmStudioCard } from './LmStudioCard';
import { api, secure, type CloudProvider, type SecretItem, type SkillInfo, type CliProvider } from '../api';
import { THEMES, FAVOURITE_THEMES, type BalsadaTheme } from '../themes';
import type { ModelsDiscovery, Persona } from '../types';

type TabId =
  | 'general'
  | 'models'
  | 'browser'
  | 'connectors'
  | 'skills'
  | 'messaging'
  | 'wallet'
  | 'secure-store'
  | 'permissions'
  | 'devices'
  | 'data'
  | 'voice-avatar'
  | 'help'
  | 'legal';

type PaneTarget = 'memory' | 'avatar-studio' | 'soul' | 'persona' | 'models';

export interface SettingsPageProps {
  theme: BalsadaTheme;
  onChooseTheme: (id: string) => void;
  personas: Persona[];
  activePersonaId: string;
  onSelectPersona: (id: string) => void;
  onSavePersona: (patch: Partial<Persona>) => Promise<void>;
  settings: Record<string, any>;
  onUpdateSetting: (key: string, value: any) => Promise<void>;
  discovery: ModelsDiscovery | null;
  onRefreshModels: () => Promise<void>;
  onOpenPane: (pane: PaneTarget) => void;
  /** Opens Balsada's built-in browser at a URL (connectors' no-key sign-in). */
  onOpenBrowser?: (url: string) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

const NAV: { id: TabId; label: string; icon: typeof SettingsIcon; title: string; subtitle: string }[] = [
  { id: 'general', label: 'General', icon: SettingsIcon, title: 'General', subtitle: 'Look, feel and who greets you.' },
  { id: 'models', label: 'Models & providers', icon: Cpu, title: 'Models & providers', subtitle: 'Muse Glimmer by default. Any local model or cloud API when you want one.' },
  { id: 'browser', label: 'Browser', icon: Globe, title: 'Browser', subtitle: 'How your companion uses the web for you.' },
  { id: 'connectors', label: 'Connectors', icon: LayoutGrid, title: 'Connectors', subtitle: 'How Balsada reaches the apps you use. Keys stay encrypted on this computer.' },
  { id: 'skills', label: 'Skills', icon: Puzzle, title: 'Skills', subtitle: 'Know-how your companion can pull in: Hermes Agent skills and your own.' },
  { id: 'wallet', label: 'Wallet', icon: Wallet, title: 'Wallet', subtitle: 'Cards and spending rules for shopping your companion does for you.' },
  { id: 'secure-store', label: 'Secure store', icon: ShieldCheck, title: 'Secure store', subtitle: 'Passwords and private notes, encrypted with your Windows account.' },
  { id: 'permissions', label: 'Permissions', icon: Hand, title: 'Permissions', subtitle: 'What your companion may do on its own.' },
  { id: 'messaging', label: 'Messaging channels', icon: MessageCircle, title: 'Messaging channels', subtitle: 'Talk to your companion from the chat apps on your phone.' },
  { id: 'devices', label: 'Devices', icon: Smartphone, title: 'Devices', subtitle: 'This computer, its microphones, speakers and cameras.' },
  { id: 'data', label: 'Data controls', icon: Lock, title: 'Data controls', subtitle: 'Your chats and memories stay on this computer.' },
  { id: 'voice-avatar', label: 'Voice and avatar', icon: Mic, title: 'Voice and avatar', subtitle: 'How your companion sounds and looks.' },
  { id: 'help', label: 'Help & support', icon: HelpCircle, title: 'Help & support', subtitle: 'Fixes for the usual hiccups.' },
  { id: 'legal', label: 'Legal info', icon: FileCheck, title: 'Legal info', subtitle: 'License, privacy and credits.' },
];

/** How Balsada reaches a service. 'web' = your own signed-in account (and subscription) in Balsada's browser, no key. */
type ConnectorMode = { id: string; label: string; kind: 'web' | 'token'; secretKey?: string; field?: string; hint?: string };
type ConnectorBase = { id: string; name: string; blurb: string; scopes: string[]; keysUrl?: string; webUrl?: string; modes?: ConnectorMode[] };

const DISCORD_MODES: ConnectorMode[] = [
  { id: 'web', label: 'Your account', kind: 'web', hint: 'Discord in Balsada’s browser, signed in as you. No key; your companion reads what’s on screen and only posts when you say so.' },
  { id: 'bot', label: 'Bot', kind: 'token', secretKey: 'bot_token', field: 'Bot token', hint: 'A free bot you add to your own servers. Reads and posts in channels you allow.' },
  { id: 'webhook', label: 'Webhook', kind: 'token', secretKey: 'webhook_url', field: 'Webhook URL (Server Settings > Integrations)', hint: 'Posts into one channel. No account or bot needed.' },
];

const CONNECTORS: ConnectorBase[] = [
  { id: 'gmail', name: 'Gmail', blurb: 'Read and summarize mail, draft replies', scopes: ['Read & summarize threads', 'Create drafts', 'Send email'], webUrl: 'https://mail.google.com' },
  { id: 'gcal', name: 'Google Calendar', blurb: 'See your day, plan focus blocks', scopes: ['Read events', 'Create & move events'], webUrl: 'https://calendar.google.com' },
  { id: 'gdrive', name: 'Google Drive', blurb: 'Search and organize files', scopes: ['Search files', 'Upload & organize'], webUrl: 'https://drive.google.com' },
  { id: 'gdocs', name: 'Google Docs & Sheets', blurb: 'Co-write notes, update trackers', scopes: ['Read documents', 'Edit documents'], webUrl: 'https://docs.google.com' },
  { id: 'notion', name: 'Notion', blurb: 'Diary pages and task lists', scopes: ['Search pages', 'Append entries'], keysUrl: 'https://www.notion.so/my-integrations', webUrl: 'https://www.notion.so' },
  { id: 'github', name: 'GitHub', blurb: 'Repos, issues and pull requests', scopes: ['Read repositories', 'Comment on issues'], keysUrl: 'https://github.com/settings/tokens', webUrl: 'https://github.com' },
  { id: 'slack', name: 'Slack', blurb: 'Mentions and status updates', scopes: ['Read mentions', 'Post messages'], keysUrl: 'https://api.slack.com/apps', webUrl: 'https://app.slack.com' },
  { id: 'discord', name: 'Discord', blurb: 'Your account, a bot or a webhook', scopes: ['Read channels', 'Post messages'], keysUrl: 'https://discord.com/developers/applications', webUrl: 'https://discord.com/app', modes: DISCORD_MODES },
  { id: 'telegram', name: 'Telegram', blurb: 'Chat with your companion on your phone', scopes: ['Send & receive messages'], keysUrl: 'https://t.me/BotFather', webUrl: 'https://web.telegram.org' },
  { id: 'spotify', name: 'Spotify', blurb: 'Focus mixes and playback', scopes: ['Control playback', 'Read playlists'], keysUrl: 'https://developer.spotify.com/dashboard', webUrl: 'https://open.spotify.com' },
  { id: 'reddit', name: 'Reddit', blurb: 'Saved posts and subreddits', scopes: ['Read saved posts', 'Draft comments'], keysUrl: 'https://www.reddit.com/prefs/apps', webUrl: 'https://www.reddit.com' },
];


/** Every connector: your own sign-in in the browser (where the service has a web app), plus an API key. */
function modesFor(c: ConnectorBase): ConnectorMode[] {
  if (c.modes) return c.modes;
  const key: ConnectorMode = { id: 'key', label: 'API key', kind: 'token', secretKey: 'value', field: (c as ConnectorDef).field };
  if (!c.webUrl) return [key];
  return [
    { id: 'web', label: 'Sign in (no key)', kind: 'web', hint: `Uses your own ${c.name} account, and any subscription on it, in Balsada’s browser. Your companion reads what’s on screen and asks before it posts or sends.` },
    key,
  ];
}

const LOCAL_SERVER_PRESETS: { name: string; url: string; type: 'ollama' | 'openai' }[] = [
  { name: 'Ollama', url: 'http://127.0.0.1:11434', type: 'ollama' },
  { name: 'LM Studio', url: 'http://127.0.0.1:1234', type: 'openai' },
  { name: 'llama.cpp server', url: 'http://127.0.0.1:8080', type: 'openai' },
  { name: 'KoboldCpp', url: 'http://127.0.0.1:5001', type: 'openai' },
  { name: 'Jan', url: 'http://127.0.0.1:1337', type: 'openai' },
  { name: 'text-generation-webui', url: 'http://127.0.0.1:5000', type: 'openai' },
  { name: 'vLLM', url: 'http://127.0.0.1:8000', type: 'openai' },
  { name: 'LocalAI', url: 'http://127.0.0.1:8080', type: 'openai' },
];

function openLink(url: string) {
  if (!url) return;
  if (window.museDesktop?.openExternal) window.museDesktop.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}

function cardBrand(num: string): string {
  const n = num.replace(/\D/g, '');
  if (/^4/.test(n)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(n)) return 'Mastercard';
  if (/^3[47]/.test(n)) return 'Amex';
  if (/^6(011|5)/.test(n)) return 'Discover';
  return 'Card';
}

function luhnOk(num: string): boolean {
  const d = num.replace(/\D/g, '');
  if (d.length < 12 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let x = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  }
  return sum % 10 === 0;
}

/* ---------------------------------------------------------------- small pieces */
function Card({ title, hint, children, actions }: { title?: string; hint?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="set-card">
      {(title || actions) && (
        <header className="set-card__head">
          <div>
            {title && <h3>{title}</h3>}
            {hint && <p className="set-hint">{hint}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-row__text">
        <div className="set-row__label">{label}</div>
        {hint && <div className="set-hint">{hint}</div>}
      </div>
      {children && <div className="set-row__ctl">{children}</div>}
    </div>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`set-toggle ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) {
  return <div className={`set-note set-note--${tone}`}>{children}</div>;
}

function SecretField({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder?: string; label: string }) {
  const [show, setShow] = useState(false);
  return (
    <span className="set-secret">
      <input
        className="set-input"
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
      />
      <button type="button" className="set-icon-btn" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide' : 'Show'}>
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </span>
  );
}

/* ---------------------------------------------------------------- page */
export function SettingsPage(props: SettingsPageProps) {
  const { onClose } = props;
  const [tab, setTab] = useState<TabId>('general');
  const meta = NAV.find((n) => n.id === tab)!;
  const BannerIcon = meta.icon;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="settings-page" role="dialog" aria-modal="true" aria-label="Settings" data-dark={props.theme.dark ? 'true' : 'false'}>
      <aside className="settings-nav">
        <div className="settings-nav__brand">
          <SettingsIcon size={20} />
          <h1>Settings</h1>
        </div>
        <nav>
          {NAV.map((n) => {
            const Icon = n.icon;
            return (
              <button
                key={n.id}
                className={`settings-nav__item ${tab === n.id ? 'is-active' : ''}`}
                onClick={() => setTab(n.id)}
                aria-current={tab === n.id ? 'page' : undefined}
              >
                <Icon size={17} />
                <span>{n.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="settings-main">
        <header className="settings-banner">
          <div className="settings-banner__text">
            <h2>{meta.title}</h2>
            <p>{meta.subtitle}</p>
          </div>
          <div className="settings-banner__badge" aria-hidden="true">
            <BannerIcon size={26} />
          </div>
          <button className="settings-close" onClick={onClose} aria-label="Close settings" title="Close (Esc)">
            <X size={18} />
          </button>
        </header>
        <div className="settings-body">
          {tab === 'general' && <GeneralTab {...props} />}
          {tab === 'models' && <ModelsTab {...props} />}
          {tab === 'browser' && <BrowserTab {...props} />}
          {tab === 'connectors' && <ConnectorsTab {...props} />}
          {tab === 'skills' && <SkillsTab {...props} />}
          {tab === 'messaging' && <MessagingTab {...props} />}
          {tab === 'wallet' && <WalletTab {...props} />}
          {tab === 'secure-store' && <SecureStoreTab {...props} />}
          {tab === 'permissions' && <PermissionsTab {...props} />}
          {tab === 'devices' && <DevicesTab {...props} />}
          {tab === 'data' && <DataTab {...props} />}
          {tab === 'voice-avatar' && <VoiceAvatarTab {...props} />}
          {tab === 'help' && <HelpTab />}
          {tab === 'legal' && <LegalTab />}
        </div>
      </main>
    </div>
  );
}

/* ---------------------------------------------------------------- General */
function GeneralTab({ theme, onChooseTheme, personas, activePersonaId, onSelectPersona, settings }: SettingsPageProps) {
  const [showAll, setShowAll] = useState(false);
  const favIds = useMemo(() => new Set(FAVOURITE_THEMES), []);
  const list = useMemo(() => {
    const favs = THEMES.filter((t) => favIds.has(t.num));
    const rest = THEMES.filter((t) => !favIds.has(t.num));
    return showAll ? [...favs, ...rest] : favs;
  }, [showAll, favIds]);
  const lightId = settings.ui_theme_light || 'morning';
  const darkId = settings.ui_theme_dark || 'night-moon';

  return (
    <>
      <Card title="Appearance" hint="Light and dark each remember their own theme.">
        <div className="set-seg" role="radiogroup" aria-label="Mode">
          <button role="radio" aria-checked={!theme.dark} className={!theme.dark ? 'is-on' : ''} onClick={() => onChooseTheme(lightId)}>
            <Sun size={15} /> Light
          </button>
          <button role="radio" aria-checked={theme.dark} className={theme.dark ? 'is-on' : ''} onClick={() => onChooseTheme(darkId)}>
            <Moon size={15} /> Dark
          </button>
        </div>
      </Card>

      <Card
        title="Theme"
        hint={`Now: ${theme.name}`}
        actions={
          <button className="set-btn set-btn--ghost" onClick={() => setShowAll((s) => !s)}>
            {showAll ? 'Favourites only' : `Show all ${THEMES.length}`}
          </button>
        }
      >
        <div className="set-theme-grid">
          {list.map((t) => (
            <button
              key={t.id}
              className={`set-theme ${t.id === theme.id ? 'is-on' : ''}`}
              onClick={() => onChooseTheme(t.id)}
              aria-pressed={t.id === theme.id}
              title={t.name}
            >
              <span className="set-theme__sw" style={{ background: t.vars['--banner-bg'] || t.vars['--bg'] }}>
                <i style={{ background: t.vars['--accent-terra'] }} />
                <i style={{ background: t.vars['--rail-bg'] }} />
              </span>
              <span className="set-theme__name">{t.name}</span>
              {t.id === theme.id && <Check size={14} className="set-theme__tick" />}
            </button>
          ))}
        </div>
      </Card>

      <Card title="Companion" hint="Who you talk to when Balsada opens.">
        <div className="set-companions">
          {personas.map((p) => (
            <button
              key={p.id}
              className={`set-companion ${p.id === activePersonaId ? 'is-on' : ''}`}
              onClick={() => onSelectPersona(p.id)}
              aria-pressed={p.id === activePersonaId}
            >
              <strong>{p.name}</strong>
              <span>{p.tagline}</span>
            </button>
          ))}
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Models & providers */
function ModelsTab({ personas, onSavePersona, settings, onUpdateSetting, discovery, onRefreshModels, onToast, onOpenPane }: SettingsPageProps) {
  const [busy, setBusy] = useState(false);
  const models = discovery?.models || [];
  const engines = discovery?.engines || [];
  const endpoints: { name: string; url: string; type: string }[] = settings.custom_endpoints || [];

  const refresh = async () => {
    setBusy(true);
    try {
      await onRefreshModels();
    } finally {
      setBusy(false);
    }
  };

  const groups = useMemo(() => {
    const g = new Map<string, typeof models>();
    for (const m of models) {
      if (m.provider === 'builtin') continue;
      const k = m.provider === 'cloud' ? `Cloud · ${m.providerLabel}` : m.providerLabel || 'Local';
      g.set(k, [...(g.get(k) || []), m]);
    }
    return [...g.entries()];
  }, [models]);

  const addServer = async (preset: (typeof LOCAL_SERVER_PRESETS)[number]) => {
    if (endpoints.some((e) => e.url.replace(/\/$/, '') === preset.url)) {
      onToast(`${preset.name} is already on the list`);
      return;
    }
    await onUpdateSetting('custom_endpoints', [...endpoints, preset]);
    await onRefreshModels();
    onToast(`Added ${preset.name}`);
  };
  const removeServer = async (url: string) => {
    await onUpdateSetting('custom_endpoints', endpoints.filter((e) => e.url !== url));
    await onRefreshModels();
  };

  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customType, setCustomType] = useState<'openai' | 'ollama'>('openai');

  return (
    <>
      <Card
        title="Model per companion"
        hint="Leave on Muse Glimmer for the private, offline default. Cloud models send that chat to the provider."
        actions={
          <button className="set-btn set-btn--ghost" onClick={refresh} disabled={busy}>
            <RefreshCw size={14} className={busy ? 'spin' : ''} /> Rescan
          </button>
        }
      >
        {personas.map((p) => (
          <Row key={p.id} label={p.name}>
            <select
              className="set-input set-select"
              value={p.model_id || ''}
              aria-label={`Model for ${p.name}`}
              onChange={(e) => onSavePersona({ ...p, model_id: e.target.value })}
            >
              <option value="">Muse Glimmer (default)</option>
              {groups.map(([label, ms]) => (
                <optgroup key={label} label={label}>
                  {ms.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              ))}
              <option value="builtin::muse-offline-lite">Built-in fallback (no model)</option>
            </select>
          </Row>
        ))}
        <div className="set-row-actions">
          <button className="set-btn set-btn--ghost" onClick={() => onOpenPane('models')}>
            Model folders & LoRAs
          </button>
        </div>
      </Card>

      <Card
        title="Local models"
        hint="Free models that run on this computer, in one click. Chat models show up in the list above once downloaded; image models go into Balsada's models folder."
      >
        <LocalModelsCatalog onModelsChanged={() => void onRefreshModels()} onToast={onToast} />
      </Card>

      <Card
        title="Find any other model"
        hint="Search all of Hugging Face, or connect LM Studio. Once downloaded, pick one for a companion above."
      >
        <div className="set-downloader">
          <ModelDownloader onModelsChanged={() => void onRefreshModels()} />
          <LmStudioCard onModelsChanged={() => void onRefreshModels()} />
        </div>
      </Card>

      <SubscriptionCard onRefreshModels={onRefreshModels} onToast={onToast} />

      <Card title="Local model servers" hint="Balsada finds models running in these apps on this computer.">
        <ul className="set-list">
          {endpoints.map((ep) => {
            const eng = engines.find((e) => e.url.replace(/\/$/, '') === ep.url.replace(/\/$/, ''));
            return (
              <li key={ep.url} className="set-list__item">
                <Server size={16} />
                <div className="set-list__main">
                  <strong>{ep.name}</strong>
                  <span className="set-hint">{ep.url}</span>
                </div>
                <span className={`set-pill ${eng?.online ? 'is-ok' : ''}`}>
                  {eng ? (eng.online ? `Running · ${eng.count} model${eng.count === 1 ? '' : 's'}` : 'Not running') : 'Unchecked'}
                </span>
                <button className="set-icon-btn" onClick={() => removeServer(ep.url)} aria-label={`Remove ${ep.name}`}>
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="set-chips">
          {LOCAL_SERVER_PRESETS.filter((p) => !endpoints.some((e) => e.url.replace(/\/$/, '') === p.url)).map((p) => (
            <button key={p.name} className="set-chip" onClick={() => addServer(p)}>
              <Plus size={13} /> {p.name}
            </button>
          ))}
        </div>
        <form
          className="set-inline-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!customName.trim() || !/^https?:\/\//.test(customUrl.trim())) {
              onToast('Give it a name and an address starting with http:// or https://');
              return;
            }
            await addServer({ name: customName.trim(), url: customUrl.trim().replace(/\/$/, ''), type: customType });
            setCustomName('');
            setCustomUrl('');
          }}
        >
          <input className="set-input" placeholder="Name" value={customName} onChange={(e) => setCustomName(e.target.value)} aria-label="Server name" />
          <input className="set-input" placeholder="http://127.0.0.1:8080" value={customUrl} onChange={(e) => setCustomUrl(e.target.value)} aria-label="Server address" />
          <select className="set-input set-select" value={customType} onChange={(e) => setCustomType(e.target.value as any)} aria-label="Server type">
            <option value="openai">OpenAI-compatible</option>
            <option value="ollama">Ollama</option>
          </select>
          <button className="set-btn" type="submit">
            Add
          </button>
        </form>
      </Card>

      <CloudProviders onToast={onToast} onRefreshModels={onRefreshModels} />
    </>
  );
}

function CloudProviders({ onToast, onRefreshModels }: { onToast: (m: string) => void; onRefreshModels: () => Promise<void> }) {
  const [providers, setProviders] = useState<CloudProvider[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [urlDraft, setUrlDraft] = useState('');
  const [testing, setTesting] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    secure
      .providers()
      .then((r) => setProviders(r.providers))
      .catch(() => setError('The Balsada backend is not running, so providers cannot load.'));
  }, []);
  useEffect(load, [load]);

  const saveKey = async (p: CloudProvider) => {
    try {
      if (p.id === 'custom') {
        if (!/^https:\/\//.test(urlDraft.trim()) && !/^http:\/\/(127\.0\.0\.1|localhost)/.test(urlDraft.trim())) {
          onToast('Use an https:// address');
          return;
        }
        await secure.updateProvider(p.id, { base_url: urlDraft.trim() });
      }
      if (keyDraft.trim()) {
        await secure.save({ id: `api_key-provider-${p.id}`, kind: 'api_key', label: `${p.name} API key`, secret: { value: keyDraft.trim() }, meta: { provider: p.id, hint: `…${keyDraft.trim().slice(-4)}` } });
      }
      const r = await secure.updateProvider(p.id, { enabled: true });
      setProviders(r.providers);
      setKeyDraft('');
      setOpen(null);
      onToast(`${p.name} is on`);
      await test(p);
      await onRefreshModels();
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  const test = async (p: CloudProvider) => {
    setTesting(p.id);
    try {
      const r = await secure.testProvider(p.id);
      onToast(r.ok ? `${p.name}: ${r.count} models available` : `${p.name}: ${r.error}`);
    } catch (e: any) {
      onToast(e.message || String(e));
    } finally {
      setTesting(null);
      load();
    }
  };

  const setEnabled = async (p: CloudProvider, enabled: boolean) => {
    try {
      const r = await secure.updateProvider(p.id, { enabled });
      setProviders(r.providers);
      await onRefreshModels();
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  const forget = async (p: CloudProvider) => {
    if (!confirm(`Remove the saved ${p.name} key from this computer?`)) return;
    try {
      await secure.remove(`api_key-provider-${p.id}`);
      const r = await secure.updateProvider(p.id, { enabled: false });
      setProviders(r.providers);
      await onRefreshModels();
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  return (
    <Card title="Cloud AI providers" hint="Off until you add a key. Keys are encrypted on this computer and are never shown again or sent anywhere except that provider.">
      {error && <Note tone="warn">{error}</Note>}
      <ul className="set-list">
        {providers.map((p) => (
          <li key={p.id} className="set-list__item set-list__item--stack">
            <div className="set-list__line">
              <Cloud size={16} />
              <div className="set-list__main">
                <strong>{p.name}</strong>
                <span className="set-hint">
                  {p.has_key ? 'Key saved' : 'No key'}
                  {p.status && (p.status.ok ? ` · ${p.status.count} models` : ` · ${p.status.error}`)}
                </span>
              </div>
              {p.has_key && (
                <>
                  <button className="set-btn set-btn--ghost" onClick={() => test(p)} disabled={testing === p.id}>
                    {testing === p.id ? 'Checking…' : 'Test'}
                  </button>
                  <Toggle checked={p.enabled} onChange={(v) => setEnabled(p, v)} label={`Use ${p.name}`} />
                </>
              )}
              <button
                className="set-btn set-btn--ghost"
                onClick={() => {
                  setOpen(open === p.id ? null : p.id);
                  setKeyDraft('');
                  setUrlDraft(p.base_url);
                }}
              >
                {p.has_key ? 'Change' : 'Add key'}
              </button>
            </div>
            {open === p.id && (
              <div className="set-expand">
                {p.id === 'custom' && (
                  <input className="set-input" placeholder="https://your-provider.example/v1" value={urlDraft} onChange={(e) => setUrlDraft(e.target.value)} aria-label="Base URL" />
                )}
                <SecretField value={keyDraft} onChange={setKeyDraft} placeholder={p.has_key ? 'New key (leave empty to keep)' : 'Paste API key'} label={`${p.name} API key`} />
                <div className="set-row-actions">
                  {p.keys_url && (
                    <button className="set-btn set-btn--ghost" onClick={() => openLink(p.keys_url)}>
                      Get a key <ExternalLink size={13} />
                    </button>
                  )}
                  {p.has_key && (
                    <button className="set-btn set-btn--danger" onClick={() => forget(p)}>
                      Remove key
                    </button>
                  )}
                  <button className="set-btn" onClick={() => saveKey(p)} disabled={!keyDraft.trim() && !(p.id === 'custom' && p.has_key)}>
                    Save
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------------------------------------------------------------- secure store hook */
function useSecrets(kind: SecretItem['kind']) {
  const [items, setItems] = useState<SecretItem[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    secure
      .list(kind)
      .then((r) => {
        setItems(r.items);
        setError(r.available ? '' : 'This computer has no system keychain, so secrets cannot be saved.');
      })
      .catch((e) => setError(e.message || String(e)));
  }, [kind]);
  useEffect(load, [load]);
  return { items, error, reload: load };
}

/* ---------------------------------------------------------------- Your subscription (installed CLIs) */
function SubscriptionCard({ onRefreshModels, onToast }: { onRefreshModels: () => Promise<void>; onToast: (m: string) => void }) {
  const [list, setList] = useState<CliProvider[]>([]);
  const load = () => api.cliProviders().then((r) => setList(r.providers)).catch(() => {});
  useEffect(() => {
    load();
  }, []);
  const toggle = async (p: CliProvider, on: boolean) => {
    try {
      setList((await secure.cliToggle(p.id, on)).providers);
      await onRefreshModels();
      if (on) onToast(`${p.name} now shows in your model list`);
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };
  return (
    <Card
      title="Use your subscription"
      hint="Chat through the official tools you installed and signed in to, so your plan pays instead of an API key. Each tool keeps its own sign-in; Balsada never sees it. Replies count against your plan's limits. Check each provider's terms for your plan."
    >
      <ul className="set-list">
        {list.map((p) => (
          <li key={p.id} className="set-list__item set-list__item--stack">
            <div className="set-list__line">
              <div className="set-list__main">
                <strong>{p.name}</strong>
                <span className="set-hint">{!p.installed ? 'Not installed' : p.signed_in ? 'Signed in' : 'Not signed in yet'}</span>
              </div>
              {!p.installed ? (
                <button className="set-btn set-btn--ghost" onClick={() => openLink(p.get_url)}>
                  Get it <ExternalLink size={13} />
                </button>
              ) : (
                <>
                  <button
                    className="set-btn set-btn--ghost"
                    onClick={async () => {
                      try {
                        await secure.cliLogin(p.id);
                        onToast(p.login_hint);
                        setTimeout(load, 15000);
                      } catch (e: any) {
                        onToast(e.message || String(e));
                      }
                    }}
                  >
                    {p.signed_in ? 'Sign in again' : 'Sign in'}
                  </button>
                  <Toggle checked={p.enabled} onChange={(v) => toggle(p, v)} label={`Use ${p.name}`} />
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------------------------------------------------------------- Connectors */
type ConnectorDef = ConnectorBase & { field?: string };

const MESSAGING: ConnectorDef[] = [
  { id: 'telegram', name: 'Telegram', blurb: 'A bot you message from your phone', scopes: ['Receive messages', 'Reply', 'Send check-ins'], keysUrl: 'https://t.me/BotFather', field: 'Bot token from @BotFather', webUrl: 'https://web.telegram.org' },
  { id: 'discord', name: 'Discord', blurb: 'DMs with your companion’s bot', scopes: ['Receive DMs', 'Reply', 'Send check-ins'], keysUrl: 'https://discord.com/developers/applications', field: 'Bot token', webUrl: 'https://discord.com/app', modes: DISCORD_MODES },
  { id: 'whatsapp', name: 'WhatsApp', blurb: 'Through the WhatsApp Cloud API', scopes: ['Receive messages', 'Reply', 'Send check-ins'], keysUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started', field: 'Access token', webUrl: 'https://web.whatsapp.com' },
  { id: 'messenger', name: 'Messenger', blurb: 'Through a Facebook Page', scopes: ['Receive messages', 'Reply'], keysUrl: 'https://developers.facebook.com/docs/messenger-platform/get-started', field: 'Page access token', webUrl: 'https://www.messenger.com' },
  { id: 'ig-direct', name: 'Instagram Direct', blurb: 'Through an Instagram professional account', scopes: ['Receive DMs', 'Reply'], keysUrl: 'https://developers.facebook.com/docs/instagram-platform', field: 'Access token', webUrl: 'https://www.instagram.com/direct/inbox/' },
  { id: 'signal', name: 'Signal', blurb: 'Through a local signal-cli server', scopes: ['Receive messages', 'Reply'], keysUrl: 'https://github.com/bbernhard/signal-cli-rest-api', field: 'signal-cli address and number' },
  { id: 'sms', name: 'SMS texts', blurb: 'Through a Twilio number', scopes: ['Receive texts', 'Reply', 'Send check-ins'], keysUrl: 'https://console.twilio.com', field: 'Twilio SID:auth token' },
  { id: 'email', name: 'Email check-ins', blurb: 'Your companion emails you a daily note', scopes: ['Send check-ins', 'Read replies'], field: 'SMTP app password' },
];

function ConnectorsTab(props: SettingsPageProps) {
  return <ConnectorList {...props} list={CONNECTORS} prefix="connector" what="connectors" />;
}

function MessagingTab(props: SettingsPageProps) {
  return <ConnectorList {...props} list={MESSAGING} prefix="messaging" what="channels" />;
}

function ConnectorList({ onToast, onOpenBrowser, list, prefix, what }: SettingsPageProps & { list: ConnectorDef[]; prefix: string; what: string }) {
  const { items: allItems, error, reload } = useSecrets('connector');
  const items = allItems.filter((i) => i.id.startsWith(`${prefix}-`));
  const [open, setOpen] = useState<string | null>(null);
  const [mode, setMode] = useState('');
  const [token, setToken] = useState('');
  const [scopes, setScopes] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState('');

  const byId = (id: string) => items.find((i) => i.id === `${prefix}-${id}`);
  const shown = list.filter((c) => (c.name + c.blurb).toLowerCase().includes(q.toLowerCase()));
  const savedMode = (c: ConnectorDef) => {
    const saved = byId(c.id);
    const modes = modesFor(c);
    return saved ? modes.find((m) => m.id === saved.meta.mode) || modes.find((m) => m.kind === 'token') || modes[0] : null;
  };

  const save = async (c: ConnectorDef) => {
    const m = modesFor(c).find((x) => x.id === mode) || modesFor(c)[0];
    const existing = byId(c.id);
    const hasThisSecret = existing && (existing.meta.secrets || []).includes(m.secretKey);
    if (m.kind === 'token' && !token.trim() && !hasThisSecret && !(existing && !existing.meta.mode)) return;
    try {
      await secure.save({
        id: `${prefix}-${c.id}`,
        kind: 'connector',
        label: c.name,
        secret: m.kind === 'token' && token.trim() ? { [m.secretKey || 'value']: token.trim() } : {},
        meta: {
          ...Object.fromEntries(c.scopes.map((s) => [s, !!scopes[s]])),
          mode: m.id,
          // which secret fields are stored (names only, never values)
          secrets: Array.from(new Set([...(existing?.meta.secrets || []), ...(m.kind === 'token' && token.trim() ? [m.secretKey || 'value'] : [])])),
        },
      });
      setToken('');
      reload();
      onToast(`${c.name} saved`);
      if (m.kind === 'web' && c.webUrl) onOpenBrowser?.(c.webUrl);
      else if (!(c.id === 'discord' && prefix === 'connector')) setOpen(null);
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  return (
    <>
      <Note>
        Pick how Balsada reaches each service. <strong>Sign in</strong> uses your own account and subscription in Balsada’s browser, with
        no key: share any page with your companion from the browser bar. Reddit reads through that signed-in browser too. With a key,
        your companion can use GitHub, Slack, Notion, Telegram, Spotify, Gmail, Calendar, Drive and Discord, but only for the
        permissions you switch on below. Keys are encrypted on this computer.
      </Note>
      {error && <Note tone="warn">{error}</Note>}
      <input className="set-input set-search" placeholder={`Search ${what}`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${what}`} />
      <Card>
        <ul className="set-list">
          {shown.map((c) => {
            const saved = byId(c.id);
            const sm = savedMode(c);
            const modes = modesFor(c);
            const m = modes.find((x) => x.id === mode) || modes[0];
            return (
              <li key={c.id} className="set-list__item set-list__item--stack">
                <div className="set-list__line">
                  <span className="set-mono">{c.name.slice(0, 1)}</span>
                  <div className="set-list__main">
                    <strong>{c.name}</strong>
                    <span className="set-hint">{c.blurb}</span>
                  </div>
                  {saved && sm && <span className="set-pill is-ok">{sm.kind === 'web' ? 'Signed in' : `${sm.label} saved`}</span>}
                  {saved && sm?.kind === 'web' && c.webUrl && (
                    <button className="set-btn set-btn--ghost" onClick={() => onOpenBrowser?.(c.webUrl!)}>
                      Open <ExternalLink size={13} />
                    </button>
                  )}
                  <button
                    className="set-btn set-btn--ghost"
                    onClick={() => {
                      setOpen(open === c.id ? null : c.id);
                      setToken('');
                      setMode((sm || modes[0]).id);
                      setScopes(saved ? Object.fromEntries(c.scopes.map((s) => [s, !!saved.meta[s]])) : {});
                    }}
                  >
                    {saved ? 'Edit' : 'Add'}
                  </button>
                </div>
                {open === c.id && (
                  <div className="set-expand">
                    {modes.length > 1 && (
                      <div className="set-seg" role="group" aria-label={`How Balsada reaches ${c.name}`}>
                        {modes.map((x) => (
                          <button key={x.id} className={x.id === m.id ? 'is-on' : ''} aria-pressed={x.id === m.id} onClick={() => { setMode(x.id); setToken(''); }}>
                            {x.label}
                          </button>
                        ))}
                      </div>
                    )}
                    {m.hint && <span className="set-hint">{m.hint}</span>}
                    {m.kind === 'token' && (
                      <SecretField
                        value={token}
                        onChange={setToken}
                        placeholder={saved && (saved.meta.secrets || []).includes(m.secretKey) ? 'New value (leave empty to keep)' : m.field || 'Access token or API key'}
                        label={`${c.name} ${m.label}`}
                      />
                    )}
                    {c.scopes.map((s) => (
                      <Row key={s} label={s}>
                        <Toggle checked={!!scopes[s]} onChange={(v) => setScopes((o) => ({ ...o, [s]: v }))} label={s} />
                      </Row>
                    ))}
                    <div className="set-row-actions">
                      {m.kind === 'token' && c.keysUrl && (
                        <button className="set-btn set-btn--ghost" onClick={() => openLink(m.id === 'webhook' ? 'https://support.discord.com/hc/en-us/articles/228383668' : c.keysUrl!)}>
                          Where to get one <ExternalLink size={13} />
                        </button>
                      )}
                      {saved && (
                        <button
                          className="set-btn set-btn--danger"
                          onClick={async () => {
                            if (!confirm(`Remove ${c.name} and its saved keys from this computer?`)) return;
                            await secure.remove(saved.id).catch(() => {});
                            setOpen(null);
                            reload();
                          }}
                        >
                          Remove
                        </button>
                      )}
                      <button className="set-btn" onClick={() => save(c)}>
                        {m.kind === 'web' ? 'Save & sign in' : 'Save'}
                      </button>
                    </div>
                    {c.id === 'discord' && prefix === 'connector' && saved && (m.id === 'bot' || m.id === 'webhook') && (saved.meta.secrets || []).includes(m.secretKey) && (
                      <DiscordTools mode={m.id} onToast={onToast} />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}

/** Test the Discord bot or webhook and send a message, right from Settings. */
function DiscordTools({ mode, onToast }: { mode: 'bot' | 'webhook'; onToast: (m: string) => void }) {
  const [status, setStatus] = useState('');
  const [servers, setServers] = useState<{ id: string; name: string }[]>([]);
  const [server, setServer] = useState('');
  const [channels, setChannels] = useState<{ id: string; name: string }[]>([]);
  const [channel, setChannel] = useState('');
  const [text, setText] = useState('');
  const [recent, setRecent] = useState<{ author: string; content: string }[]>([]);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      setStatus(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  const test = () =>
    run(async () => {
      const r = await secure.discordTest(mode);
      setStatus(r.detail);
      setServers(r.servers || []);
    });
  const pickServer = (id: string) =>
    run(async () => {
      setServer(id);
      setChannel('');
      setRecent([]);
      setChannels(id ? (await secure.discordChannels(id)).channels : []);
    });
  const pickChannel = (id: string) =>
    run(async () => {
      setChannel(id);
      setRecent(id ? (await secure.discordMessages(id, 10)).messages : []);
    });
  const send = () =>
    run(async () => {
      await secure.discordSend({ mode, text, channel_id: channel });
      setText('');
      onToast('Sent to Discord');
      if (mode === 'bot' && channel) setRecent((await secure.discordMessages(channel, 10)).messages);
    });

  return (
    <div className="set-expand">
      <div className="set-row-actions">
        <button className="set-btn set-btn--ghost" onClick={test} disabled={busy}>
          Test connection
        </button>
        {status && <span className="set-hint">{status}</span>}
      </div>
      {mode === 'bot' && servers.length > 0 && (
        <div className="set-row-actions">
          <select className="set-input" value={server} onChange={(e) => pickServer(e.target.value)} aria-label="Discord server">
            <option value="">Pick a server</option>
            {servers.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
          {channels.length > 0 && (
            <select className="set-input" value={channel} onChange={(e) => pickChannel(e.target.value)} aria-label="Discord channel">
              <option value="">Pick a channel</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>#{ch.name}</option>
              ))}
            </select>
          )}
        </div>
      )}
      {recent.length > 0 && (
        <ul className="set-list">
          {recent.map((r, i) => (
            <li key={i} className="set-hint"><strong>{r.author}:</strong> {r.content}</li>
          ))}
        </ul>
      )}
      {(mode === 'webhook' || channel) && (
        <div className="set-row-actions">
          <input className="set-input" placeholder="Message" value={text} onChange={(e) => setText(e.target.value)} aria-label="Message to send" />
          <button className="set-btn" onClick={send} disabled={busy || !text.trim()}>
            Send
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Skills */
function SkillsTab({ onToast }: SettingsPageProps) {
  const [list, setList] = useState<SkillInfo[]>([]);
  const [q, setQ] = useState('');
  const [source, setSource] = useState<'all' | 'core' | 'optional' | 'user'>('all');
  const [err, setErr] = useState('');
  const load = (refresh = false) =>
    api.skills(refresh).then((r) => setList(r.skills)).catch((e) => setErr(e.message || String(e)));
  useEffect(() => {
    load();
  }, []);
  const shown = list.filter(
    (s) => (source === 'all' || s.source === source) && (s.name + s.description + s.tags.join(' ')).toLowerCase().includes(q.toLowerCase()),
  );
  const toggle = async (s: SkillInfo, on: boolean) => {
    setList((l) => l.map((x) => (x.id === s.id ? { ...x, enabled: on } : x)));
    try {
      await api.toggleSkill(s.id, on);
    } catch (e: any) {
      onToast(e.message || String(e));
      load();
    }
  };
  const on = list.filter((s) => s.enabled).length;
  return (
    <>
      <Note>
        {on} of {list.length} skills are on. Your companion sees the list and reads a skill in full when your message needs it. Skills
        come from Hermes Agent (Nous Research, MIT). Add your own as folders with a SKILL.md in <code>data/skills</code>. Skills made for
        macOS or Linux only can't be turned on here.
      </Note>
      {err && <Note tone="warn">{err}</Note>}
      <div className="set-row-actions">
        <input className="set-input set-search" placeholder="Search skills" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search skills" />
        <div className="set-seg" role="group" aria-label="Skill source">
          {(['all', 'core', 'optional', 'user'] as const).map((k) => (
            <button key={k} className={source === k ? 'is-on' : ''} aria-pressed={source === k} onClick={() => setSource(k)}>
              {{ all: 'All', core: 'Hermes', optional: 'Hermes extras', user: 'Mine' }[k]}
            </button>
          ))}
        </div>
        <button className="set-btn set-btn--ghost" onClick={() => load(true)}>
          Rescan
        </button>
      </div>
      <Card>
        <ul className="set-list">
          {shown.map((s) => (
            <li key={s.id} className="set-list__item">
              <div className="set-list__main">
                <strong>{s.name}</strong>
                <span className="set-hint">
                  {s.description}
                  {!s.supported && ` (only for ${s.platforms.join(', ')})`}
                </span>
              </div>
              <Toggle checked={s.enabled} onChange={(v) => toggle(s, v)} label={`Use ${s.name}`} />
            </li>
          ))}
          {!shown.length && <li className="set-hint">No skills match.</li>}
        </ul>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Wallet */
function WalletTab({ settings, onUpdateSetting, onToast }: SettingsPageProps) {
  const { items, error, reload } = useSecrets('card');
  const wallet = { per_purchase: 50, monthly: 200, stores: '', ...(settings.wallet || {}) };
  const [adding, setAdding] = useState(false);
  const [card, setCard] = useState({ name: '', number: '', exp: '', cvc: '', zip: '' });
  const [perPurchase, setPerPurchase] = useState(String(wallet.per_purchase));
  const [monthly, setMonthly] = useState(String(wallet.monthly));
  const [stores, setStores] = useState(wallet.stores);

  const saveRules = async () => {
    const pp = Math.max(0, Number(perPurchase) || 0);
    const mo = Math.max(0, Number(monthly) || 0);
    await onUpdateSetting('wallet', { ...wallet, per_purchase: pp, monthly: mo, stores: stores.trim(), always_ask: true });
    onToast('Spending rules saved');
  };

  const addCard = async () => {
    const digits = card.number.replace(/\D/g, '');
    if (!luhnOk(digits)) return onToast('That card number does not look right');
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.exp.trim())) return onToast('Expiry should look like 08/29');
    try {
      await secure.save({
        kind: 'card',
        label: card.name.trim() || `${cardBrand(digits)} card`,
        secret: { number: digits, cvc: card.cvc.trim(), exp: card.exp.trim(), name: card.name.trim(), zip: card.zip.trim() },
        meta: { brand: cardBrand(digits), last4: digits.slice(-4), exp: card.exp.trim() },
      });
      setCard({ name: '', number: '', exp: '', cvc: '', zip: '' });
      setAdding(false);
      reload();
      onToast('Card saved and encrypted');
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  return (
    <>
      <Note>
        Your companion can't shop yet. When it can, it will always show you the item, store and total and wait for your OK before it
        pays, and it will stay inside the limits below. Card numbers are encrypted with your Windows account and never shown to the model.
      </Note>
      {error && <Note tone="warn">{error}</Note>}
      <Card
        title="Payment cards"
        actions={
          !adding && (
            <button className="set-btn" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add card
            </button>
          )
        }
      >
        <ul className="set-list">
          {items.map((c) => (
            <li key={c.id} className="set-list__item">
              <CreditCard size={17} />
              <div className="set-list__main">
                <strong>
                  {c.meta.brand} •••• {c.meta.last4}
                </strong>
                <span className="set-hint">
                  {c.label} · expires {c.meta.exp}
                </span>
              </div>
              <button
                className="set-icon-btn"
                aria-label={`Remove card ending ${c.meta.last4}`}
                onClick={async () => {
                  if (!confirm(`Remove the card ending ${c.meta.last4} from this computer?`)) return;
                  await secure.remove(c.id).catch(() => {});
                  reload();
                }}
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
          {!items.length && !adding && <li className="set-empty">No cards yet.</li>}
        </ul>
        {adding && (
          <div className="set-form-grid">
            <input className="set-input" placeholder="Name on card" value={card.name} onChange={(e) => setCard({ ...card, name: e.target.value })} aria-label="Name on card" autoComplete="off" />
            <SecretField value={card.number} onChange={(v) => setCard({ ...card, number: v })} placeholder="Card number" label="Card number" />
            <input className="set-input" placeholder="MM/YY" value={card.exp} onChange={(e) => setCard({ ...card, exp: e.target.value })} aria-label="Expiry" autoComplete="off" />
            <SecretField value={card.cvc} onChange={(v) => setCard({ ...card, cvc: v })} placeholder="CVC" label="Security code" />
            <input className="set-input" placeholder="Billing ZIP / postcode" value={card.zip} onChange={(e) => setCard({ ...card, zip: e.target.value })} aria-label="Billing postcode" autoComplete="off" />
            <div className="set-row-actions">
              <button className="set-btn set-btn--ghost" onClick={() => setAdding(false)}>
                Cancel
              </button>
              <button className="set-btn" onClick={addCard}>
                Save card
              </button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Spending rules">
        <Row label="Ask before every purchase" hint="Always on. Your companion never pays without your OK.">
          <Toggle checked onChange={() => onToast('This one stays on')} label="Ask before every purchase" />
        </Row>
        <Row label="Most per purchase">
          <span className="set-money">
            $<input className="set-input" inputMode="decimal" value={perPurchase} onChange={(e) => setPerPurchase(e.target.value)} aria-label="Most per purchase" />
          </span>
        </Row>
        <Row label="Most per month">
          <span className="set-money">
            $<input className="set-input" inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} aria-label="Most per month" />
          </span>
        </Row>
        <Row label="Only these stores" hint="Comma-separated, e.g. amazon.com, target.com. Empty means any store.">
          <input className="set-input" value={stores} onChange={(e) => setStores(e.target.value)} aria-label="Allowed stores" />
        </Row>
        <div className="set-row-actions">
          <button className="set-btn" onClick={saveRules}>
            Save rules
          </button>
        </div>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Secure store */
function SecureStoreTab({ onToast }: SettingsPageProps) {
  const pw = useSecrets('password');
  const notes = useSecrets('note');
  const [adding, setAdding] = useState<'password' | 'note' | null>(null);
  const [draft, setDraft] = useState({ label: '', site: '', username: '', password: '', note: '' });
  const [revealed, setRevealed] = useState<Record<string, Record<string, string>>>({});
  const [q, setQ] = useState('');

  const add = async () => {
    try {
      if (adding === 'password') {
        if (!draft.password) return onToast('Enter the password');
        await secure.save({ kind: 'password', label: draft.label.trim() || draft.site.trim() || 'Login', secret: { password: draft.password }, meta: { site: draft.site.trim(), username: draft.username.trim() } });
        pw.reload();
      } else {
        if (!draft.note.trim()) return onToast('Write the note first');
        await secure.save({ kind: 'note', label: draft.label.trim() || 'Private note', secret: { note: draft.note } });
        notes.reload();
      }
      setDraft({ label: '', site: '', username: '', password: '', note: '' });
      setAdding(null);
      onToast('Saved and encrypted');
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  const toggleReveal = async (id: string) => {
    if (revealed[id]) {
      setRevealed(({ [id]: _, ...rest }) => rest);
      return;
    }
    try {
      const r = await secure.reveal(id);
      setRevealed((o) => ({ ...o, [id]: r.secret }));
      setTimeout(() => setRevealed(({ [id]: _, ...rest }) => rest), 30000);
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  const copy = async (id: string, field: string) => {
    try {
      const val = revealed[id]?.[field] ?? (await secure.reveal(id)).secret[field];
      await navigator.clipboard.writeText(val || '');
      onToast('Copied. It clears from the clipboard in 30 seconds.');
      setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), 30000);
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  const remove = async (item: SecretItem, reload: () => void) => {
    if (!confirm(`Delete "${item.label}"? This can't be undone.`)) return;
    await secure.remove(item.id).catch(() => {});
    reload();
  };

  const match = (i: SecretItem) => (i.label + ' ' + (i.meta.site || '') + ' ' + (i.meta.username || '')).toLowerCase().includes(q.toLowerCase());

  return (
    <>
      <Note>
        Encrypted with your Windows account (DPAPI) and stored only on this computer. Only the Balsada app can open it, and your
        companion can't read these.
      </Note>
      {(pw.error || notes.error) && <Note tone="warn">{pw.error || notes.error}</Note>}
      <div className="set-toolbar">
        <input className="set-input set-search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search secure store" />
        <button className="set-btn" onClick={() => setAdding('password')}>
          <KeyRound size={14} /> Add password
        </button>
        <button className="set-btn set-btn--ghost" onClick={() => setAdding('note')}>
          <Plus size={14} /> Add note
        </button>
      </div>

      {adding && (
        <Card title={adding === 'password' ? 'New password' : 'New private note'}>
          <div className="set-form-grid">
            <input className="set-input" placeholder="Name" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} aria-label="Name" />
            {adding === 'password' ? (
              <>
                <input className="set-input" placeholder="Website, e.g. example.com" value={draft.site} onChange={(e) => setDraft({ ...draft, site: e.target.value })} aria-label="Website" />
                <input className="set-input" placeholder="Username or email" value={draft.username} onChange={(e) => setDraft({ ...draft, username: e.target.value })} aria-label="Username" autoComplete="off" />
                <SecretField value={draft.password} onChange={(v) => setDraft({ ...draft, password: v })} placeholder="Password" label="Password" />
              </>
            ) : (
              <textarea className="set-input set-textarea" placeholder="Note" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} aria-label="Note" />
            )}
            <div className="set-row-actions">
              <button className="set-btn set-btn--ghost" onClick={() => setAdding(null)}>
                Cancel
              </button>
              <button className="set-btn" onClick={add}>
                Save
              </button>
            </div>
          </div>
        </Card>
      )}

      <Card title={`Passwords (${pw.items.length})`}>
        <ul className="set-list">
          {pw.items.filter(match).map((i) => (
            <li key={i.id} className="set-list__item">
              <KeyRound size={16} />
              <div className="set-list__main">
                <strong>{i.label}</strong>
                <span className="set-hint">
                  {[i.meta.username, i.meta.site].filter(Boolean).join(' · ')}
                  {revealed[i.id] && <code className="set-revealed">{revealed[i.id].password}</code>}
                </span>
              </div>
              <button className="set-icon-btn" onClick={() => toggleReveal(i.id)} aria-label={revealed[i.id] ? 'Hide password' : 'Show password'}>
                {revealed[i.id] ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <button className="set-icon-btn" onClick={() => copy(i.id, 'password')} aria-label="Copy password">
                <Copy size={15} />
              </button>
              <button className="set-icon-btn" onClick={() => remove(i, pw.reload)} aria-label={`Delete ${i.label}`}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
          {!pw.items.length && <li className="set-empty">No passwords saved.</li>}
        </ul>
      </Card>

      <Card title={`Private notes (${notes.items.length})`}>
        <ul className="set-list">
          {notes.items.filter(match).map((i) => (
            <li key={i.id} className="set-list__item set-list__item--stack">
              <div className="set-list__line">
                <Lock size={16} />
                <div className="set-list__main">
                  <strong>{i.label}</strong>
                </div>
                <button className="set-icon-btn" onClick={() => toggleReveal(i.id)} aria-label={revealed[i.id] ? 'Hide note' : 'Show note'}>
                  {revealed[i.id] ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button className="set-icon-btn" onClick={() => remove(i, notes.reload)} aria-label={`Delete ${i.label}`}>
                  <Trash2 size={15} />
                </button>
              </div>
              {revealed[i.id] && <pre className="set-note-body">{revealed[i.id].note}</pre>}
            </li>
          ))}
          {!notes.items.length && <li className="set-empty">No notes saved.</li>}
        </ul>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Permissions */
const PERMS: { key: string; label: string; hint: string }[] = [
  { key: 'web', label: 'Search and read websites', hint: 'Lets your companion look things up online when you ask.' },
  { key: 'write_files', label: 'Write files in its own computer', hint: 'Notes and drafts inside the companion’s private folder.' },
  { key: 'run_code', label: 'Run code in its own computer', hint: 'Small Python scripts inside the companion’s private folder.' },
];

/* ---------------------------------------------------------------- Browser */
const BROWSER_ASK: { key: string; label: string; hint: string; locked?: 'ask' }[] = [
  { key: 'downloads', label: 'Download files', hint: 'Saving files from websites into its own computer.' },
  { key: 'uploads', label: 'Upload files', hint: 'Sending one of your files to a website.' },
  { key: 'forms', label: 'Fill in and submit forms', hint: 'Sign-ups, searches with your details, contact forms.' },
  { key: 'passwords', label: 'Sign in with saved passwords', hint: 'Always asks. Your companion never sees the password itself.', locked: 'ask' },
  { key: 'purchases', label: 'Buy things', hint: 'Always asks, and stays inside your Wallet limits.', locked: 'ask' },
];

function BrowserTab({ settings, onUpdateSetting, onToast }: SettingsPageProps) {
  const perms: Record<string, string> = { web: 'allow', write_files: 'allow', run_code: 'allow', ...(settings.agent_permissions || {}) };
  const browser: Record<string, any> = { downloads: 'ask', uploads: 'ask', forms: 'ask', blocked: '', ...(settings.browser_rules || {}) };
  const [blocked, setBlocked] = useState<string>(browser.blocked || '');

  const setRule = async (key: string, value: string) => {
    await onUpdateSetting('browser_rules', { ...browser, [key]: value });
    onToast('Saved');
  };

  return (
    <>
      <Card title="Web access">
        <Row label="Search and read websites" hint="Turn off to keep your companion fully offline. Same switch as in Permissions.">
          <Toggle
            checked={perms.web !== 'never'}
            onChange={async (v) => {
              await onUpdateSetting('agent_permissions', { ...perms, web: v ? 'allow' : 'never' });
              onToast(v ? 'Web access on' : 'Web access off');
            }}
            label="Search and read websites"
          />
        </Row>
        <Row label="Search engine" hint="Private search with no account or API key.">
          <span className="set-pill is-ok">DuckDuckGo</span>
        </Row>
      </Card>

      <Card title="When browsing for you" hint="Your companion only reads pages today. These rules are saved for when it can do more.">
        {BROWSER_ASK.map((r) => (
          <Row key={r.key} label={r.label} hint={r.hint}>
            {r.locked ? (
              <span className="set-pill">Always ask</span>
            ) : (
              <select className="set-input set-select set-select--short" value={browser[r.key]} aria-label={r.label} onChange={(e) => setRule(r.key, e.target.value)}>
                <option value="ask">Ask first</option>
                <option value="allow">Allow</option>
                <option value="never">Never</option>
              </select>
            )}
          </Row>
        ))}
      </Card>

      <Card title="Blocked sites" hint="One per line or comma-separated, e.g. facebook.com. Your companion won't open these.">
        <textarea className="set-input set-textarea" value={blocked} onChange={(e) => setBlocked(e.target.value)} aria-label="Blocked sites" placeholder="example.com" />
        <div className="set-row-actions">
          <button className="set-btn" onClick={() => setRule('blocked', blocked.trim())}>
            Save
          </button>
        </div>
      </Card>
    </>
  );
}

function PermissionsTab({ settings, onUpdateSetting, onToast }: SettingsPageProps) {
  const perms: Record<string, string> = { web: 'allow', write_files: 'allow', run_code: 'allow', ...(settings.agent_permissions || {}) };
  const set = async (key: string, allow: boolean) => {
    await onUpdateSetting('agent_permissions', { ...perms, [key]: allow ? 'allow' : 'never' });
    onToast(allow ? 'Allowed' : 'Turned off');
  };
  return (
    <>
      <Card title="Companion actions" hint="Turning one off blocks it straight away, for every companion.">
        {PERMS.map((p) => (
          <Row key={p.key} label={p.label} hint={p.hint}>
            <Toggle checked={perms[p.key] !== 'never'} onChange={(v) => set(p.key, v)} label={p.label} />
          </Row>
        ))}
      </Card>
      <Card title="Always asks first">
        <Row label="Buying anything" hint="Set limits in Wallet. Every purchase needs your OK." />
        <Row label="Using saved passwords" hint="Your companion can't read the Secure store." />
      </Card>
      <Card title="Microphone" hint="Used only during calls, and only while the call is on.">
        <Row label="Microphone access" hint="Windows may ask the first time you call.">
          <span className="set-pill is-ok">Calls only</span>
        </Row>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Devices */
function DevicesTab({ settings, onUpdateSetting, onToast }: SettingsPageProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [labelsHidden, setLabelsHidden] = useState(false);
  const load = useCallback(async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list);
      setLabelsHidden(list.some((d) => !d.label));
    } catch {
      setDevices([]);
    }
  }, []);
  useEffect(() => {
    load();
    navigator.mediaDevices?.addEventListener?.('devicechange', load);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', load);
  }, [load]);

  const askForNames = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      load();
    } catch {
      onToast('Microphone access was blocked');
    }
  };

  const mics = devices.filter((d) => d.kind === 'audioinput');
  const speakers = devices.filter((d) => d.kind === 'audiooutput');
  const cams = devices.filter((d) => d.kind === 'videoinput');
  const nav = navigator as any;

  return (
    <>
      <Card title="This computer">
        <Row label={<><Monitor size={15} /> {nav.userAgentData?.platform || navigator.platform || 'Computer'}</>} hint={`${navigator.hardwareConcurrency || '?'} CPU threads${nav.deviceMemory ? ` · ${nav.deviceMemory}+ GB memory` : ''}`}>
          <span className="set-pill is-ok">This device</span>
        </Row>
      </Card>
      <Card
        title="Microphone for calls"
        actions={
          labelsHidden && (
            <button className="set-btn set-btn--ghost" onClick={askForNames}>
              Show device names
            </button>
          )
        }
      >
        <select
          className="set-input set-select"
          value={settings.voice_input_device || ''}
          aria-label="Microphone"
          onChange={async (e) => {
            localStorage.setItem('balsada_mic', e.target.value);
            await onUpdateSetting('voice_input_device', e.target.value);
            onToast('Microphone saved for your next call');
          }}
        >
          <option value="">System default</option>
          {mics.filter((d) => d.deviceId && d.deviceId !== 'default').map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `Microphone ${i + 1}`}
            </option>
          ))}
        </select>
      </Card>
      <Card title="Everything plugged in">
        <ul className="set-list">
          {[...mics.map((d) => ['mic', d] as const), ...speakers.map((d) => ['spk', d] as const), ...cams.map((d) => ['cam', d] as const)]
            .filter(([, d]) => d.deviceId !== 'default' && d.deviceId !== 'communications')
            .map(([k, d], i) => (
              <li key={k + d.deviceId + i} className="set-list__item">
                {k === 'mic' ? <Mic size={16} /> : k === 'spk' ? <Volume2 size={16} /> : <Camera size={16} />}
                <div className="set-list__main">
                  <strong>{d.label || (k === 'mic' ? 'Microphone' : k === 'spk' ? 'Speaker' : 'Camera')}</strong>
                  <span className="set-hint">{k === 'mic' ? 'Microphone' : k === 'spk' ? 'Speaker' : 'Camera'}</span>
                </div>
              </li>
            ))}
          {!devices.length && <li className="set-empty">No devices found.</li>}
        </ul>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Data controls */
function DataTab({ personas, activePersonaId, onOpenPane, onToast }: SettingsPageProps) {
  const active = personas.find((p) => p.id === activePersonaId);
  const [busy, setBusy] = useState(false);

  const exportChats = async () => {
    setBusy(true);
    try {
      const out: Record<string, unknown> = { exported_at: new Date().toISOString(), companions: {} };
      for (const p of personas) {
        const r = await api.listMessages(p.id);
        (out.companions as Record<string, unknown>)[p.name] = r.messages;
      }
      const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `balsada-chats-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      onToast('Chats exported');
    } catch (e: any) {
      onToast(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!active) return;
    if (!confirm(`Delete every message with ${active.name}? Memories stay. This can't be undone, so export first if you want a copy.`)) return;
    try {
      await api.clearMessages(active.id);
      onToast(`Cleared chat with ${active.name}`);
    } catch (e: any) {
      onToast(e.message || String(e));
    }
  };

  return (
    <>
      <Note>Chats, memories, diary and notes live in Balsada's data folder on this computer. Nothing is uploaded unless you pick a cloud model.</Note>
      <Card title="Memories">
        <Row label="See and edit what your companion remembers">
          <button className="set-btn set-btn--ghost" onClick={() => onOpenPane('memory')}>
            Open memories
          </button>
        </Row>
      </Card>
      <Card title="Your chats">
        <Row label="Export all chats" hint="Saves a JSON file with every companion's messages.">
          <button className="set-btn" onClick={exportChats} disabled={busy}>
            {busy ? 'Exporting…' : 'Export'}
          </button>
        </Row>
        <Row label={`Clear chat with ${active?.name || 'this companion'}`} hint="Deletes messages only. Memories and diary stay.">
          <button className="set-btn set-btn--danger" onClick={clear}>
            Clear
          </button>
        </Row>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Voice and avatar */
function VoiceAvatarTab({ onOpenPane }: SettingsPageProps) {
  return (
    <Card title="Your companion">
      <Row label="Voice" hint="Pick a voice, speed and pitch.">
        <button className="set-btn set-btn--ghost" onClick={() => onOpenPane('soul')}>
          Open voice
        </button>
      </Row>
      <Row label="Avatar" hint="Change how your companion looks.">
        <button className="set-btn set-btn--ghost" onClick={() => onOpenPane('avatar-studio')}>
          Open avatar studio
        </button>
      </Row>
      <Row label="Personality" hint="Name, tagline, tone and instructions.">
        <button className="set-btn set-btn--ghost" onClick={() => onOpenPane('persona')}>
          Edit companion
        </button>
      </Row>
    </Card>
  );
}

/* ---------------------------------------------------------------- Help */
function HelpTab() {
  return (
    <>
      <Card title="Common fixes">
        <Row label="Stuck on “Waking up…”" hint="The local backend isn't running. Close Balsada and open it with Start-Balsada.bat." />
        <Row label="Replies are slow or empty" hint="Muse Glimmer may still be downloading or loading. Check Models & providers, or pick a smaller model." />
        <Row label="LM Studio or Ollama models don't show" hint="Start the app's local server, then press Rescan in Models & providers." />
        <Row label="Cloud model says the key is wrong" hint="Open Models & providers, press Change on that provider and paste a fresh key." />
        <Row label="No sound in calls" hint="Pick your microphone in Devices, and check Windows sound settings." />
      </Card>
      <Card title="About">
        <Row label="Balsada" hint="A local AI companion. Version 1.0.0." />
        <Row label="Report a bug" hint="Open an issue on GitHub if something breaks or looks wrong.">
          <button className="set-btn set-btn--ghost" onClick={() => openLink('https://github.com/slipshadow/Balsada/issues')}>
            <ExternalLink size={14} /> Report a bug
          </button>
        </Row>
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- Legal */
function LegalTab() {
  return (
    <>
      <Card title="License">
        <Row label="Apache License 2.0" hint="Free to use, change and share. See LICENSE and NOTICE in the app folder." />
      </Card>
      <Card title="Privacy">
        <Row label="Local by default" hint="Muse Glimmer and other local models run on this computer. Your chats are not sent anywhere." />
        <Row label="Cloud providers" hint="If you choose a cloud model, the chat with that companion is sent to that provider under its own terms." />
        <Row label="Secrets" hint="Passwords, keys and cards are encrypted with your Windows account and never leave this computer." />
      </Card>
    </>
  );
}
