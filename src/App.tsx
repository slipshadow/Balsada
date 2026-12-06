import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  FileText,
  Filter,
  Hand,
  Library,
  Lightbulb,
  List,
  Maximize2,
  Menu,
  Settings as SettingsGear,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Monitor,
  Moon,
  Palette,
  Newspaper,
  Phone,
  PhoneOff,
  Pin,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
  Subtitles,
  Sun,
  Target,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, ComputerActionEvent } from './api';
import { AvatarCustomizer } from './components/AvatarCustomizer';
import { AvatarStage } from './components/AvatarStage';
import { CognitiveMemoryPanel } from './components/CognitiveMemoryPanel';
import { ThemePicker } from './components/ThemePicker';
import { SettingsPage } from './components/SettingsPage';
import { catSrc } from './cats';
import { DiaryPanel } from './components/DiaryPanel';
import { GlimmerSetup } from './components/GlimmerSetup';
import { ModelsDrawer, PersonaDrawer } from './components/DrawerPanels';
import { MuseComputerPanel } from './components/MuseComputerPanel';
import { MuseProfilePanel } from './components/MuseProfilePanel';
import {
  FeedItem,
  FeedView,
  GoalsView,
  IdeaItem,
  IdeasView,
  SearchRecentsView,
  SpaceDoc,
  SpacesView,
  TAB_ACTION_EVENT,
} from './components/MuseViews';
import {
  AgentTask,
  AvatarConfig,
  CatVariant,
  CallState,
  ChatMessage,
  EmotionState,
  LocalVoice,
  MemoryItem,
  ModelsDiscovery,
  Persona,
  ThemeMode,
} from './types';
import { LocalVoiceEngine } from './voiceEngine';
import { DEFAULT_LIGHT_THEME_ID, DEFAULT_THEME_ID, getTheme } from './themes';
import { MOCKUP_RAIL as PLATE_RAIL, MOCKUP_W } from './theme-art/mockupRails';
import { COVER_RAIL } from './theme-art/coverThemes';
import { SHEET_RAIL } from './theme-art/sheetThemes';

const MOCKUP_RAIL: Record<string, number> = { ...PLATE_RAIL, ...SHEET_RAIL, ...COVER_RAIL };

// The headphone cat on the call screen, cut from the user's call mockups (scripts/gen_call_cats.py).
type CallLook = 'light' | 'dark' | 'notebook';
const CALL_CATS: Record<CallLook, string> = {
  light: new URL('./theme-art/call/light-cat.webp', import.meta.url).href,
  dark: new URL('./theme-art/call/dark-cat.webp', import.meta.url).href,
  notebook: new URL('./theme-art/call/notebook-cat.webp', import.meta.url).href,
};
const callLookFor = (t: { id: string; dark: boolean }): CallLook =>
  t.id === 'scrapbook' ? 'notebook' : t.dark ? 'dark' : 'light';

type MainTab = 'chat' | 'search' | 'feed' | 'ideas' | 'goals' | 'spaces' | 'diary';
type RightPaneMode =
  | 'notes'
  | 'computer'
  | 'soul'
  | 'profile'
  | 'avatar-call'
  | 'models'
  | 'avatar-studio'
  | 'memory'
  | 'persona'
  | null;

const FALLBACK_AVATAR: AvatarConfig = {
  archetype: 'muse_mascot',
  primaryColor: '#e7dcc8',
  secondaryColor: '#f5efe4',
  accentColor: '#d9a08b',
  eyeColor: '#262220',
  bgStyle: 'minimal',
  accessory: 'none',
  earStyle: 'none',
  customIdleImage: '',
  customTalkImage: '',
  expressionIntensity: 1.0,
};

const INITIAL_FEED: FeedItem[] = [
  {
    id: 'feed-1',
    icon: '📝',
    title: 'Turn your latest research notes into a clean local Space',
    body: 'Drop any topic or rough notes into Chat, and I can organize them into a readable editorial Space saved 100% locally on your PC.',
    time: 'just now',
  },
  {
    id: 'feed-2',
    icon: '🎙️',
    title: 'Try a zero-API hands-free voice call with barge-in',
    body: 'Click Call in the chat header to talk naturally using local speech synthesis and offline recognition—interrupt me mid-sentence anytime.',
    time: '1h ago',
  },
  {
    id: 'feed-3',
    icon: '🧠',
    title: 'Connect Ollama, LM Studio, or your local GGUF / LoRA models',
    body: 'Open Local Models from the bottom-left rail to switch between any installed local LLM or attach your Maya / Octovia LoRA adapter.',
    time: '2h ago',
  },
];

const INITIAL_IDEAS: IdeaItem[] = [
  {
    id: 'idea-1',
    icon: '✨',
    title: 'Summarize today’s field notes into three next actions',
    body: 'I can review your current field notes, pull out open questions, and turn them into tracked Goals with local approval steps.',
  },
  {
    id: 'idea-2',
    icon: '🎨',
    title: 'Customize your companion avatar or upload custom portraits',
    body: 'Switch between the plush mascot, stylized persona, hologram, orb, or upload your own idle & talking PNGs with real-time audio lip-sync.',
  },
  {
    id: 'idea-3',
    icon: '🧪',
    title: 'Test a local LoRA persona (Maya or Octovia)',
    body: 'Pick Maya or Octovia from the left rail, attach your local model or LoRA folder, and test their voice, tone, and memory offline.',
    section: 'personal',
  },
];

const INITIAL_SPACES: SpaceDoc[] = [
  {
    id: 'space-1',
    title: 'Local Companion Field Notes',
    subtitle: 'Your private, offline workspace for research, drafts, and ongoing projects.',
    body:
      'Everything in Balsada stays on your machine.\n\n' +
      '• Chat with any installed local model (Ollama, LM Studio, llama.cpp, GGUF, or HuggingFace + LoRA)\n' +
      '• Talk hands-free with zero-API local voice calls and customizable lip-synced avatars\n' +
      '• Track Goals with human-in-the-loop approvals before saving files to your local workspace.',
    category: 'Spaces',
    updatedAt: 'just now',
    accent: 'linear-gradient(135deg, #3b2f2f, #1f242d)',
  },
];

const TAB_TITLES: Record<string, string> = {
  search: 'Search',
  feed: 'Feed',
  ideas: 'Ideas',
  goals: 'Goals',
  spaces: 'Library',
  diary: 'Diary',
};

/** One line under each tab's title. */
const TAB_TAGLINES: Record<Exclude<MainTab, 'chat'>, string> = {
  search: 'Find conversations, ideas, and more',
  feed: 'What your companions shared with you',
  ideas: 'Saved from your conversations',
  goals: 'Plan · track · get things done',
  spaces: 'Spaces, documents, and podcasts',
  diary: 'A space to reflect, process, and grow',
};

/** Each tab's main action, shown at the banner's right. The view listens for it with useTabAction. */
const TAB_ACTIONS: Partial<Record<Exclude<MainTab, 'chat'>, { label: string; icon: 'plus' | 'filter' }>> = {
  feed: { label: 'Filter', icon: 'filter' },
  ideas: { label: 'Add idea', icon: 'plus' },
  goals: { label: 'Add goal', icon: 'plus' },
  spaces: { label: 'New', icon: 'plus' },
};

/** The rail icon for a tab, for themes whose banner shows the tab's icon instead of the companion. */
function TabIcon({ tab }: { tab: Exclude<MainTab, 'chat'> }) {
  const Icon = { search: Search, feed: Newspaper, ideas: Lightbulb, goals: Target, spaces: Library, diary: BookOpen }[tab];
  return <Icon size={40} strokeWidth={2.2} />;
}

/** Short version of the chat banner for every other tab: the companion rising in her disc, the tab name,
 *  a tagline and the tab's main action, over the same sky and wave, so the theme carries over. */
function TabBanner({ tab, face }: { tab: Exclude<MainTab, 'chat'>; face: React.ReactNode }) {
  const action = TAB_ACTIONS[tab];
  return (
    <header className="tab-banner" data-tab={tab}>
      <svg className="banner-sky" viewBox="0 0 1200 190" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <path className="tab-hill" d="M0 190 L0 150 C 260 150 420 112 640 104 S 980 96 1200 122 L1200 190 Z" />
        <path className="tab-swoosh" d="M0 138 C 120 96 260 84 400 96 C 260 96 120 112 0 160 Z" />
        <path className="sky-line" d="M760 40 C 880 18 1010 26 1150 92" />
        <circle className="sky-planet" cx="1066" cy="44" r="7" />
        <path className="sky-moon" d="M960 14 a28 28 0 1 0 20 48 a21 21 0 1 1 -20 -48 Z" />
        <circle className="sky-star" cx="58" cy="44" r="3" />
        <circle className="sky-star" cx="1170" cy="30" r="2.2" />
        <path className="sky-spark" d="M890 70 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3 Z" />
      </svg>
      <span className="tab-portrait" aria-hidden="true">
        <span className="tab-disc">{face}</span>
        <span className="tab-disc-icon">
          <TabIcon tab={tab} />
        </span>
      </span>
      <svg className="banner-front" viewBox="0 0 1200 190" preserveAspectRatio="none" aria-hidden="true">
        <path className="sky-wave sky-wave--front" d="M0 176 C 240 150 420 150 600 162 S 960 176 1080 152 S 1180 132 1200 128 L1200 200 L0 200 Z" />
        <path className="sky-edge" d="M0 176 C 240 150 420 150 600 162 S 960 176 1080 152 S 1180 132 1200 128" />
      </svg>
      <div className="tab-banner-text">
        <h1 className="tab-banner-title">{TAB_TITLES[tab]}</h1>
        <p className="tab-banner-tag">{TAB_TAGLINES[tab]}</p>
        <span className="tab-banner-dash" aria-hidden="true" />
      </div>
      {action && (
        <button
          className="tab-banner-action"
          onClick={() => window.dispatchEvent(new CustomEvent(TAB_ACTION_EVENT, { detail: tab }))}
        >
          {action.icon === 'plus' ? <Plus size={18} /> : <Filter size={17} />}
          <span>{action.label}</span>
        </button>
      )}
    </header>
  );
}

/** Small round face for message rows: the companion's own picture, cat art, or her initial in her colours. */
function PersonaFace({ persona }: { persona: Persona }) {
  if (persona.avatar.archetype === 'custom_image' && persona.avatar.customIdleImage) {
    return <img src={persona.avatar.customIdleImage} alt="" />;
  }
  if (persona.avatar.archetype === 'muse_mascot') return <CalicoMascotAvatar variant={catFor(persona)} />;
  return (
    <span
      className="msg-face-glyph"
      style={{ background: `radial-gradient(circle at 35% 30%, ${persona.avatar.secondaryColor}, ${persona.avatar.primaryColor})` }}
    >
      {persona.name.slice(0, 1)}
    </span>
  );
}

function formatMsgTime(t: number): string {
  if (!t) return '';
  return new Date(t < 1e12 ? t * 1000 : t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Built-in companions each get their own cat when none was picked. */
const DEFAULT_CATS: Record<string, CatVariant> = {
  'muse-default': 'calico',
  'maya-persona': 'cream',
  'octovia-persona': 'smoke',
};

function catFor(persona: Persona): CatVariant {
  return persona.avatar.catVariant || DEFAULT_CATS[persona.id] || 'calico';
}

function CalicoMascotAvatar({
  variant = 'calico',
}: {
  variant?: CatVariant;
}) {
  return (
    <img
      src={catSrc(variant)}
      alt=""
      className={`cat-art cat-art--${variant}`}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        display: 'block',
        transform: 'none',
      }}
    />
  );
}

export default function App() {
  const [backendReady, setBackendReady] = useState(false);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [activePersonaId, setActivePersonaId] = useState('muse-default');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [discovery, setDiscovery] = useState<ModelsDiscovery | null>(null);
  const [voices, setVoices] = useState<LocalVoice[]>([]);
  const [settings, setSettings] = useState<Record<string, any>>({});

  // Main navigation tabs
  const [mainTab, setMainTab] = useState<MainTab>('chat');

  // Resizable left rail: drag wide for labels beside icons, narrow for icons only. Remembered per device.
  const RAIL_MIN = 76;
  const RAIL_MAX = 400;
  const RAIL_WIDE = 212;
  const [railWidth, setRailWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('balsada_rail_w'));
    return saved >= RAIL_MIN && saved <= RAIL_MAX ? saved : RAIL_WIDE;
  });
  useEffect(() => {
    localStorage.setItem('balsada_rail_w', String(railWidth));
  }, [railWidth]);
  const railNarrow = railWidth < 140;
  const startRailResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = railWidth;
    document.body.classList.add('is-resizing-rail');
    const move = (ev: PointerEvent) =>
      setRailWidth(Math.min(RAIL_MAX, Math.max(RAIL_MIN, startW + ev.clientX - startX)));
    const up = () => {
      document.body.classList.remove('is-resizing-rail');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const onRailHandleKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') setRailWidth((w) => Math.max(RAIL_MIN, w - 16));
    if (e.key === 'ArrowRight') setRailWidth((w) => Math.min(RAIL_MAX, w + 16));
    if (e.key === 'Enter') setRailWidth((w) => (w < 140 ? RAIL_WIDE : RAIL_MIN));
  };

  // Visual theme: every theme shares this layout and swaps palette and banner art.
  // The saved setting is the source of truth; localStorage only paints the right theme before it loads.
  const theme = getTheme(settings.ui_theme ?? localStorage.getItem('balsada_theme'));
  // Mockup themes start the rail at the mockup's own width (scaled to the window); it stays draggable.
  const mockupRailWidth = (id: string) =>
    MOCKUP_RAIL[id] ? Math.min(RAIL_MAX, Math.max(RAIL_MIN, Math.round((MOCKUP_RAIL[id] / MOCKUP_W) * window.innerWidth))) : null;
  const lastRailTheme = useRef(theme.id);
  useEffect(() => {
    if (lastRailTheme.current === theme.id) return;
    lastRailTheme.current = theme.id;
    const w = mockupRailWidth(theme.id);
    if (w) setRailWidth(w);
  }, [theme.id]);
  const themeMode: ThemeMode = theme.dark ? 'dark' : 'light';
  const chooseTheme = useCallback(async (id: string) => {
    const t = getTheme(id);
    const modeKey = t.dark ? 'ui_theme_dark' : 'ui_theme_light';
    localStorage.setItem('balsada_theme', t.id);
    setSettings((s) => ({ ...s, ui_theme: t.id, [modeKey]: t.id }));
    try {
      await api.updateSetting(modeKey, t.id);
      const res = await api.updateSetting('ui_theme', t.id);
      setSettings(res.settings);
    } catch {
      /* stays applied locally; it saves next time the backend answers */
    }
  }, []);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const toggleThemeMode = () =>
    chooseTheme(theme.dark ? settings.ui_theme_light || DEFAULT_LIGHT_THEME_ID : settings.ui_theme_dark || DEFAULT_THEME_ID);
  // Side pane starts closed so the banner has room; remember whether notes were left open.
  const [rightPane, setRightPane] = useState<RightPaneMode>(
    () => (localStorage.getItem('balsada_notes_open') === '1' ? 'notes' : null) as RightPaneMode
  );
  useEffect(() => {
    localStorage.setItem('balsada_notes_open', rightPane === 'notes' ? '1' : '0');
  }, [rightPane]);
  const [fullCallScreen, setFullCallScreen] = useState(false);
  const [voiceOnlyCall, setVoiceOnlyCall] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [chatsMenuOpen, setChatsMenuOpen] = useState(false);
  const [computerUrl, setComputerUrl] = useState<string | undefined>(undefined);
  const [computerTab, setComputerTab] = useState<'files' | 'terminal' | 'browser' | 'research'>('browser');
  const [computerAction, setComputerAction] = useState<ComputerActionEvent | null>(null);

  const [feedItems, setFeedItems] = useState<FeedItem[]>(INITIAL_FEED);
  const [spaces, setSpaces] = useState<SpaceDoc[]>(INITIAL_SPACES);

  // Local Field Journal editor & core identity draft
  const [noteTitle, setNoteTitle] = useState("Octovia's Field Journal");
  const [soulDraft, setSoulDraft] = useState('');
  const [noteBody, setNoteBody] = useState(
    '• Local-first notes synced to this desktop.\n• Switch companions from the left rail (Balsada, Maya, Octovia) or click + to create one.\n• Click Call in the top bar for hands-free zero-API voice calls with instant barge-in.\n'
  );
  const noteAreaRef = useRef<HTMLTextAreaElement | null>(null);

  const [input, setInput] = useState('');
  const [pendingFiles, setPendingFiles] = useState<
    Array<{ path: string; filename: string; kind: 'document' | 'image' | 'video' | 'blend'; url: string; preview: string }>
  >([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const chatUploadRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [input]);
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [statusToast, setStatusToast] = useState('');

  // Desktop window controls
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [compactMode, setCompactMode] = useState(false);

  // Real-time local voice call state
  const [inCall, setInCall] = useState(false);
  const [callMuted, setCallMuted] = useState(false);
  const [callState, setCallState] = useState<CallState>('idle');
  const [callSeconds, setCallSeconds] = useState(0);
  const [emotion, setEmotion] = useState<EmotionState>('neutral');
  const [mouthLevel, setMouthLevel] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [liveCaption, setLiveCaption] = useState('');

  const voiceEngineRef = useRef<LocalVoiceEngine | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const activePersonaRef = useRef<Persona | null>(null);
  const inCallRef = useRef(false);

  const activePersona = useMemo<Persona>(() => {
    const found = personas.find((p) => p.id === activePersonaId) || personas[0];
    return (
      found || {
        id: 'muse-default',
        name: 'Balsada',
        tagline: 'Local AI Companion',
        system_prompt: '',
        tone: 'warm',
        model_id: '',
        lora_path: '',
        voice_name: '',
        voice_rate: 1.0,
        voice_pitch: 1.0,
        avatar: FALLBACK_AVATAR,
      }
    );
  }, [personas, activePersonaId]);

  useEffect(() => {
    activePersonaRef.current = activePersona;
    const savedNote = localStorage.getItem(`muse_note_${activePersona.id}`);
    setNoteTitle(`${activePersona.name}’s Field Journal`);
    setSoulDraft(activePersona.system_prompt || '');
    if (savedNote !== null) setNoteBody(savedNote);
  }, [activePersona.id, activePersona.name, activePersona.system_prompt]);

  useEffect(() => {
    inCallRef.current = inCall;
  }, [inCall]);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    window.setTimeout(() => setStatusToast((curr) => (curr === msg ? '' : curr)), 3000);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      await api.health();
    } catch {
      setBackendReady(false);
      return;
    }
    setBackendReady(true);
    // Load each piece on its own so one slow call (model discovery scans disks and probes local
    // servers) can't hold back the companions, chat history, voices and memories.
    api.listMemories().then((r) => setMemories(r.memories)).catch(() => {});
    api.listTasks().then((r) => setTasks(r.tasks)).catch(() => {});
    api.listVoices().then((r) => setVoices(r.voices)).catch(() => {});
    api.discoverModels().then(setDiscovery).catch(() => {});
    try {
      const [pRes, sRes] = await Promise.all([api.listPersonas(), api.getSettings()]);
      setPersonas(pRes.personas);
      setSettings(sRes.settings);
      const savedPid = sRes.settings.active_persona_id || pRes.personas[0]?.id || 'muse-default';
      setActivePersonaId(savedPid);
      const msgRes = await api.listMessages(savedPid);
      setMessages(msgRes.messages);
    } catch {
      setBackendReady(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const retry = window.setInterval(() => {
      setBackendReady((ready) => {
        if (!ready) loadAll();
        return ready;
      });
    }, 2000);
    return () => clearInterval(retry);
  }, [loadAll]);

  const runningTaskIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!backendReady) return;
    const poll = window.setInterval(async () => {
      try {
        const res = await api.listTasks();
        const prevRunning = runningTaskIdsRef.current;
        const nextRunning = new Set<string>();
        let newlyFinished: AgentTask | null = null;
        for (const t of res.tasks) {
          if (t.status === 'running') nextRunning.add(t.id);
          if (prevRunning.has(t.id) && t.status === 'completed') newlyFinished = t;
        }
        runningTaskIdsRef.current = nextRunning;
        setTasks(res.tasks);
        if (newlyFinished) {
          showToast(`Background task done: ${newlyFinished.title.slice(0, 40)}`);
          const pid = activePersonaRef.current?.id;
          if (pid && newlyFinished.persona_id === pid) {
            api.listMessages(pid).then((r) => setMessages(r.messages)).catch(() => {});
          }
        }
      } catch {
        // ignore
      }
    }, 3000);
    return () => clearInterval(poll);
  }, [backendReady, showToast]);

  useEffect(() => {
    if (!backendReady || !activePersonaId) return;
    api.listMessages(activePersonaId).then((r) => setMessages(r.messages)).catch(() => {});
    api.listMemories(activePersonaId).then((r) => setMemories(r.memories)).catch(() => {});
    api.getFeed(activePersonaId).then((r) => {
      if (r.items && r.items.length) setFeedItems(r.items);
    }).catch(() => {});
  }, [activePersonaId, backendReady]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  useEffect(() => {
    if (!inCall) {
      setCallSeconds(0);
      return;
    }
    const id = window.setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [inCall]);

  const sendMessage = useCallback(
    async (text: string, voiceMode = false) => {
      const clean = text.trim();
      if (!clean) return;
      const persona = activePersonaRef.current;
      if (!persona) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const tempUser: ChatMessage = {
        id: `temp-${Date.now()}`,
        persona_id: persona.id,
        role: 'user',
        content: clean,
        emotion: 'neutral',
        source: voiceMode ? 'voice' : 'text',
        created_at: Date.now() / 1000,
      };
      setMessages((prev) => [...prev, tempUser]);
      setIsStreaming(true);
      setStreamingText('');
      setCallState('thinking');
      if (voiceMode) setLiveCaption(`You: ${clean}`);

      let sentenceBuf = '';
      let fullReply = '';

      try {
        await api.streamChat(
          {
            persona_id: persona.id,
            message: clean,
            model_id: persona.model_id,
            lora_path: persona.lora_path,
            voice_mode: voiceMode,
          },
          {
            onBrowse: (url) => {
              // Show the page the companion is reading, unless you're on a call with its avatar on screen.
              if (/^https?:\/\//.test(url) && !inCallRef.current) {
                setComputerTab('browser');
                setComputerUrl(url);
                setRightPane('computer');
              }
            },
            onComputerAction: (ev) => {
              if (!inCallRef.current) {
                setComputerTab(ev.tab || 'browser');
                if (ev.url && /^https?:\/\//.test(ev.url)) setComputerUrl(ev.url);
                setComputerAction(ev);
                setRightPane('computer');
              }
            },
            onMemories: (items) => {
              setMemories((prev) => [...items, ...prev]);
              showToast(`Saved ${items.length} local memory`);
            },
            onToken: (tok) => {
              fullReply += tok;
              setStreamingText(fullReply);
              if (voiceMode || inCallRef.current) {
                setLiveCaption(fullReply.slice(-160));
                sentenceBuf += tok;
                const match = sentenceBuf.match(/^([\s\S]+?[.!?])(\s|$)/);
                if (match) {
                  const sentence = match[1].trim();
                  sentenceBuf = sentenceBuf.slice(match[0].length);
                  voiceEngineRef.current?.enqueueSpeech(
                    sentence,
                    persona.voice_name,
                    persona.voice_rate,
                    persona.voice_pitch
                  );
                }
              }
            },
            onDone: (savedMsg, emo) => {
              setEmotion(emo);
              setMessages((prev) => [...prev, savedMsg]);
              setStreamingText('');
              setIsStreaming(false);
              setComputerAction((prev) =>
                prev && prev.status === 'running' ? { ...prev, action: 'idle', status: 'done', ts: Date.now() } : prev
              );
              api.getFeed(persona.id).then((r) => {
                if (r.items && r.items.length) setFeedItems(r.items);
              }).catch(() => {});
              if ((voiceMode || inCallRef.current) && sentenceBuf.trim()) {
                voiceEngineRef.current?.enqueueSpeech(
                  sentenceBuf.trim(),
                  persona.voice_name,
                  persona.voice_rate,
                  persona.voice_pitch
                );
                sentenceBuf = '';
              }
              if (!inCallRef.current) setCallState('idle');
            },
          },
          controller.signal
        );
      } catch (err: any) {
        if (err?.name !== 'AbortError') showToast('Local model stream interrupted');
        setIsStreaming(false);
        setStreamingText('');
        if (!inCallRef.current) setCallState('idle');
      }
    },
    [showToast]
  );

  useEffect(() => {
    const engine = new LocalVoiceEngine({
      onMicLevel: (lvl) => setMicLevel(lvl),
      onMouthLevel: (lvl) => setMouthLevel(lvl),
      onSpeechStart: () => {
        setCallState('listening');
        setLiveCaption('Listening...');
      },
      onSpeechEnd: async (blob) => {
        setCallState('thinking');
        setLiveCaption('Transcribing locally...');
        try {
          const res = await api.transcribeAudio(blob);
          if (res.text && res.text.trim()) {
            await sendMessage(res.text.trim(), true);
          } else {
            setCallState('idle');
            setLiveCaption(res.hint || 'Speak again or type below');
          }
        } catch {
          setCallState('idle');
        }
      },
      onSpeakingChange: (speaking) => {
        if (speaking) setCallState('speaking');
        else if (inCallRef.current) setCallState('idle');
      },
      onBargeIn: () => {
        abortRef.current?.abort();
        setIsStreaming(false);
        setStreamingText('');
        setCallState('interrupted');
        setLiveCaption('Interrupted — listening...');
      },
    });
    voiceEngineRef.current = engine;
    return () => engine.stopCall();
  }, [sendMessage]);

  const toggleCall = async () => {
    const engine = voiceEngineRef.current;
    if (!engine) return;
    if (inCall) {
      engine.stopCall();
      abortRef.current?.abort();
      setInCall(false);
      setFullCallScreen(false);
      setCallState('idle');
      setLiveCaption('');
      return;
    }
    try {
      await engine.startCall();
      setInCall(true);
      setCallMuted(false);
      setMainTab('chat');
      setRightPane('avatar-call');
      setCallState('idle');
      setLiveCaption(`Connected to ${activePersona.name} · Local Audio`);
      engine.enqueueSpeech(
        `Hey, ${activePersona.name} here. I'm listening—feel free to jump in anytime.`,
        activePersona.voice_name,
        activePersona.voice_rate,
        activePersona.voice_pitch
      );
    } catch {
      showToast('Microphone permission denied or no mic found');
    }
  };

  const handleInterrupt = () => {
    voiceEngineRef.current?.interruptPlayback();
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingText('');
    setCallState('interrupted');
    setLiveCaption('Go ahead — I’m listening');
  };

  const handleSavePersona = async (patch: Partial<Persona>) => {
    const res = await api.savePersona(patch);
    setPersonas((prev) => {
      const exists = prev.some((p) => p.id === res.persona.id);
      return exists ? prev.map((p) => (p.id === res.persona.id ? res.persona : p)) : [...prev, res.persona];
    });
    setActivePersonaId(res.persona.id);
    showToast(`Saved ${res.persona.name}`);
  };

  const handleSelectPersona = async (id: string) => {
    setActivePersonaId(id);
    setChatsMenuOpen(false);
    setMainTab('chat');
    await api.updateSetting('active_persona_id', id).catch(() => {});
  };

  const insertNotePrefix = (prefix: string) => {
    const next = noteBody + (noteBody.endsWith('\n') || !noteBody ? '' : '\n') + prefix;
    setNoteBody(next);
    localStorage.setItem(`muse_note_${activePersona.id}`, next);
    noteAreaRef.current?.focus();
  };

  const handleNoteChange = (val: string) => {
    setNoteBody(val);
    localStorage.setItem(`muse_note_${activePersona.id}`, val);
  };

  const handleAddFolder = async (folder: string) => {
    const next = Array.from(new Set([...(settings.model_folders || []), folder]));
    const res = await api.updateSetting('model_folders', next);
    setSettings(res.settings);
    setDiscovery(await api.discoverModels(true));
    showToast('Rescanned local model folders');
  };

  const handleAddEndpoint = async (name: string, url: string, type: 'ollama' | 'openai' | 'hf_space') => {
    const next = [...(settings.custom_endpoints || []), { name, url, type }];
    const res = await api.updateSetting('custom_endpoints', next);
    setSettings(res.settings);
    setDiscovery(await api.discoverModels());
    showToast(`Connected ${name}`);
  };

  const handleSelectModel = async (modelId: string) => {
    await handleSavePersona({ ...activePersona, model_id: modelId });
    if (modelId.startsWith('gguf::')) {
      showToast('Loading local GGUF via llama-server...');
      const res = await api.loadModel(modelId, activePersona.lora_path);
      showToast(res.ok ? 'Local model loaded and ready!' : `Load error: ${res.error || 'check RAM/VRAM'}`);
    }
  };

  const handleSelectLora = async (loraPath: string) => {
    await handleSavePersona({ ...activePersona, lora_path: loraPath });
    if (activePersona.model_id.startsWith('gguf::')) {
      showToast('Reloading local GGUF with LoRA...');
      const res = await api.loadModel(activePersona.model_id, loraPath);
      showToast(res.ok ? 'LoRA attached and ready!' : `Load error: ${res.error || 'check LoRA compatibility'}`);
    }
  };

  const pendingApprovals = tasks.filter((t) => t.approval_required && t.approval_status === 'pending');
  const activeModelObj = discovery?.models.find(
    (m) => m.id === (activePersona.model_id || 'builtin::muse-offline-lite')
  );
  const formattedTimer = `${String(Math.floor(callSeconds / 60)).padStart(2, '0')}:${String(
    callSeconds % 60
  ).padStart(2, '0')}`;

  const activeCatUrl =
    activePersona.avatar?.archetype === 'custom_image' && activePersona.avatar?.customIdleImage
      ? activePersona.avatar.customIdleImage
      : catSrc(activePersona.avatar?.catVariant || 'calico');

  return (
    <div
      className={`muse-app muse-app--${themeMode}`}
      data-theme={theme.id}
      data-layout={theme.layout}
      data-has-cat={activeCatUrl ? '1' : '0'}
      style={{
        ...theme.vars,
        ['--rail-w' as string]: `${railWidth}px`,
        ['--persona-cat-url' as string]: `url("${activeCatUrl}")`,
      } as React.CSSProperties}
    >
      {themePickerOpen && (
        <ThemePicker currentId={theme.id} onChoose={chooseTheme} onClose={() => setThemePickerOpen(false)} />
      )}
      {settingsOpen && (
        <SettingsPage
          theme={theme}
          onChooseTheme={chooseTheme}
          personas={personas}
          activePersonaId={activePersona.id}
          onSelectPersona={handleSelectPersona}
          onSavePersona={handleSavePersona}
          settings={settings}
          onUpdateSetting={async (key, value) => {
            const res = await api.updateSetting(key, value);
            setSettings(res.settings);
          }}
          discovery={discovery}
          onRefreshModels={async () => setDiscovery(await api.discoverModels(true))}
          onOpenPane={(pane) => {
            setSettingsOpen(false);
            setMainTab('chat');
            setRightPane(pane);
          }}
          onOpenBrowser={(url) => {
            setSettingsOpen(false);
            setMainTab('chat');
            setComputerUrl(url);
            setRightPane('computer');
          }}
          onToast={showToast}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Slim frameless window bar */}
      <div className="win-strip">
        <div className="win-strip-left">
          <span className="win-title">Balsada</span>
          <span className="win-meta">
            {!backendReady
              ? 'Starting local backend...'
              : !discovery
                ? 'Finding local models...'
                : activeModelObj?.name || 'Local Fallback'}
          </span>
        </div>
        <div className="win-strip-controls">
          <button
            className={`win-icon-btn ${themePickerOpen ? 'win-icon-btn--on' : ''}`}
            onClick={() => setThemePickerOpen(true)}
            title="Themes"
            aria-label="Themes"
          >
            <Palette size={13} />
          </button>
          <button
            className="win-icon-btn"
            onClick={toggleThemeMode}
            title={themeMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {themeMode === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
          </button>
          <button
            className={`win-icon-btn ${compactMode ? 'win-icon-btn--on' : ''}`}
            onClick={() => {
              const next = !compactMode;
              setCompactMode(next);
              window.museDesktop?.setCompactMode(next);
            }}
            title="Compact Phone-Sized Mode"
          >
            <Smartphone size={13} />
          </button>
          <button
            className={`win-icon-btn ${alwaysOnTop ? 'win-icon-btn--on' : ''}`}
            onClick={() => {
              const next = !alwaysOnTop;
              setAlwaysOnTop(next);
              window.museDesktop?.setAlwaysOnTop(next);
            }}
            title="Always on Top"
          >
            <Pin size={13} />
          </button>
          <button className="win-icon-btn" onClick={() => window.museDesktop?.minimize()} title="Minimize">
            <Minus size={13} />
          </button>
          <button className="win-icon-btn" onClick={() => window.museDesktop?.maximize()} title="Maximize">
            <Square size={11} />
          </button>
          <button className="win-icon-btn win-icon-btn--close" onClick={() => window.museDesktop?.close()} title="Close">
            <X size={13} />
          </button>
        </div>
      </div>

      <GlimmerSetup backendReady={backendReady} onReady={loadAll} />

      <div className="muse-body">
        <nav className={`muse-rail ${railNarrow ? 'muse-rail--narrow' : ''}`} aria-label="Navigation">
          {/* Wordmark: hidden by default, shown by themes whose mockup has one */}
          <div className="rail-brand" aria-hidden="true">
            <span className="rail-brand-mark" />
            <span className="rail-brand-name">Balsada</span>
            <span className="rail-brand-sub">Local AI Companion</span>
          </div>
          <div className="rail-group">
            <button
              className={`rail-btn ${mainTab === 'chat' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('chat');
                setFullCallScreen(false);
              }}
              title="Chat"
            >
              <MessageCircle size={22} strokeWidth={1.7} />
              <span className="rail-btn-label">Chat</span>
            </button>

            <button
              className={`rail-btn ${mainTab === 'search' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('search');
                setFullCallScreen(false);
              }}
              title="Search & Recents"
            >
              <Search size={22} strokeWidth={1.7} />
              <span className="rail-btn-label">Search</span>
            </button>

            <button
              className={`rail-btn ${mainTab === 'feed' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('feed');
                setFullCallScreen(false);
              }}
              title="Feed"
            >
              <Newspaper size={22} strokeWidth={1.7} />
              <span className="rail-btn-label">Feed</span>
            </button>

            <button
              className={`rail-btn ${mainTab === 'ideas' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('ideas');
                setFullCallScreen(false);
              }}
              title="Ideas"
            >
              <Lightbulb size={22} strokeWidth={1.7} />
              <span className="rail-btn-label">Ideas</span>
            </button>

            <button
              className={`rail-btn ${mainTab === 'goals' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('goals');
                setFullCallScreen(false);
              }}
              title="Goals"
            >
              <Target size={22} strokeWidth={1.7} />
              <span className="rail-btn-label">Goals</span>
              {pendingApprovals.length > 0 && <span className="rail-dot rail-dot--warn" />}
            </button>

            <button
              className={`rail-btn ${mainTab === 'spaces' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('spaces');
                setFullCallScreen(false);
              }}
              title="Library"
            >
              <Library size={22} strokeWidth={1.7} />
              <span className="rail-btn-label">Library</span>
            </button>

            <button
              className={`rail-btn ${mainTab === 'diary' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('diary');
                setFullCallScreen(false);
              }}
              title="Diary"
            >
              <BookOpen size={22} strokeWidth={1.7} />
              <span className="rail-btn-label">Diary</span>
            </button>
          </div>

          {/* Companion Switcher Avatars anchored cleanly at bottom */}
          <div className="rail-personas">
            {personas.map((p, idx) => (
              <button
                key={p.id}
                className={`rail-persona ${p.id === activePersona.id ? 'rail-persona--active' : ''}`}
                onClick={() => handleSelectPersona(p.id)}
                title={p.name}
                aria-pressed={p.id === activePersona.id}
              >
                <span className={`rail-avatar-btn ${p.id === activePersona.id ? 'rail-avatar-btn--active' : ''}`}>
                {p.avatar.archetype === 'custom_image' && p.avatar.customIdleImage ? (
                  <img src={p.avatar.customIdleImage} alt={p.name} />
                ) : p.avatar.archetype === 'muse_mascot' ? (
                  <CalicoMascotAvatar variant={catFor(p)} />
                ) : (
                  // Other avatar styles keep the companion's own colours from the Avatar Studio
                  <span
                    className="rail-avatar-glyph"
                    style={{
                      background: `radial-gradient(circle at 35% 30%, ${p.avatar.secondaryColor}, ${p.avatar.primaryColor})`,
                    }}
                  >
                    {p.name.slice(0, 1)}
                  </span>
                )}
                </span>
                <span className="rail-btn-label">{p.name}</span>
              </button>
            ))}
          </div>

          <div className="rail-bottom">
            <button
              className="rail-btn rail-btn--compact"
              onClick={() => {
                setMainTab('chat');
                setRightPane('persona');
              }}
              title="Add or Edit Companion"
            >
              <Plus size={16} />
            </button>
            <button
              className={`rail-btn rail-btn--compact ${rightPane === 'models' && mainTab === 'chat' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('chat');
                setRightPane(rightPane === 'models' ? 'notes' : 'models');
              }}
              title="Local Models & LoRAs"
            >
              <Download size={16} />
            </button>
            <button
              className={`rail-btn rail-btn--compact ${rightPane === 'memory' && mainTab === 'chat' ? 'rail-btn--active' : ''}`}
              onClick={() => {
                setMainTab('chat');
                setRightPane(rightPane === 'memory' ? 'notes' : 'memory');
              }}
              title="Memory"
            >
              <Menu size={16} />
            </button>
            <button
              className={`rail-btn rail-btn--compact ${settingsOpen ? 'rail-btn--active' : ''}`}
              onClick={() => setSettingsOpen((o) => !o)}
              title="Settings"
              aria-label="Settings"
            >
              <SettingsGear size={16} />
            </button>
          </div>
          <div
            className="rail-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize navigation"
            aria-valuemin={RAIL_MIN}
            aria-valuemax={RAIL_MAX}
            aria-valuenow={railWidth}
            tabIndex={0}
            title={MOCKUP_RAIL[theme.id] ? "Drag to resize · double-click to snap to the theme's width" : "Drag to resize · double-click to toggle labels"}
            onPointerDown={startRailResize}
            onDoubleClick={() => setRailWidth((w) => mockupRailWidth(theme.id) ?? (w < 140 ? RAIL_WIDE : RAIL_MIN))}
            onKeyDown={onRailHandleKey}
          />
        </nav>

        {/* Full-Screen Call View */}
        {fullCallScreen ? (
          <section className="full-call-stage">
            <AvatarStage
              avatar={
                voiceOnlyCall
                  ? { ...activePersona.avatar, archetype: 'minimal_orb' }
                  : activePersona.avatar
              }
              personaName={activePersona.name}
              callState={callState}
              emotion={emotion}
              mouthLevel={mouthLevel}
              micLevel={micLevel}
              inCall={inCall}
              caption={liveCaption}
              themeMode={themeMode}
            />
            <div className="muse-call-dock">
              <button
                className={`dock-circle ${callMuted ? 'dock-circle--warn' : ''}`}
                onClick={() => {
                  const next = !callMuted;
                  setCallMuted(next);
                  voiceEngineRef.current?.setMuted(next);
                }}
                title={callMuted ? 'Unmute' : 'Mute'}
              >
                {callMuted ? <MicOff size={18} /> : <Mic size={18} />}
              </button>
              <button className="dock-circle" onClick={handleInterrupt} title="Interrupt">
                <Hand size={18} />
              </button>
              <button
                className="dock-pill"
                onClick={() => setVoiceOnlyCall((v) => !v)}
              >
                {voiceOnlyCall ? 'Show Avatar' : 'Voice Only'}
              </button>
              <button
                className="dock-circle"
                onClick={() => setFullCallScreen(false)}
                title="Split View"
              >
                <Minimize2 size={18} />
              </button>
              <button className="dock-circle dock-circle--end" onClick={toggleCall} title="End Call">
                <PhoneOff size={18} />
              </button>
            </div>
          </section>
        ) : mainTab !== 'chat' ? (
          <section className="tab-page">
            <TabBanner tab={mainTab} face={<PersonaFace persona={activePersona} />} />
            <div className="tab-page-body">
              {mainTab === 'search' ? (
                <SearchRecentsView
                  renderFace={(pid) => {
                    const p = personas.find((x) => x.id === pid);
                    return p ? <PersonaFace persona={p} /> : null;
                  }}
                  personas={personas}
                  activePersonaId={activePersona.id}
                  messages={messages}
                  onOpenChat={(pid) => handleSelectPersona(pid)}
                />
              ) : mainTab === 'feed' ? (
                <FeedView
                  items={feedItems}
                  onToggleLike={(id) =>
                    setFeedItems((prev) => prev.map((it) => (it.id === id ? { ...it, liked: !it.liked } : it)))
                  }
                  onRefresh={async () => {
                    const r = await api.refreshFeed(activePersona.id);
                    if (r.items) setFeedItems(r.items);
                    showToast('Feed refreshed from your memories & interests');
                  }}
                  onDoIt={(item) => {
                    setMainTab('chat');
                    sendMessage(`Let's do this: ${item.title}`, false);
                  }}
                />
              ) : mainTab === 'ideas' ? (
                <IdeasView
                  ideas={INITIAL_IDEAS}
                  onRunIdea={(idea) => {
                    setMainTab('chat');
                    sendMessage(idea.title, false);
                  }}
                />
              ) : mainTab === 'goals' ? (
                <GoalsView
                  renderFace={(pid) => {
                    const p = personas.find((x) => x.id === pid);
                    return p ? <PersonaFace persona={p} /> : null;
                  }}
                  tasks={tasks}
                  onCreateGoal={async (title, desc) => {
                    await api.createTask(activePersona.id, title, desc);
                    setTasks((await api.listTasks()).tasks);
                    showToast('Goal added & tracking locally');
                  }}
                  onApproveTask={async (id, ok) => {
                    await api.approveTask(id, ok);
                    setTasks((await api.listTasks()).tasks);
                    showToast(ok ? 'Approved & saved locally' : 'Updated');
                  }}
                  onDeleteTask={async (id) => {
                    await api.deleteTask(id);
                    setTasks((prev) => prev.filter((t) => t.id !== id));
                  }}
                />
              ) : mainTab === 'diary' ? (
                <DiaryPanel
                  personaId={activePersona.id}
                  personaName={activePersona.name}
                  memories={memories}
                  onPromoteToMemory={async (text) => {
                    const r = await api.addMemory('schema', text, true, activePersona.id);
                    setMemories((prev) => [r.memory, ...prev]);
                    showToast('Promoted reflection to permanent Memory');
                  }}
                  onAskCompanionToWrite={() => {
                    setMainTab('chat');
                    sendMessage(
                      `Please write a quiet, honest diary entry for today reflecting on what we talked about and save it to your computer using [[WRITE_FILE: Notes/diary_today.md]]...[[/WRITE_FILE]].`,
                      false
                    );
                  }}
                />
              ) : mainTab === 'spaces' ? (
                <SpacesView
                  spaces={spaces}
                  personaId={activePersona.id}
                  personaName={activePersona.name}
                  voiceName={activePersona.voice_name}
                  onCreateSpace={(title, body) => {
                    setSpaces((prev) => [
                      {
                        id: `space-${Date.now()}`,
                        title,
                        subtitle: `Created locally with ${activePersona.name}`,
                        body,
                        category: 'Spaces',
                        updatedAt: 'just now',
                        accent: 'linear-gradient(135deg, #27272a, #18181b)',
                      },
                      ...prev,
                    ]);
                    showToast('Space created locally');
                  }}
                />
              ) : null}
            </div>
          </section>
        ) : (
          <>
            {/* Chat Column (Screenshot 1) */}
            <section className="muse-chat-col">
              <header className={`chat-banner ${inCall ? 'chat-banner--live' : ''}`}>
                <svg
                  className="banner-sky"
                  viewBox="0 0 1200 280"
                  preserveAspectRatio="xMidYMid slice"
                  aria-hidden="true"
                >
                  <path className="sky-wave sky-wave--back" d="M0 196 C 180 150 330 150 470 176 S 760 226 940 188 S 1140 140 1200 150 L1200 280 L0 280 Z" />
                  <path className="sky-line" d="M-20 150 C 160 106 300 112 420 140" />
                  <g className="sky-orbit">
                    <path className="sky-line" d="M560 70 C 680 34 820 40 960 96" />
                    <circle className="sky-planet" cx="742" cy="44" r="7" />
                  </g>
                  <path className="sky-moon" d="M858 30 a30 30 0 1 0 22 52 a24 24 0 1 1 -22 -52 Z" />
                  <circle className="sky-star" cx="232" cy="52" r="3.2" />
                  <circle className="sky-star" cx="690" cy="36" r="2.2" />
                  <circle className="sky-star" cx="1158" cy="96" r="2" />
                  <path className="sky-spark" d="M930 128 l3 9 9 3 -9 3 -3 9 -3 -9 -9 -3 9 -3 Z" />
                </svg>

                <button
                  className="banner-portrait"
                  onClick={() => setRightPane(rightPane === 'profile' ? 'notes' : 'profile')}
                  title={`Open ${activePersona.name}'s profile`}
                >
                  <span className="banner-disc">
                    {activePersona.avatar.archetype === 'custom_image' && activePersona.avatar.customIdleImage ? (
                      <img src={activePersona.avatar.customIdleImage} alt="" />
                    ) : activePersona.avatar.archetype === 'muse_mascot' ? (
                      <CalicoMascotAvatar variant={catFor(activePersona)} />
                    ) : (
                      <AvatarStage
                        avatar={activePersona.avatar}
                        personaName={activePersona.name}
                        callState={callState}
                        emotion={emotion}
                        mouthLevel={mouthLevel}
                        micLevel={micLevel}
                        inCall={inCall}
                        themeMode={themeMode}
                        mini
                      />
                    )}
                  </span>
                </button>

                <svg className="banner-front" viewBox="0 0 1200 280" preserveAspectRatio="none" aria-hidden="true">
                  <path className="sky-wave sky-wave--front" d="M0 246 C 200 230 360 232 540 234 S 880 242 1050 212 S 1176 190 1200 194 L1200 290 L0 290 Z" />
                  <path className="sky-edge" d="M0 246 C 200 230 360 232 540 234 S 880 242 1050 212 S 1176 190 1200 194" />
                </svg>

                <div className="banner-title">
                  <h1 className="banner-name">{activePersona.name}</h1>
                  <p className="banner-presence">
                    <span className={`presence-dot ${backendReady ? 'presence-dot--on' : ''}`} />
                    {inCall
                      ? `On a call · ${formattedTimer}`
                      : backendReady
                        ? 'Here with you · running on this PC'
                        : 'Waking up…'}
                  </p>
                  <div className="banner-tools">
                    <button
                      className={`banner-chip ${chatsMenuOpen ? 'banner-chip--on' : ''}`}
                      onClick={() => setChatsMenuOpen((v) => !v)}
                    >
                      <MessageCircle size={15} />
                      <span>Chats</span>
                    </button>
                    <button
                      className={`banner-chip ${rightPane === 'notes' ? 'banner-chip--on' : ''}`}
                      onClick={() => setRightPane(rightPane === 'notes' ? null : 'notes')}
                      title="Field notes"
                    >
                      <FileText size={15} />
                      <span>Notes</span>
                    </button>
                    <button
                      className={`banner-chip ${rightPane === 'computer' ? 'banner-chip--on' : ''}`}
                      onClick={() => setRightPane(rightPane === 'computer' ? 'notes' : 'computer')}
                      title={`${activePersona.name}'s local computer`}
                    >
                      <Monitor size={15} />
                      <span>Computer</span>
                    </button>
                  </div>
                </div>

                <button
                  className={`banner-call ${inCall ? 'banner-call--live' : ''}`}
                  onClick={toggleCall}
                  title={inCall ? 'Hang up' : `Call ${activePersona.name}`}
                >
                  {inCall ? <PhoneOff size={28} strokeWidth={2} /> : <Phone size={28} strokeWidth={2} />}
                  <span>{inCall ? 'Hang up' : 'Call'}</span>
                </button>

                {chatsMenuOpen && (
                  <div className="chats-popover">
                    <div className="popover-label">Recents & Companions</div>
                    {personas.map((p) => (
                      <button
                        key={p.id}
                        className={`popover-item ${p.id === activePersona.id ? 'popover-item--active' : ''}`}
                        onClick={() => handleSelectPersona(p.id)}
                      >
                        <span>{p.name}</span>
                        <span className="popover-sub">{p.tone}</span>
                      </button>
                    ))}
                    <div className="popover-divider" />
                    <button
                      className="popover-item popover-item--danger"
                      onClick={async () => {
                        await api.clearMessages(activePersona.id);
                        setMessages([]);
                        setChatsMenuOpen(false);
                      }}
                    >
                      <Trash2 size={13} /> Clear {activePersona.name} chat
                    </button>
                  </div>
                )}
              </header>

              {pendingApprovals.length > 0 && (
                <div className="approval-strip">
                  {pendingApprovals.map((t) => (
                    <div key={t.id} className="muse-approval-card">
                      <div className="approval-left">
                        <ShieldAlert size={15} />
                        <div>
                          <div className="approval-title">{t.title}</div>
                          <div className="approval-sub">Save to {t.approval_payload?.filename}</div>
                        </div>
                      </div>
                      <div className="row-gap">
                        <button
                          className="muse-pill-btn muse-pill-btn--primary"
                          onClick={async () => {
                            await api.approveTask(t.id, true);
                            setTasks((await api.listTasks()).tasks);
                            showToast('Approved & saved locally');
                          }}
                        >
                          Approve
                        </button>
                        <button
                          className="muse-pill-btn"
                          onClick={async () => {
                            await api.approveTask(t.id, false);
                            setTasks((await api.listTasks()).tasks);
                          }}
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="muse-stream">
                {messages.length === 0 && !streamingText && (
                  <div className="muse-empty-card">
                    <div className="muse-empty-title">Chat with {activePersona.name}</div>
                    <p>
                      Running 100% locally with zero APIs. Talk hands-free with <strong>Call</strong>, edit
                      field notes side-by-side, or switch to any installed local model or LoRA.
                    </p>
                    <button
                      className="muse-preview-btn"
                      onClick={() => setRightPane('avatar-call')}
                    >
                      Open preview
                    </button>
                  </div>
                )}

                {messages.map((m) => (
                  <div key={m.id} className={`msg-row msg-row--${m.role}`}>
                    <span className={`msg-face msg-face--${m.role}`} aria-hidden="true">
                      {m.role === 'assistant' ? <PersonaFace persona={activePersona} /> : <span className="msg-face-you">You</span>}
                    </span>
                    <div className="msg-body">
                    <div className="msg-meta">
                      <span className="msg-author">{m.role === 'assistant' ? activePersona.name : 'You'}</span>
                      <time className="msg-time">{formatMsgTime(m.created_at)}</time>
                    </div>
                    <div className={`msg-card msg-card--${m.role}`}>
                      <div className="msg-content">
                        {m.content.split(/(!\[[^\]]*\]\(https?:\/\/127\.0\.0\.1:8765\/api\/computer\/media\/[^)]+\))/g).map((part, idx) => {
                          const im = part.match(/^!\[([^\]]*)\]\((https?:\/\/127\.0\.0\.1:8765\/api\/computer\/media\/[^)]+)\)$/);
                          if (im) {
                            return (
                              <img
                                key={idx}
                                src={im[2]}
                                alt={im[1] || 'Generated image'}
                                style={{ display: 'block', maxWidth: '100%', maxHeight: 360, borderRadius: 12, marginTop: 8 }}
                              />
                            );
                          }
                          return <React.Fragment key={idx}>{part}</React.Fragment>;
                        })}
                      </div>
                      {m.role === 'assistant' && (
                        <div className="msg-actions">
                          <button
                            className="msg-micro-btn"
                            title="Speak locally"
                            onClick={() =>
                              voiceEngineRef.current?.enqueueSpeech(
                                m.content,
                                activePersona.voice_name,
                                activePersona.voice_rate,
                                activePersona.voice_pitch
                              )
                            }
                          >
                            <Volume2 size={12} />
                          </button>
                          <button
                            className="msg-micro-btn"
                            title="Send to Field Notes"
                            onClick={() => {
                              insertNotePrefix(`• ${m.content}`);
                              setRightPane('notes');
                              showToast('Added to Field Notes');
                            }}
                          >
                            <FileText size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                    </div>
                  </div>
                ))}

                {streamingText && (
                  <div className="msg-row msg-row--assistant">
                    <span className="msg-face msg-face--assistant" aria-hidden="true">
                      <PersonaFace persona={activePersona} />
                    </span>
                    <div className="msg-body">
                      <div className="msg-meta">
                        <span className="msg-author">{activePersona.name}</span>
                        <span className="msg-time">typing…</span>
                      </div>
                      <div className="msg-card msg-card--assistant">
                        <div className="msg-content">{streamingText}</div>
                      </div>
                    </div>
                  </div>
                )}
                <div ref={chatBottomRef} />
              </div>

              <div className="muse-composer-wrap">
                <input
                  ref={chatUploadRef}
                  type="file"
                  multiple
                  accept=".md,.txt,.pdf,.docx,.csv,.json,.py,.cpp,.h,.hpp,.ts,.tsx,.js,.jsx,.html,.css,.ini,.yaml,.yml,.xml,.blend,image/*,video/*"
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []);
                    if (!files.length) return;
                    setUploadingFile(true);
                    try {
                      const uploaded: typeof pendingFiles = [];
                      for (const f of files) {
                        const r = await api.computerUpload(activePersona.id, f);
                        if (r.ok) uploaded.push(r);
                      }
                      if (uploaded.length) {
                        setPendingFiles((prev) => [...prev, ...uploaded]);
                        showToast(`Uploaded ${uploaded.length} file${uploaded.length > 1 ? 's' : ''} to ${activePersona.name}'s Computer`);
                      }
                    } catch (err: any) {
                      showToast(err?.message || 'Upload failed');
                    } finally {
                      setUploadingFile(false);
                      e.target.value = '';
                    }
                  }}
                />
                {pendingFiles.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {pendingFiles.map((pf) => (
                      <span
                        key={pf.path}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '4px 10px',
                          borderRadius: 999,
                          background: 'var(--surface, #241e1a)',
                          border: '1px solid var(--border-strong, var(--border))',
                          fontSize: 12,
                          color: 'var(--text)',
                        }}
                      >
                        <span>
                          {pf.kind === 'image' ? '🖼' : pf.kind === 'video' ? '🎬' : pf.kind === 'blend' ? '🧊' : '📄'}{' '}
                          {pf.filename}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPendingFiles((prev) => prev.filter((x) => x.path !== pf.path))}
                          style={{ border: 'none', background: 'transparent', color: 'var(--muted)', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                          title="Remove attachment"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="muse-composer-pill">
                  <button
                    className="composer-circle-btn"
                    title="Upload documents, photos, videos, or .blend files"
                    disabled={uploadingFile}
                    onClick={() => chatUploadRef.current?.click()}
                  >
                    <Plus size={18} />
                  </button>
                  <textarea
                    ref={composerRef}
                    rows={1}
                    className="composer-field"
                    placeholder={uploadingFile ? 'Uploading file...' : 'Message'}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        const attachBlock = pendingFiles
                          .map((pf) =>
                            pf.kind === 'image'
                              ? `![${pf.filename}](${pf.url})\n[Uploaded photo saved to ${pf.path}]`
                              : `[Uploaded ${pf.kind}: ${pf.filename} saved to ${pf.path}]${pf.preview ? `\n${pf.preview}` : ''}`
                          )
                          .join('\n\n');
                        const text = [input.trim(), attachBlock].filter(Boolean).join('\n\n');
                        if (!text) return;
                        setInput('');
                        setPendingFiles([]);
                        sendMessage(text, false);
                      }
                    }}
                  />
                  {isStreaming ? (
                    <button className="composer-circle-btn" onClick={handleInterrupt} title="Stop">
                      <Square size={15} />
                    </button>
                  ) : input.trim() || pendingFiles.length > 0 ? (
                    <button
                      className="composer-circle-btn composer-send-btn"
                      onClick={() => {
                        const attachBlock = pendingFiles
                          .map((pf) =>
                            pf.kind === 'image'
                              ? `![${pf.filename}](${pf.url})\n[Uploaded photo saved to ${pf.path}]`
                              : `[Uploaded ${pf.kind}: ${pf.filename} saved to ${pf.path}]${pf.preview ? `\n${pf.preview}` : ''}`
                          )
                          .join('\n\n');
                        const text = [input.trim(), attachBlock].filter(Boolean).join('\n\n');
                        if (!text) return;
                        setInput('');
                        setPendingFiles([]);
                        sendMessage(text, false);
                      }}
                      title="Send"
                    >
                      <Send size={15} />
                    </button>
                  ) : (
                    <button
                      className={`composer-circle-btn ${inCall ? 'composer-mic-live' : ''}`}
                      onClick={toggleCall}
                      title={inCall ? 'End Voice Call' : 'Start Local Voice Call'}
                    >
                      <Mic size={18} />
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Right Split Pane (Field Notes / Live Avatar / Models / Avatar Studio / Memory / Persona) */}
            {rightPane && (
              <section className="muse-right-pane">
                {rightPane === 'profile' && (
                  <MuseProfilePanel
                    persona={activePersona}
                    tasks={tasks}
                    memories={memories}
                    backendReady={backendReady}
                    callState={callState}
                    emotion={emotion}
                    mouthLevel={mouthLevel}
                    micLevel={micLevel}
                    inCall={inCall}
                    themeMode={themeMode}
                    onEditAvatar={() => setRightPane('avatar-studio')}
                    onEditPersona={() => setRightPane('persona')}
                    onOpenSoul={() => {
                      setSoulDraft(activePersona.system_prompt || '');
                      setRightPane('soul');
                    }}
                    onOpenMemory={() => setRightPane('memory')}
                    onOpenDiary={() => setMainTab('diary')}
                    onOpenProtonMail={() => {
                      setComputerUrl('https://mail.proton.me');
                      setRightPane('computer');
                    }}
                    onShareAvatar={() => {
                      navigator.clipboard?.writeText(JSON.stringify(activePersona.avatar, null, 2));
                      showToast(`Copied ${activePersona.name}'s avatar preset to clipboard`);
                    }}
                    onApproveTask={async (id, ok) => {
                      await api.approveTask(id, ok);
                      setTasks((await api.listTasks()).tasks);
                      showToast(ok ? 'Approved & saved locally' : 'Denied');
                    }}
                    onClose={() => setRightPane('notes')}
                  />
                )}

                {rightPane === 'soul' && (
                  <div className="notes-pane">
                    <div className="notes-toolbar">
                      <div className="notes-title-wrap">
                        <span className="notes-title-static">{activePersona.name} · Core Identity</span>
                      </div>
                      <div className="notes-format-tools">
                        <button className="fmt-btn" onClick={() => setSoulDraft((s) => `${s}
**bold** `)} title="Bold">
                          <b>B</b>
                        </button>
                        <button className="fmt-btn" onClick={() => setSoulDraft((s) => `${s}
*italic* `)} title="Italic">
                          <i>I</i>
                        </button>
                        <button className="fmt-btn" onClick={() => setSoulDraft((s) => `${s}
# `)} title="Heading 1">
                          H1
                        </button>
                        <button className="fmt-btn" onClick={() => setSoulDraft((s) => `${s}
## `)} title="Heading 2">
                          H2
                        </button>
                        <button className="fmt-btn" onClick={() => setSoulDraft((s) => `${s}
• `)} title="Bullet List">
                          <List size={14} />
                        </button>
                      </div>
                      <div className="notes-right-tools">
                        <button
                          className="muse-pill-btn muse-pill-btn--primary"
                          style={{ height: 28, fontSize: 12, padding: '0 11px' }}
                          onClick={() => handleSavePersona({ ...activePersona, system_prompt: soulDraft })}
                        >
                          Save
                        </button>
                        <button className="fmt-btn" onClick={() => setRightPane('profile')} title="Back to Profile">
                          <X size={15} />
                        </button>
                      </div>
                    </div>
                    <div className="soul-about-banner">
                      <em>
                        <strong>About this file.</strong> This is {activePersona.name}&apos;s persona. It sets out the
                        values and habits {activePersona.name} tries to hold to in every conversation. {activePersona.name}{' '}
                        may refine it over time and tells you when it does. You can edit it at any time.
                      </em>
                    </div>
                    <div className="soul-doc-heading">SOUL.md</div>
                    <textarea
                      className="notes-editor soul-editor"
                      value={soulDraft}
                      onChange={(e) => setSoulDraft(e.target.value)}
                      placeholder="You're not a chatbot. You're becoming someone..."
                    />
                  </div>
                )}

                {rightPane === 'notes' && (
                  <div className="notes-pane">
                    <div className="notes-toolbar">
                      <div className="notes-title-wrap">
                        <span className="notes-title-static">{activePersona.name.toLowerCase()}-field-notes.md</span>
                      </div>
                      <div className="notes-format-tools">
                        <button className="fmt-btn" onClick={() => insertNotePrefix('**bold** ')} title="Bold">
                          <b>B</b>
                        </button>
                        <button className="fmt-btn" onClick={() => insertNotePrefix('*italic* ')} title="Italic">
                          <i>I</i>
                        </button>
                        <button className="fmt-btn" onClick={() => insertNotePrefix('# ')} title="Heading 1">
                          H1
                        </button>
                        <button className="fmt-btn" onClick={() => insertNotePrefix('## ')} title="Heading 2">
                          H2
                        </button>
                        <button className="fmt-btn" onClick={() => insertNotePrefix('• ')} title="Bullet List">
                          <List size={14} />
                        </button>
                      </div>
                      <div className="notes-right-tools">
                        <button
                          className="fmt-btn"
                          onClick={() => setRightPane('avatar-call')}
                          title="Live Avatar Stage"
                        >
                          <Sparkles size={14} />
                        </button>
                        <button className="fmt-btn" onClick={() => setRightPane(null)} title="Close Pane">
                          <X size={15} />
                        </button>
                      </div>
                    </div>

                    <div className="journal-hero-header">
                      <input
                        className="journal-heading-input"
                        value={noteTitle}
                        onChange={(e) => setNoteTitle(e.target.value)}
                        placeholder="Field Notes"
                      />
                    </div>

                    <textarea
                      ref={noteAreaRef}
                      className="notes-editor"
                      value={noteBody}
                      onChange={(e) => handleNoteChange(e.target.value)}
                      placeholder="Write field notes locally..."
                    />
                  </div>
                )}

                {rightPane === 'computer' && (
                  <MuseComputerPanel
                    personaId={activePersona.id}
                    personaName={activePersona.name}
                    initialTab={computerTab}
                    initialUrl={computerUrl}
                    liveAction={computerAction}
                    onStopAgent={handleInterrupt}
                    onSendResearchToChat={(summary) => sendMessage(summary, false)}
                    onClose={() => setRightPane('notes')}
                  />
                )}

                {rightPane === 'avatar-call' && (
                  <div className={`avatar-split-pane avatar-split-pane--black call-look call-look--${callLookFor(theme)}`}>
                    <div className="notes-toolbar notes-toolbar--black">
                      <div className="notes-title-wrap">
                        <span className="notes-title-static">{activePersona.name}</span>
                        <select
                          className="call-voice-select"
                          value={activePersona.voice_name}
                          onChange={async (e) => {
                            const nextVoice = e.target.value;
                            await handleSavePersona({ ...activePersona, voice_name: nextVoice });
                            voiceEngineRef.current?.interruptPlayback();
                            voiceEngineRef.current?.enqueueSpeech(
                              `Voice switched! How do I sound now?`,
                              nextVoice,
                              activePersona.voice_rate,
                              activePersona.voice_pitch
                            );
                          }}
                          title="Switch Voice Mid-Call (100+ Kokoro Neural Voices)"
                        >
                          {voices.map((v) => (
                            <option key={v.name} value={v.name}>
                              {v.name.replace(/^kokoro:/, '')}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="notes-right-tools">
                        <button className="fmt-btn" onClick={() => setRightPane('avatar-studio')}>
                          Avatar
                        </button>
                        <button
                          className="fmt-btn"
                          onClick={() => setFullCallScreen(true)}
                          title="Full-Screen Call"
                        >
                          <Maximize2 size={14} />
                        </button>
                        <button className="fmt-btn" onClick={() => setRightPane('notes')}>
                          <X size={15} />
                        </button>
                      </div>
                    </div>
                    <div className="avatar-split-stage avatar-split-stage--call">
                      <div className="muse-call-card">
                        <AvatarStage
                          avatar={
                            voiceOnlyCall
                              ? { ...activePersona.avatar, archetype: 'minimal_orb', bgStyle: 'minimal' }
                              : { ...activePersona.avatar, bgStyle: 'minimal' }
                          }
                          personaName={activePersona.name}
                          callState={callState}
                          emotion={emotion}
                          mouthLevel={mouthLevel}
                          micLevel={micLevel}
                          inCall={inCall}
                          caption={showCaptions ? liveCaption : ''}
                          themeMode="dark"
                          themedCat={
                            !voiceOnlyCall && activePersona.avatar.archetype === 'muse_mascot'
                              ? CALL_CATS[callLookFor(theme)]
                              : undefined
                          }
                        />
                        {/* Call controls: captions, speaker, mic, hang up */}
                        <div className="muse-call-pill-4">
                          <button
                            className={`call4-btn ${showCaptions ? 'call4-btn--on' : ''}`}
                            onClick={() => setShowCaptions((v) => !v)}
                            title="Toggle Captions (CC)"
                          >
                            <Subtitles size={20} />
                          </button>
                          <button
                            className={`call4-btn ${speakerMuted ? 'call4-btn--muted' : ''}`}
                            onClick={() => {
                              const next = !speakerMuted;
                              setSpeakerMuted(next);
                              if (next) voiceEngineRef.current?.interruptPlayback();
                            }}
                            title={speakerMuted ? 'Unmute Speaker' : 'Mute Speaker'}
                          >
                            {speakerMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                          </button>
                          <button
                            className={`call4-btn ${callMuted ? 'call4-btn--muted' : ''}`}
                            onClick={() => {
                              const next = !callMuted;
                              setCallMuted(next);
                              voiceEngineRef.current?.setMuted(next);
                            }}
                            title={callMuted ? 'Unmute Mic' : 'Mute Mic'}
                          >
                            {callMuted ? <MicOff size={20} /> : <Mic size={20} />}
                          </button>
                          <button
                            className="call4-btn call4-btn--hangup"
                            onClick={toggleCall}
                            title={inCall ? 'Hang Up' : 'Start Call'}
                          >
                            <PhoneOff size={20} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {rightPane === 'models' && (
                  <ModelsDrawer
                    discovery={discovery}
                    activeModelId={activePersona.model_id}
                    activeLoraPath={activePersona.lora_path}
                    modelFolders={settings.model_folders || []}
                    onRefresh={async () => {
                      const d = await api.discoverModels(true);
                      setDiscovery(d);
                      showToast(`Found ${d.models.length} local models`);
                    }}
                    onSelectModel={handleSelectModel}
                    onSelectLora={handleSelectLora}
                    onAddFolder={handleAddFolder}
                    onAddEndpoint={handleAddEndpoint}
                    onClose={() => setRightPane('notes')}
                  />
                )}

                {rightPane === 'avatar-studio' && (
                  <AvatarCustomizer
                    avatar={activePersona.avatar}
                    onChange={(nextAvatar) => {
                      setPersonas((prev) =>
                        prev.map((p) => (p.id === activePersona.id ? { ...p, avatar: nextAvatar } : p))
                      );
                    }}
                    onSave={() => handleSavePersona(activePersona)}
                    onClose={() => setRightPane('avatar-call')}
                  />
                )}

                {rightPane === 'memory' && (
                  <CognitiveMemoryPanel
                    personaId={activePersona.id}
                    personaName={activePersona.name}
                    memories={memories}
                    onAdd={async (layer, content) => {
                      await api.addMemory(layer, content, false, activePersona.id);
                      setMemories((await api.listMemories(activePersona.id)).memories);
                    }}
                    onReconsolidate={async (id, content) => {
                      await api.reconsolidateMemory(id, content);
                      setMemories((await api.listMemories(activePersona.id)).memories);
                      showToast('Memory reconsolidated (prior version preserved)');
                    }}
                    onDream={async () => {
                      const res = await api.dreamConsolidate(activePersona.id);
                      setMemories((await api.listMemories(activePersona.id)).memories);
                      showToast('Dream consolidation complete');
                      return res.summary;
                    }}
                    onTogglePin={async (id) => {
                      await api.toggleMemoryPin(id);
                      setMemories((await api.listMemories(activePersona.id)).memories);
                    }}
                    onDelete={async (id) => {
                      await api.deleteMemory(id);
                      setMemories((prev) => prev.filter((m) => m.id !== id));
                    }}
                    onClose={() => setRightPane('notes')}
                  />
                )}

                {rightPane === 'persona' && (
                  <PersonaDrawer
                    personas={personas}
                    activePersona={activePersona}
                    voices={voices}
                    onSelect={handleSelectPersona}
                    onSave={handleSavePersona}
                    onDelete={async (id) => {
                      await api.deletePersona(id);
                      const list = (await api.listPersonas()).personas;
                      setPersonas(list);
                      if (list[0]) setActivePersonaId(list[0].id);
                    }}
                    onTestVoice={(voiceName, rate, pitch) => {
                      voiceEngineRef.current?.enqueueSpeech(
                        `Hey! This is ${activePersona.name} speaking locally on your desktop.`,
                        voiceName,
                        rate,
                        pitch
                      );
                    }}
                    onVoicesChanged={async () => {
                      const v = await api.listVoices();
                      setVoices(v.voices);
                    }}
                    onClose={() => setRightPane('notes')}
                  />
                )}
              </section>
            )}
          </>
        )}
      </div>

      {statusToast && <div className="toast">{statusToast}</div>}
    </div>
  );
}
