import React, { useState } from 'react';
import { Film, Sparkles, Upload, Wand2, X } from 'lucide-react';
import { api } from '../api';
import { AvatarArchetype, AvatarConfig } from '../types';
import { CatPicker } from './CatPicker';

interface AvatarCustomizerProps {
  avatar: AvatarConfig;
  onChange: (next: AvatarConfig) => void;
  onSave: () => void;
  onClose: () => void;
}

const ARCHETYPES: Array<{ id: AvatarArchetype; label: string }> = [
  { id: 'muse_mascot', label: 'Cat' },
  { id: 'hyena', label: 'Hyena' },
  { id: 'fox_wolf', label: 'Fox / Wolf' },
  { id: 'dragon', label: 'Dragon' },
  { id: 'stylized_persona', label: 'Human / Anime' },
  { id: 'hologram', label: 'Cyber Holo' },
  { id: 'minimal_orb', label: 'Voice Orb' },
  { id: 'custom_image', label: 'Image / GIF' },
  { id: 'custom_video', label: 'Video Loop' },
  { id: 'custom_svg', label: 'Custom SVG' },
];

export const AvatarCustomizer: React.FC<AvatarCustomizerProps> = ({
  avatar,
  onChange,
  onSave,
  onClose,
}) => {
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genNote, setGenNote] = useState('');

  const update = (patch: Partial<AvatarConfig>) => onChange({ ...avatar, ...patch });

  const handleImageUpload = (field: 'customIdleImage' | 'customTalkImage') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        update({ [field]: reader.result, archetype: 'custom_image' });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        update({ customVideoUrl: reader.result, archetype: 'custom_video' });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGeneratePrompt = async () => {
    if (!prompt.trim()) return;
    setGenerating(true);
    setGenNote('');
    try {
      const res = await api.generateAvatarFromPrompt(prompt.trim());
      if (res.ok && res.mode === 'sd_local' && res.imageDataUrl) {
        update({ archetype: 'custom_image', customIdleImage: res.imageDataUrl, mediaFit: 'full' });
      } else if (res.ok && res.patch) {
        update(res.patch as Partial<AvatarConfig>);
      }
      if (res.note) setGenNote(res.note);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="drawer-card">
      <div className="drawer-header">
        <div className="drawer-title">
          <Sparkles size={16} />
          <span>Avatar Studio — Make It Anything</span>
        </div>
        <button className="icon-btn" onClick={onClose} title="Close">
          <X size={16} />
        </button>
      </div>

      <div className="drawer-body">
        {/* Prompt-to-Avatar Generator (uses local SD WebUI :7860 if running, or instant local builder) */}
        <label className="field-label">Describe Any Avatar</label>
        <div className="input-row">
          <input
            className="text-input"
            placeholder="e.g. spotted hyena with headphones, silver dragon..."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleGeneratePrompt();
            }}
          />
          <button className="secondary-btn" onClick={handleGeneratePrompt} disabled={generating}>
            <Wand2 size={14} /> {generating ? '...' : 'Make'}
          </button>
        </div>
        {genNote && <div className="hint-text">{genNote}</div>}

        <label className="field-label">Species / Form / Media</label>
        <div className="chip-grid">
          {ARCHETYPES.map((a) => (
            <button
              key={a.id}
              className={`chip-btn ${avatar.archetype === a.id ? 'chip-btn--active' : ''}`}
              onClick={() => update({ archetype: a.id })}
            >
              {a.label}
            </button>
          ))}
        </div>

        {avatar.archetype === 'muse_mascot' && (
          <>
            <label className="field-label">Which cat</label>
            <CatPicker value={avatar.catVariant || 'calico'} onChange={(c) => update({ catVariant: c })} />
          </>
        )}

        {avatar.archetype === 'custom_image' && (
          <div className="upload-group">
            <label className="upload-box">
              <Upload size={14} />
              <span>{avatar.customIdleImage ? 'Change Idle Image / GIF' : 'Upload Any Image or Animated GIF'}</span>
              <input type="file" accept="image/*,.gif,.webp,.png,.jpg" hidden onChange={handleImageUpload('customIdleImage')} />
            </label>
            <label className="upload-box">
              <Upload size={14} />
              <span>{avatar.customTalkImage ? 'Change Talking Image / GIF' : 'Upload Talking Frame (Optional PNGTuber)'}</span>
              <input type="file" accept="image/*,.gif,.webp,.png,.jpg" hidden onChange={handleImageUpload('customTalkImage')} />
            </label>
          </div>
        )}

        {avatar.archetype === 'custom_video' && (
          <div className="upload-group">
            <label className="upload-box">
              <Film size={14} />
              <span>{avatar.customVideoUrl ? 'Change Looping Video' : 'Upload Looping MP4 / WebM Avatar'}</span>
              <input type="file" accept="video/mp4,video/webm" hidden onChange={handleVideoUpload} />
            </label>
          </div>
        )}

        {avatar.archetype === 'custom_svg' && (
          <div className="input-col">
            <label className="field-label">Paste Any Custom SVG Code</label>
            <textarea
              className="textarea-input"
              rows={4}
              placeholder="<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'>...</svg>"
              value={avatar.customSvg || ''}
              onChange={(e) => update({ customSvg: e.target.value, archetype: 'custom_svg' })}
            />
          </div>
        )}

        {(avatar.archetype === 'custom_image' ||
          avatar.archetype === 'custom_video' ||
          avatar.archetype === 'custom_svg') && (
          <>
            <label className="field-label">Framing</label>
            <div className="chip-grid">
              <button
                className={`chip-btn ${(avatar.mediaFit || 'circle') === 'circle' ? 'chip-btn--active' : ''}`}
                onClick={() => update({ mediaFit: 'circle' })}
              >
                Circle Portrait
              </button>
              <button
                className={`chip-btn ${avatar.mediaFit === 'full' ? 'chip-btn--active' : ''}`}
                onClick={() => update({ mediaFit: 'full' })}
              >
                Full Frame
              </button>
            </div>
          </>
        )}

        <div className="color-row">
          <div>
            <label className="field-label">Primary</label>
            <input type="color" value={avatar.primaryColor} onChange={(e) => update({ primaryColor: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Secondary</label>
            <input type="color" value={avatar.secondaryColor} onChange={(e) => update({ secondaryColor: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Accent</label>
            <input type="color" value={avatar.accentColor} onChange={(e) => update({ accentColor: e.target.value })} />
          </div>
          <div>
            <label className="field-label">Eyes</label>
            <input type="color" value={avatar.eyeColor} onChange={(e) => update({ eyeColor: e.target.value })} />
          </div>
        </div>

        <label className="field-label">Ears / Silhouette</label>
        <div className="chip-grid">
          {(['none', 'fluffy', 'cat', 'bunny', 'antenna', 'horns'] as const).map((ear) => (
            <button
              key={ear}
              className={`chip-btn ${avatar.earStyle === ear ? 'chip-btn--active' : ''}`}
              onClick={() => update({ earStyle: ear })}
            >
              {ear}
            </button>
          ))}
        </div>

        <label className="field-label">Accessory</label>
        <div className="chip-grid">
          {(['none', 'headphones', 'glasses', 'halo', 'crown'] as const).map((acc) => (
            <button
              key={acc}
              className={`chip-btn ${avatar.accessory === acc ? 'chip-btn--active' : ''}`}
              onClick={() => update({ accessory: acc })}
            >
              {acc}
            </button>
          ))}
        </div>

        <label className="field-label">Stage Backdrop</label>
        <div className="chip-grid">
          {(['minimal', 'aurora', 'sunset', 'midnight', 'forest'] as const).map((bg) => (
            <button
              key={bg}
              className={`chip-btn ${avatar.bgStyle === bg ? 'chip-btn--active' : ''}`}
              onClick={() => update({ bgStyle: bg })}
            >
              {bg}
            </button>
          ))}
        </div>

        <label className="field-label">
          Expression Intensity ({Math.round((avatar.expressionIntensity ?? 1) * 100)}%)
        </label>
        <input
          type="range"
          min={0.3}
          max={1.5}
          step={0.05}
          value={avatar.expressionIntensity ?? 1}
          onChange={(e) => update({ expressionIntensity: parseFloat(e.target.value) })}
          className="range-input"
        />

        <button className="primary-btn full-width" onClick={onSave}>
          Save Avatar to Persona
        </button>
      </div>
    </div>
  );
};
