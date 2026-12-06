export type AvatarArchetype =
  | 'muse_mascot'
  | 'hyena'
  | 'fox_wolf'
  | 'dragon'
  | 'stylized_persona'
  | 'hologram'
  | 'minimal_orb'
  | 'custom_image'
  | 'custom_video'
  | 'custom_svg';

export type ViewLayout = 'chat' | 'side-by-side' | 'voice-only' | 'full-screen';

export type ThemeMode = 'dark' | 'light';

export type AccentPreset = 'muse-blue' | 'soft-pink' | 'mint-green' | 'warm-coral' | 'lavender' | 'mono';

export type CallState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'interrupted';

export type EmotionState =
  | 'neutral'
  | 'happy'
  | 'curious'
  | 'thinking'
  | 'empathetic'
  | 'surprised'
  | 'playful';

export interface MuseSpace {
  id: string;
  name: string;
  icon: string;
  description: string;
  items: string[];
}

/** 'calico' | 'cream' | 'smoke', or an id from the cat library (src/catLibrary.ts). */
export type CatVariant = string;

export interface AvatarConfig {
  archetype: AvatarArchetype;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  eyeColor: string;
  bgStyle: 'aurora' | 'sunset' | 'midnight' | 'forest' | 'minimal';
  accessory: 'none' | 'headphones' | 'glasses' | 'halo' | 'crown';
  earStyle: 'fluffy' | 'cat' | 'bunny' | 'antenna' | 'horns' | 'none';
  customIdleImage: string;
  customTalkImage: string;
  customVideoUrl?: string;
  customSvg?: string;
  mediaFit?: 'circle' | 'full';
  /** Which cat art the cat avatar uses. */
  catVariant?: CatVariant;
  expressionIntensity: number;
}

export interface Persona {
  id: string;
  name: string;
  tagline: string;
  system_prompt: string;
  tone: string;
  model_id: string;
  lora_path: string;
  voice_name: string;
  voice_rate: number;
  voice_pitch: number;
  avatar: AvatarConfig;
}

export interface ChatMessage {
  id: string;
  persona_id: string;
  role: 'user' | 'assistant';
  content: string;
  emotion: EmotionState;
  source: 'text' | 'voice';
  model_used?: string;
  created_at: number;
}

export interface MemoryItem {
  id: string;
  persona_id?: string;
  category?: string;
  layer?: 'episodic' | 'semantic' | 'procedural' | 'prospective' | 'schema';
  content: string;
  emotion?: string;
  salience?: number;
  strength?: number;
  effective_strength?: number;
  recall_count?: number;
  status?: 'active' | 'consolidated' | 'faded';
  version_history?: Array<{ previous: string; changed_at: number }>;
  pinned: number;
  created_at: number;
}

export interface TaskStep {
  title: string;
  status: 'pending' | 'running' | 'done' | 'awaiting_approval' | 'cancelled';
}

export interface AgentTask {
  id: string;
  persona_id: string;
  title: string;
  description: string;
  status: string;
  approval_required: boolean;
  approval_action: string;
  approval_payload: Record<string, any>;
  approval_status: string;
  steps: TaskStep[];
  result_text: string;
  created_at: number;
  updated_at: number;
}

export interface LocalModel {
  id: string;
  name: string;
  provider: string;
  providerLabel: string;
  endpoint?: string;
  path?: string;
  sizeLabel: string;
  ready: boolean;
}

export interface LocalLora {
  id: string;
  name: string;
  path: string;
  ready: boolean;
}

export interface LocalEngineStatus {
  name: string;
  type: string;
  url: string;
  online: boolean;
  count: number;
}

export interface ModelsDiscovery {
  models: LocalModel[];
  loras: LocalLora[];
  engines: LocalEngineStatus[];
  capabilities: Record<string, boolean>;
}

export interface LocalVoice {
  name: string;
  culture: string;
  gender: string;
  age: string;
  description: string;
  engine: string;
  /** Kokoro voices only: accent label and the blend recipe (base voice id -> weight, adds up to 1). */
  accent?: string;
  mix?: Record<string, number>;
  made_by?: string;
}

declare global {
  interface Window {
    museDesktop?: {
      minimize: () => void;
      maximize: () => void;
      close: () => void;
      setAlwaysOnTop: (flag: boolean) => void;
      setCompactMode: (compact: boolean) => void;
      pickModelFolder: () => Promise<string | null>;
      secretToken?: () => Promise<string | null>;
      openExternal?: (url: string) => Promise<void>;
    };
  }
}
