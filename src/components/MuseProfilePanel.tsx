import React, { useState } from 'react';
import {
  AudioLines,
  Bell,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Fingerprint,
  Globe,
  Heart,
  List,
  Mail,
  Pencil,
  Settings,
  Share,
  ShieldCheck,
  UserCircle2,
  X,
  Zap,
} from 'lucide-react';
import { AgentTask, CallState, EmotionState, MemoryItem, Persona, ThemeMode } from '../types';
import { AvatarStage } from './AvatarStage';

type ProfileTab = 'activity' | 'approvals' | 'identity' | 'inbox';

interface MuseProfilePanelProps {
  persona: Persona;
  tasks: AgentTask[];
  memories: MemoryItem[];
  backendReady: boolean;
  callState: CallState;
  emotion: EmotionState;
  mouthLevel: number;
  micLevel: number;
  inCall: boolean;
  themeMode: ThemeMode;
  onEditAvatar: () => void;
  onEditPersona: () => void;
  onOpenSoul: () => void;
  onOpenMemory: () => void;
  onOpenDiary: () => void;
  onOpenProtonMail: () => void;
  onShareAvatar: () => void;
  onApproveTask: (id: string, ok: boolean) => void;
  onClose: () => void;
}

export const MuseProfilePanel: React.FC<MuseProfilePanelProps> = ({
  persona,
  tasks,
  memories,
  backendReady,
  callState,
  emotion,
  mouthLevel,
  micLevel,
  inCall,
  themeMode,
  onEditAvatar,
  onEditPersona,
  onOpenSoul,
  onOpenMemory,
  onOpenDiary,
  onOpenProtonMail,
  onShareAvatar,
  onApproveTask,
  onClose,
}) => {
  const [tab, setTab] = useState<ProfileTab>('identity');
  const [pencilOpen, setPencilOpen] = useState(false);

  const todayDate = new Date();
  const dateStamp = `${String(todayDate.getMonth() + 1).padStart(2, '0')}.${String(
    todayDate.getDate()
  ).padStart(2, '0')}.${String(todayDate.getFullYear()).slice(-2)}`;

  const scheduledTasks = tasks.filter((t) => t.status !== 'completed');
  const completedTasks = tasks.filter((t) => t.status === 'completed');

  return (
    <div className="profile-panel">
      <div className="profile-top-bar">
        <button className="icon-btn" onClick={onClose} title="Close Profile">
          <X size={18} />
        </button>
      </div>

      {/* Centered Avatar + Pencil Edit Badge + Name + Connected */}
      <div className="profile-hero">
        <div className="profile-avatar-wrap">
          <div className="profile-avatar-circle">
            <AvatarStage
              avatar={persona.avatar}
              personaName={persona.name}
              callState={callState}
              emotion={emotion}
              mouthLevel={mouthLevel}
              micLevel={micLevel}
              inCall={inCall}
              themeMode={themeMode}
              mini
            />
          </div>
          <button
            className="profile-edit-badge"
            onClick={() => setPencilOpen((v) => !v)}
            title="Avatar & Companion Options"
          >
            <Pencil size={13} />
          </button>

          {pencilOpen && (
            <div className="pencil-menu">
              <button
                className="pencil-menu-item"
                onClick={() => {
                  setPencilOpen(false);
                  onEditAvatar();
                }}
              >
                <UserCircle2 size={16} /> Change avatar
              </button>
              <button
                className="pencil-menu-item"
                onClick={() => {
                  setPencilOpen(false);
                  onEditPersona();
                }}
              >
                <Pencil size={15} /> Edit name
              </button>
              <button
                className="pencil-menu-item"
                onClick={() => {
                  setPencilOpen(false);
                  onEditPersona();
                }}
              >
                <AudioLines size={15} /> Change voice
              </button>
              <button
                className="pencil-menu-item"
                onClick={() => {
                  setPencilOpen(false);
                  onShareAvatar();
                }}
              >
                <Share size={15} /> Share avatar
              </button>
            </div>
          )}
        </div>

        <h2 className="profile-name">{persona.name}</h2>
        <div className="profile-status">
          <span className={`status-bolt ${backendReady ? 'status-bolt--on' : ''}`}>
            <Zap size={10} fill="currentColor" />
          </span>
          <span>{backendReady ? 'Connected' : 'Connecting...'}</span>
        </div>
      </div>

      {/* 4-tab segmented bar */}
      <div className="profile-tabs" role="tablist">
        <button
          className={`profile-tab ${tab === 'activity' ? 'profile-tab--active' : ''}`}
          onClick={() => setTab('activity')}
          title="Scheduled Tasks & Activity"
        >
          <List size={16} />
        </button>
        <span className="profile-tab-sep" />
        <button
          className={`profile-tab ${tab === 'approvals' ? 'profile-tab--active' : ''}`}
          onClick={() => setTab('approvals')}
          title="Approvals History"
        >
          <ShieldCheck size={16} />
        </button>
        <span className="profile-tab-sep" />
        <button
          className={`profile-tab ${tab === 'identity' ? 'profile-tab--active' : ''}`}
          onClick={() => setTab('identity')}
          title="Identity (SOUL & MEMORY)"
        >
          <Fingerprint size={16} />
        </button>
        <span className="profile-tab-sep" />
        <button
          className={`profile-tab ${tab === 'inbox' ? 'profile-tab--active' : ''}`}
          onClick={() => setTab('inbox')}
          title="Local Inbox"
        >
          <Mail size={16} />
        </button>
      </div>

      {/* Tab Body */}
      <div className="profile-content">
        {tab === 'activity' && (
          <div className="profile-section-stack">
            <div className="profile-section-head">
              <span>{scheduledTasks.length} scheduled tasks</span>
              <ChevronDown size={15} className="muted-ic" />
            </div>

            {scheduledTasks.length === 0 ? (
              <div className="empty-state">No scheduled tasks yet. Add one in Goals or Chat.</div>
            ) : (
              scheduledTasks.map((t) => (
                <div key={t.id} className="profile-list-row">
                  <Bell size={16} className="muted-ic" />
                  <div className="profile-row-text">
                    <div className="profile-row-title">{t.title}</div>
                    <div className="profile-row-sub">{t.status.replace('_', ' ')}</div>
                  </div>
                </div>
              ))
            )}

            <div className="profile-section-head" style={{ marginTop: 14 }}>
              <span>Today</span>
              <ChevronDown size={15} className="muted-ic" />
            </div>

            {completedTasks.length === 0 ? (
              <div className="profile-list-row">
                <CheckCircle2 size={16} className="muted-ic" />
                <div className="profile-row-text">
                  <div className="profile-row-title">Connected local model</div>
                  <div className="profile-row-sub">
                    Running {persona.model_id ? persona.model_id.split('\\').pop() : 'Muse Glimmer'} locally
                  </div>
                </div>
              </div>
            ) : (
              completedTasks.map((t) => (
                <div key={t.id} className="profile-list-row">
                  <CheckCircle2 size={16} className="muted-ic" />
                  <div className="profile-row-text">
                    <div className="profile-row-title">{t.title}</div>
                    <div className="profile-row-sub">{t.description || 'Completed locally'}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'approvals' && (
          <div className="profile-section-stack">
            <div className="profile-section-head">
              <span>Approvals history</span>
            </div>

            {tasks.length === 0 ? (
              <div className="profile-list-row">
                <Globe size={16} className="muted-ic" />
                <div className="profile-row-text">
                  <div className="profile-row-title">Local workspace access</div>
                  <div className="profile-row-sub">
                    {persona.name} always asks before saving files to your local workspace.
                  </div>
                </div>
              </div>
            ) : (
              tasks.map((t) => (
                <div key={t.id} className="profile-list-row">
                  <Globe size={16} className="muted-ic" />
                  <div className="profile-row-text">
                    <div className="profile-row-title">{t.title}</div>
                    <div className="profile-row-sub">
                      {t.approval_payload?.filename
                        ? `${persona.name} wants to save ${t.approval_payload.filename} locally.`
                        : t.description || 'Local task action'}
                    </div>
                    <div className="profile-row-meta">
                      {t.approval_status === 'approved'
                        ? 'Approved · local'
                        : t.approval_status === 'denied'
                        ? 'Denied · local'
                        : 'Awaiting approval'}
                    </div>
                    {t.approval_required && t.approval_status === 'pending' && (
                      <div className="row-gap" style={{ marginTop: 6 }}>
                        <button className="mini-ok" onClick={() => onApproveTask(t.id, true)}>
                          Approve
                        </button>
                        <button className="mini-no" onClick={() => onApproveTask(t.id, false)}>
                          Deny
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'identity' && (
          <div className="profile-section-stack">
            <div className="identity-name">{persona.name}</div>
            <button className="profile-edit-pill" onClick={onEditPersona}>
              <Pencil size={14} />
              <span>Edit</span>
            </button>

            <div className="soul-memory-grid">
              <button className="identity-card identity-card--soul" onClick={onOpenSoul}>
                <div>
                  <div className="identity-card-title">SOUL</div>
                  <div className="identity-card-sub">ACCESS WITH CARE</div>
                </div>
                <div className="identity-card-foot">
                  <span>{dateStamp}</span>
                  <Heart size={15} fill="currentColor" />
                </div>
              </button>

              <button className="identity-card identity-card--memory" onClick={onOpenMemory}>
                <div>
                  <div className="identity-card-title">MEMORY</div>
                  <div className="identity-card-sub">
                    {memories.length > 0 ? `${memories.length} MEMORIES` : 'ACCESS WITH CARE'}
                  </div>
                </div>
                <div className="identity-card-foot">
                  <span>{dateStamp}</span>
                  <Heart size={15} fill="currentColor" />
                </div>
              </button>
            </div>
            <button className="profile-edit-pill" style={{ marginTop: 6 }} onClick={onOpenDiary}>
              <BookOpen size={14} />
              <span>Open {persona.name}&apos;s Diary</span>
            </button>
          </div>
        )}

        {tab === 'inbox' && (
          <div className="profile-section-stack">
            <div className="profile-section-head">
              <span>Inbox</span>
              <Settings size={15} className="muted-ic" />
            </div>

            <div className="proton-card">
              <div className="proton-card-title">Proton Mail (No Phone Required)</div>
              <div className="proton-card-sub">
                Give {persona.name} their own private email inside their persistent local browser session.
              </div>
              <button className="muse-blue-btn" style={{ height: 32, fontSize: 12.5 }} onClick={onOpenProtonMail}>
                <Mail size={14} /> Open Proton Mail
              </button>
            </div>

            <div className="inbox-item">
              <div className="inbox-item-top">
                <span className="inbox-source">Local Engine</span>
                <span className="inbox-time">Now</span>
              </div>
              <div className="inbox-title">
                {persona.model_id ? persona.model_id.split('\\').pop() : 'Muse Glimmer Ready'}
              </div>
              <div className="inbox-preview">
                100% offline desktop runtime active. Voice calls, SOUL.md, and MEMORY stay on your PC.
              </div>
            </div>

            {memories.slice(0, 4).map((m) => (
              <div key={m.id} className="inbox-item">
                <div className="inbox-item-top">
                  <span className="inbox-source">Memory · {m.category}</span>
                  <span className="inbox-time">Saved</span>
                </div>
                <div className="inbox-preview">{m.content}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
