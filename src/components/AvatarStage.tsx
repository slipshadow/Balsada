import React, { useEffect, useRef } from 'react';
import { AvatarConfig, CallState, EmotionState, ThemeMode } from '../types';

interface AvatarStageProps {
  avatar: AvatarConfig;
  personaName: string;
  callState: CallState;
  emotion: EmotionState;
  mouthLevel: number;
  micLevel: number;
  inCall: boolean;
  caption?: string;
  themeMode?: ThemeMode;
  mini?: boolean;
  /** Image of the theme's headphone cat. When set, it replaces the drawn mascot, the backdrop is left
   * transparent (the call card shows through) and the glow and rings take their colours from the
   * CSS variables --call-glow, --call-ring and --call-rings (ring count) on the stage. */
  themedCat?: string;
}

const DARK_BG: Record<AvatarConfig['bgStyle'], [string, string]> = {
  aurora: ['#0a0b0f', '#151926'],
  sunset: ['#0d090e', '#241421'],
  midnight: ['#050608', '#11141c'],
  forest: ['#070e0c', '#0f241f'],
  minimal: ['#090a0d', '#14161c'],
};

const LIGHT_BG: Record<AvatarConfig['bgStyle'], [string, string]> = {
  aurora: ['#eef2ff', '#f8fafc'],
  sunset: ['#fdf2f8', '#fff7ed'],
  midnight: ['#f1f5f9', '#e2e8f0'],
  forest: ['#ecfdf5', '#f0fdfa'],
  minimal: ['#f4f5f7', '#ffffff'],
};

export const AvatarStage: React.FC<AvatarStageProps> = ({
  avatar,
  personaName,
  callState,
  emotion,
  mouthLevel,
  micLevel,
  inCall,
  caption,
  themeMode = 'dark',
  mini = false,
  themedCat,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({
    avatar,
    callState,
    emotion,
    mouthLevel,
    micLevel,
    inCall,
    themeMode,
    themedCat,
  });

  useEffect(() => {
    stateRef.current = { avatar, callState, emotion, mouthLevel, micLevel, inCall, themeMode, themedCat };
  }, [avatar, callState, emotion, mouthLevel, micLevel, inCall, themeMode, themedCat]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let blinkTimer = 2.6;
    let blinkAmount = 0;
    let smoothMouth = 0;
    let smoothMic = 0;
    let lastTime = performance.now();
    // themed-cat colours, read from CSS now and then (cheap, and follows theme changes)
    let themeLook: { glow: [number, number, number, number]; ring: [number, number, number, number]; rings: number } = {
      glow: [224, 122, 74, 0.7],
      ring: [201, 132, 106, 1],
      rings: 3,
    };
    let lookReadAt = 0;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;

      const {
        avatar: av,
        callState: cs,
        emotion: emo,
        mouthLevel: ml,
        micLevel: mic,
        themeMode: tm,
        themedCat: catSrc,
      } = stateRef.current;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(40, Math.floor(rect.width));
      const h = Math.max(40, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      smoothMouth += (ml - smoothMouth) * Math.min(1, dt * 18);
      smoothMic += (mic - smoothMic) * Math.min(1, dt * 14);

      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkAmount = 1;
        if (blinkTimer <= -0.13) {
          blinkAmount = 0;
          blinkTimer = 2.4 + Math.random() * 3.0;
        }
      }

      if (catSrc && !mini) {
        if (now - lookReadAt > 500) {
          lookReadAt = now;
          // resolve var()/color-mix() to plain rgb through a hidden probe, so the canvas can use them
          const probe = colorProbe(canvas);
          const resolve = (name: string, fallback: string) => {
            probe.style.color = `var(${name}, ${fallback})`;
            return toRgba(getComputedStyle(probe).color || fallback);
          };
          themeLook = {
            glow: resolve('--call-glow', rgba(themeLook.glow)),
            ring: resolve('--call-ring', rgba(themeLook.ring)),
            rings: Number(getComputedStyle(canvas).getPropertyValue('--call-rings').trim() || themeLook.rings),
          };
        }
        drawThemedBackdrop(ctx, w, h, t, themeLook, Math.max(smoothMouth, smoothMic * 0.75), cs);
        raf = requestAnimationFrame(draw);
        return;
      }

      // Clean studio backdrop (adapts to Light / Dark Mode)
      const palette = tm === 'light' ? LIGHT_BG : DARK_BG;
      const [c0, c1] = palette[av.bgStyle] || palette.minimal;
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.36, 8, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
      bg.addColorStop(0, c1);
      bg.addColorStop(1, c0);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * (mini ? 0.52 : 0.47);
      const unit = Math.min(w, h) * (mini ? 0.38 : 0.27);
      const energy = Math.max(smoothMouth, smoothMic * 0.75);

      // Soft ambient studio halo
      const haloR = unit * (1.55 + energy * 0.45);
      const halo = ctx.createRadialGradient(cx, cy, unit * 0.15, cx, cy, haloR);
      halo.addColorStop(0, `${av.primaryColor}${tm === 'light' ? '33' : '44'}`);
      halo.addColorStop(0.6, `${av.secondaryColor}${tm === 'light' ? '14' : '1c'}`);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();

      // Ground shadow for 3D sculptural presence
      if (!mini && av.archetype !== 'minimal_orb' && av.archetype !== 'custom_image') {
        ctx.fillStyle = tm === 'light' ? 'rgba(15, 23, 42, 0.08)' : 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + unit * 1.12, unit * 0.75, unit * 0.14, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle voice rings when active
      if (!mini && (cs === 'speaking' || cs === 'listening' || cs === 'thinking')) {
        const ringColor = cs === 'listening' ? '#22c55e' : cs === 'thinking' ? '#f59e0b' : av.primaryColor;
        for (let i = 0; i < 2; i++) {
          const r = unit * (1.18 + i * 0.24 + energy * (0.22 + i * 0.08));
          ctx.strokeStyle = ringColor;
          ctx.globalAlpha = Math.max(0.08, 0.26 - i * 0.1 + energy * 0.18);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      if (av.archetype === 'minimal_orb') {
        drawMuseOrb(ctx, cx, cy, unit, t, av, smoothMouth, smoothMic, cs);
      } else if (
        av.archetype !== 'custom_image' &&
        av.archetype !== 'custom_video' &&
        av.archetype !== 'custom_svg'
      ) {
        const breath = 1 + Math.sin(t * 2.2) * 0.018 + smoothMouth * 0.025;
        const bob = Math.sin(t * 2.2) * unit * 0.04;
        const tilt =
          (emo === 'curious' ? 0.07 : emo === 'playful' ? -0.05 : 0) * (av.expressionIntensity ?? 1) +
          Math.sin(t * 1.0) * 0.025 +
          (cs === 'listening' ? smoothMic * 0.05 : 0);

        ctx.save();
        ctx.translate(cx, cy + bob);
        ctx.rotate(tilt);
        ctx.scale(breath, 2 - breath);

        if (av.archetype === 'hologram') {
          drawHologram(ctx, unit, t, av, emo, smoothMouth, blinkAmount, cs);
        } else if (av.archetype === 'stylized_persona') {
          drawStylizedPersona(ctx, unit, t, av, emo, smoothMouth, blinkAmount, cs);
        } else if (av.archetype === 'hyena') {
          drawHyena(ctx, unit, t, av, emo, smoothMouth, blinkAmount);
        } else if (av.archetype === 'fox_wolf') {
          drawFoxWolf(ctx, unit, t, av, emo, smoothMouth, blinkAmount);
        } else if (av.archetype === 'dragon') {
          drawDragon(ctx, unit, t, av, emo, smoothMouth, blinkAmount);
        } else {
          drawJollyMascot(ctx, unit, t, av, emo, smoothMouth, blinkAmount, cs);
        }
        ctx.restore();
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [mini]);

  const showThemedCat = Boolean(themedCat) && !mini;
  const showCustomImg = avatar.archetype === 'custom_image' && avatar.customIdleImage;
  const showCustomVid = avatar.archetype === 'custom_video' && avatar.customVideoUrl;
  const showCustomSvg = avatar.archetype === 'custom_svg' && avatar.customSvg;
  const activeCustomSrc =
    mouthLevel > 0.14 && avatar.customTalkImage ? avatar.customTalkImage : avatar.customIdleImage;
  const isFullFit = avatar.mediaFit === 'full';

  const stateLabel =
    callState === 'listening'
      ? 'Listening'
      : callState === 'thinking'
      ? 'Thinking'
      : callState === 'speaking'
      ? 'Speaking'
      : callState === 'interrupted'
      ? 'Listening'
      : inCall
      ? 'Connected'
      : 'Ready';

  return (
    <div className={`avatar-stage ${mini ? 'avatar-stage--mini' : ''}`}>
      <canvas ref={canvasRef} className="avatar-canvas" />

      {showThemedCat && (
        <div
          className="call-cat-wrap"
          style={{ transform: `translate(-50%, -50%) translateY(${Math.round(-mouthLevel * 8)}px) scale(${1 + mouthLevel * 0.05})` }}
        >
          <img src={themedCat} alt={personaName} className="call-cat" draggable={false} />
        </div>
      )}

      {showCustomImg && (
        <div
          className="custom-avatar-wrap"
          style={{
            transform: `translateY(${Math.round(-mouthLevel * (mini ? 2 : 7))}px) scale(${1 + mouthLevel * 0.045})`,
          }}
        >
          <img
            src={activeCustomSrc}
            alt={personaName}
            className={`custom-avatar-img ${isFullFit && !mini ? 'custom-avatar-img--full' : ''}`}
            style={{ borderColor: avatar.primaryColor }}
          />
        </div>
      )}

      {showCustomVid && (
        <div
          className="custom-avatar-wrap"
          style={{
            transform: `scale(${1 + mouthLevel * 0.035})`,
          }}
        >
          <video
            src={avatar.customVideoUrl}
            autoPlay
            loop
            muted
            playsInline
            className={`custom-avatar-img ${isFullFit && !mini ? 'custom-avatar-img--full' : ''}`}
            style={{ borderColor: avatar.primaryColor }}
          />
        </div>
      )}

      {showCustomSvg && (
        <div
          className="custom-avatar-wrap"
          style={{
            transform: `translateY(${Math.round(-mouthLevel * (mini ? 2 : 7))}px) scale(${1 + mouthLevel * 0.045})`,
          }}
        >
          <img
            src={`data:image/svg+xml;utf8,${encodeURIComponent(avatar.customSvg || '')}`}
            alt={personaName}
            className={`custom-avatar-img ${isFullFit && !mini ? 'custom-avatar-img--full' : ''}`}
            style={{ borderColor: avatar.primaryColor }}
          />
        </div>
      )}

      {!mini && (
        <>
          <div className="avatar-hud-top">
            <span className={`state-pill state-pill--${callState}`}>
              <span className="state-dot" />
              {stateLabel}
            </span>
            <span className="emotion-pill">{emotion}</span>
          </div>

          {caption && (
            <div className="avatar-caption">
              <span>{caption}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
};

/** Any CSS colour (color-mix, color(srgb ...)) to [r, g, b, a] via a 1x1 canvas. */
let swatch: CanvasRenderingContext2D | null = null;
function toRgba(color: string): [number, number, number, number] {
  if (!swatch) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    swatch = c.getContext('2d', { willReadFrequently: true });
  }
  if (!swatch) return [224, 122, 74, 1];
  swatch.clearRect(0, 0, 1, 1);
  swatch.fillStyle = '#000';
  swatch.fillStyle = color;
  swatch.fillRect(0, 0, 1, 1);
  const d = swatch.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2], d[3] / 255];
}
const rgba = (c: [number, number, number, number], a = c[3]) => `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})`;

function colorProbe(host: HTMLElement): HTMLSpanElement {
  const parent = host.parentElement || host;
  let el = parent.querySelector<HTMLSpanElement>(':scope > .call-color-probe');
  if (!el) {
    el = document.createElement('span');
    el.className = 'call-color-probe';
    el.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
    parent.appendChild(el);
  }
  return el;
}

/** Glow and rings behind the theme's headphone cat; they swell gently with the voice. */
function drawThemedBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  t: number,
  look: { glow: [number, number, number, number]; ring: [number, number, number, number]; rings: number },
  energy: number,
  cs: CallState
) {
  ctx.clearRect(0, 0, w, h);
  const cx = w * 0.5;
  const cy = h * 0.47;
  const unit = Math.min(w, h * 0.62) * 0.5;
  const active = cs === 'speaking' || cs === 'listening' || cs === 'thinking';
  const glowR = unit * (0.95 + energy * 0.35 + Math.sin(t * 1.6) * 0.02);
  const g = ctx.createRadialGradient(cx, cy, unit * 0.2, cx, cy, glowR);
  g.addColorStop(0, rgba(look.glow));
  g.addColorStop(0.55, rgba(look.glow, look.glow[3] * 0.55));
  g.addColorStop(1, rgba(look.glow, 0));
  ctx.globalAlpha = active ? 0.62 : 0.5;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = rgba(look.ring);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < look.rings; i++) {
    const r = unit * (0.82 + i * 0.13) * (1 + energy * (0.05 + i * 0.03));
    ctx.globalAlpha = Math.max(0.12, 0.5 - i * 0.12) * (active ? 1 : 0.8);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawMuseOrb(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  unit: number,
  t: number,
  av: AvatarConfig,
  mouth: number,
  mic: number,
  cs: CallState
) {
  const energy = Math.max(mouth, mic);
  const r = unit * (0.82 + energy * 0.22 + Math.sin(t * 2.4) * 0.025);
  const g = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.28, r * 0.08, cx, cy, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.32, av.secondaryColor);
  g.addColorStop(0.78, av.primaryColor);
  g.addColorStop(1, '#111827');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Smooth voice-wave bars
  const bars = 28;
  ctx.strokeStyle = cs === 'listening' ? '#22c55e' : av.primaryColor;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < bars; i++) {
    const a = (i / bars) * Math.PI * 2 + t * 0.6;
    const wave = Math.sin(t * 6.5 + i * 0.7) * 0.5 + 0.5;
    const len = unit * (0.05 + energy * 0.26 * wave);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r + 8), cy + Math.sin(a) * (r + 8));
    ctx.lineTo(cx + Math.cos(a) * (r + 8 + len), cy + Math.sin(a) * (r + 8 + len));
    ctx.stroke();
  }
}

function drawEars(ctx: CanvasRenderingContext2D, unit: number, av: AvatarConfig, t: number) {
  const twitch = Math.sin(t * 2.8) * 0.035;
  ctx.fillStyle = av.primaryColor;
  if (av.earStyle === 'fluffy') {
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * unit * 0.58, -unit * 0.62);
      ctx.rotate(dir * (0.38 + twitch));
      ctx.beginPath();
      ctx.ellipse(0, 0, unit * 0.27, unit * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = av.accentColor;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.ellipse(0, unit * 0.04, unit * 0.13, unit * 0.21, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = av.primaryColor;
      ctx.restore();
    }
  } else if (av.earStyle === 'cat') {
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * unit * 0.52, -unit * 0.64);
      ctx.rotate(dir * (0.18 + twitch));
      ctx.beginPath();
      ctx.moveTo(-unit * 0.24, unit * 0.22);
      ctx.lineTo(0, -unit * 0.42);
      ctx.lineTo(unit * 0.24, unit * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = av.accentColor;
      ctx.beginPath();
      ctx.moveTo(-unit * 0.11, unit * 0.15);
      ctx.lineTo(0, -unit * 0.2);
      ctx.lineTo(unit * 0.11, unit * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = av.primaryColor;
      ctx.restore();
    }
  } else if (av.earStyle === 'bunny') {
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(dir * unit * 0.34, -unit * 0.88);
      ctx.rotate(dir * (0.14 + twitch));
      ctx.beginPath();
      ctx.ellipse(0, 0, unit * 0.17, unit * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = av.accentColor;
      ctx.beginPath();
      ctx.ellipse(0, unit * 0.04, unit * 0.08, unit * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = av.primaryColor;
      ctx.restore();
    }
  } else if (av.earStyle === 'antenna') {
    ctx.strokeStyle = av.secondaryColor;
    ctx.lineWidth = Math.max(2, unit * 0.05);
    ctx.beginPath();
    ctx.moveTo(0, -unit * 0.78);
    ctx.quadraticCurveTo(unit * 0.1, -unit * 1.08, Math.sin(t * 2.8) * unit * 0.1, -unit * 1.24);
    ctx.stroke();
    ctx.fillStyle = av.accentColor;
    ctx.beginPath();
    ctx.arc(Math.sin(t * 2.8) * unit * 0.1, -unit * 1.24, unit * 0.11, 0, Math.PI * 2);
    ctx.fill();
  } else if (av.earStyle === 'horns') {
    ctx.fillStyle = av.secondaryColor;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * unit * 0.42, -unit * 0.62);
      ctx.quadraticCurveTo(dir * unit * 0.8, -unit * 1.0, dir * unit * 0.48, -unit * 1.18);
      ctx.quadraticCurveTo(dir * unit * 0.54, -unit * 0.84, dir * unit * 0.24, -unit * 0.68);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawAccessory(ctx: CanvasRenderingContext2D, unit: number, av: AvatarConfig, t: number) {
  if (av.accessory === 'headphones') {
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = unit * 0.1;
    ctx.beginPath();
    ctx.arc(0, -unit * 0.04, unit * 0.94, Math.PI * 1.06, Math.PI * 1.94);
    ctx.stroke();
    ctx.fillStyle = av.secondaryColor;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.roundRect(dir * unit * 0.82 - unit * 0.12, -unit * 0.24, unit * 0.24, unit * 0.48, unit * 0.1);
      ctx.fill();
    }
  } else if (av.accessory === 'glasses') {
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(2, unit * 0.045);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(dir * unit * 0.32, -unit * 0.08, unit * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-unit * 0.08, -unit * 0.08);
    ctx.lineTo(unit * 0.08, -unit * 0.08);
    ctx.stroke();
  } else if (av.accessory === 'halo') {
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = Math.max(2.5, unit * 0.06);
    ctx.beginPath();
    ctx.ellipse(0, -unit * 1.08 + Math.sin(t * 2.5) * 3, unit * 0.48, unit * 0.12, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (av.accessory === 'crown') {
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(-unit * 0.34, -unit * 0.78);
    ctx.lineTo(-unit * 0.4, -unit * 1.12);
    ctx.lineTo(-unit * 0.14, -unit * 0.94);
    ctx.lineTo(0, -unit * 1.2);
    ctx.lineTo(unit * 0.14, -unit * 0.94);
    ctx.lineTo(unit * 0.4, -unit * 1.12);
    ctx.lineTo(unit * 0.34, -unit * 0.78);
    ctx.closePath();
    ctx.fill();
  }
}

function drawFace(
  ctx: CanvasRenderingContext2D,
  unit: number,
  t: number,
  av: AvatarConfig,
  emo: EmotionState,
  mouth: number,
  blink: number,
  cs: CallState
) {
  const glanceX = Math.sin(t * 0.8) * unit * 0.038;
  const glanceY = cs === 'thinking' ? -unit * 0.045 : Math.cos(t * 0.55) * unit * 0.02;

  // Soft cheeks
  ctx.fillStyle = `${av.accentColor}45`;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(dir * unit * 0.44, unit * 0.13, unit * 0.14, unit * 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glossy sculpted eyes
  const eyeScaleY = Math.max(0.08, 1 - blink * 0.92);
  for (const dir of [-1, 1]) {
    const ex = dir * unit * 0.31;
    const ey = -unit * 0.08;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.scale(1, eyeScaleY);

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(0, 0, unit * 0.16, unit * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = av.eyeColor;
    ctx.beginPath();
    ctx.arc(glanceX, glanceY, unit * 0.105, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.arc(glanceX, glanceY, unit * 0.055, 0, Math.PI * 2);
    ctx.fill();

    // Dual studio catchlights
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(glanceX - unit * 0.045, glanceY - unit * 0.055, unit * 0.042, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(glanceX + unit * 0.04, glanceY + unit * 0.045, unit * 0.018, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Brows
    ctx.strokeStyle = 'rgba(15,23,42,0.72)';
    ctx.lineWidth = Math.max(2, unit * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    const browY = ey - unit * 0.28;
    const off = emo === 'curious' && dir === 1 ? -unit * 0.07 : emo === 'empathetic' ? dir * unit * 0.05 : 0;
    ctx.moveTo(ex - unit * 0.14, browY + off);
    ctx.quadraticCurveTo(ex, browY - unit * 0.07 + off, ex + unit * 0.14, browY - off * 0.4);
    ctx.stroke();
  }

  // Real-time lip-sync mouth
  const open = Math.min(1, mouth * 1.45);
  const my = unit * 0.26;
  ctx.fillStyle = '#1e1b4b';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = Math.max(2, unit * 0.048);

  if (open > 0.08) {
    const mw = unit * (0.2 + open * 0.14);
    const mh = unit * (0.07 + open * 0.22);
    ctx.beginPath();
    ctx.ellipse(0, my, mw, mh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = av.accentColor;
    ctx.beginPath();
    ctx.ellipse(0, my + mh * 0.4, mw * 0.55, mh * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    if (emo === 'happy' || emo === 'playful') {
      ctx.arc(0, my - unit * 0.04, unit * 0.18, 0.14 * Math.PI, 0.86 * Math.PI);
    } else if (emo === 'surprised') {
      ctx.arc(0, my, unit * 0.08, 0, Math.PI * 2);
    } else if (emo === 'thinking') {
      ctx.moveTo(-unit * 0.11, my + 2);
      ctx.lineTo(unit * 0.12, my - 2);
    } else {
      ctx.moveTo(-unit * 0.15, my);
      ctx.quadraticCurveTo(0, my + unit * 0.1, unit * 0.15, my);
    }
    ctx.stroke();
  }
}

function drawJollyMascot(
  ctx: CanvasRenderingContext2D,
  unit: number,
  t: number,
  av: AvatarConfig,
  emo: EmotionState,
  mouth: number,
  blink: number,
  cs: CallState
) {
  drawEars(ctx, unit, av, t);

  // Full-body cream plushie silhouette
  const bodyGrad = ctx.createRadialGradient(-unit * 0.25, -unit * 0.45, unit * 0.15, 0, unit * 0.2, unit * 1.65);
  bodyGrad.addColorStop(0, av.secondaryColor || '#f7f1e6');
  bodyGrad.addColorStop(0.65, av.primaryColor || '#e7dcc8');
  bodyGrad.addColorStop(1, '#b8a890');

  const armSwing = Math.sin(t * 2.2) * 0.05 + mouth * 0.08;

  // Stubby legs
  ctx.fillStyle = bodyGrad;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.roundRect(dir * unit * 0.34 - unit * 0.22, unit * 0.86, unit * 0.44, unit * 0.52, unit * 0.2);
    ctx.fill();
  }

  // Stubby arms
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * unit * 0.68, unit * 0.16);
    ctx.rotate(dir * (0.28 + armSwing));
    ctx.beginPath();
    ctx.ellipse(dir * unit * 0.12, unit * 0.36, unit * 0.22, unit * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Hooded plush torso + head dome (pear/onesie silhouette)
  ctx.beginPath();
  ctx.moveTo(-unit * 0.68, -unit * 0.42);
  ctx.bezierCurveTo(-unit * 0.66, -unit * 1.12, unit * 0.66, -unit * 1.12, unit * 0.68, -unit * 0.42);
  ctx.bezierCurveTo(unit * 0.92, unit * 0.32, unit * 0.95, unit * 1.05, unit * 0.58, unit * 1.12);
  ctx.lineTo(-unit * 0.58, unit * 1.12);
  ctx.bezierCurveTo(-unit * 0.95, unit * 1.05, -unit * 0.92, unit * 0.32, -unit * 0.68, -unit * 0.42);
  ctx.closePath();
  ctx.fill();

  // Hood rim shadow around face opening
  ctx.fillStyle = 'rgba(120, 96, 72, 0.2)';
  ctx.beginPath();
  ctx.roundRect(-unit * 0.5, -unit * 0.72, unit * 1.0, unit * 0.68, unit * 0.32);
  ctx.fill();

  // Smooth warm face inset
  const faceGrad = ctx.createRadialGradient(-unit * 0.12, -unit * 0.48, unit * 0.05, 0, -unit * 0.38, unit * 0.62);
  faceGrad.addColorStop(0, '#fff7ec');
  faceGrad.addColorStop(0.75, '#f6e3cc');
  faceGrad.addColorStop(1, '#e5cab0');
  ctx.fillStyle = faceGrad;
  ctx.beginPath();
  ctx.roundRect(-unit * 0.45, -unit * 0.68, unit * 0.9, unit * 0.6, unit * 0.28);
  ctx.fill();

  // Soft rosy blush cheeks
  ctx.fillStyle = 'rgba(235, 138, 126, 0.36)';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(dir * unit * 0.26, -unit * 0.28, unit * 0.11, unit * 0.065, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glossy black button eyes with crisp catchlight
  const eyeScaleY = Math.max(0.1, 1 - blink * 0.9);
  const glanceX = Math.sin(t * 0.8) * unit * 0.015;
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * unit * 0.22 + glanceX, -unit * 0.38);
    ctx.scale(1, eyeScaleY);
    ctx.fillStyle = '#141212';
    ctx.beginPath();
    ctx.arc(0, 0, unit * 0.065, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-unit * 0.022, -unit * 0.024, unit * 0.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Cute smile / audio-synced speaking mouth
  const open = Math.min(1, mouth * 1.45);
  const my = -unit * 0.28;
  ctx.strokeStyle = '#221c1a';
  ctx.fillStyle = '#3a2224';
  ctx.lineWidth = Math.max(1.8, unit * 0.032);
  ctx.lineCap = 'round';
  if (open > 0.08) {
    ctx.beginPath();
    ctx.ellipse(0, my + unit * 0.02, unit * (0.07 + open * 0.06), unit * (0.03 + open * 0.08), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    if (emo === 'surprised') {
      ctx.arc(0, my + unit * 0.02, unit * 0.04, 0, Math.PI * 2);
    } else {
      ctx.arc(0, my - unit * 0.02, unit * 0.08, 0.18 * Math.PI, 0.82 * Math.PI);
    }
    ctx.stroke();
  }

  drawAccessory(ctx, unit * 0.85, av, t);
}

function drawStylizedPersona(
  ctx: CanvasRenderingContext2D,
  unit: number,
  t: number,
  av: AvatarConfig,
  emo: EmotionState,
  mouth: number,
  blink: number,
  cs: CallState
) {
  drawEars(ctx, unit, av, t);

  ctx.fillStyle = av.primaryColor;
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.08, unit * 0.9, unit * 0.98, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = av.secondaryColor;
  ctx.beginPath();
  ctx.ellipse(0, unit * 1.0, unit * 0.74, unit * 0.34, 0, Math.PI, Math.PI * 2);
  ctx.fill();

  const skin = ctx.createRadialGradient(-unit * 0.18, -unit * 0.2, unit * 0.1, 0, 0, unit * 0.85);
  skin.addColorStop(0, '#fff1e6');
  skin.addColorStop(1, '#f3cdb4');
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.02, unit * 0.7, unit * 0.76, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = av.primaryColor;
  ctx.beginPath();
  ctx.arc(0, -unit * 0.18, unit * 0.74, Math.PI * 1.08, Math.PI * 1.92);
  ctx.lineTo(unit * 0.36, -unit * 0.22);
  ctx.lineTo(unit * 0.12, -unit * 0.45);
  ctx.lineTo(-unit * 0.12, -unit * 0.2);
  ctx.lineTo(-unit * 0.4, -unit * 0.42);
  ctx.closePath();
  ctx.fill();

  drawFace(ctx, unit * 0.9, t, av, emo, mouth, blink, cs);
  drawAccessory(ctx, unit, av, t);
}

function drawHologram(
  ctx: CanvasRenderingContext2D,
  unit: number,
  t: number,
  av: AvatarConfig,
  emo: EmotionState,
  mouth: number,
  blink: number,
  cs: CallState
) {
  ctx.save();
  ctx.strokeStyle = `${av.secondaryColor}88`;
  ctx.lineWidth = 2;
  ctx.rotate(t * 0.4);
  ctx.beginPath();
  ctx.ellipse(0, 0, unit * 1.12, unit * 0.38, 0.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const g = ctx.createLinearGradient(0, -unit, 0, unit);
  g.addColorStop(0, `${av.primaryColor}dd`);
  g.addColorStop(1, `${av.secondaryColor}77`);
  ctx.fillStyle = g;
  ctx.strokeStyle = av.accentColor;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(-unit * 0.75, -unit * 0.74, unit * 1.5, unit * 1.46, unit * 0.44);
  ctx.fill();
  ctx.stroke();

  drawFace(ctx, unit * 0.88, t, av, emo, mouth, blink, cs);
  drawAccessory(ctx, unit, av, t);
}


function drawHyena(
  ctx: CanvasRenderingContext2D,
  unit: number,
  t: number,
  av: AvatarConfig,
  emo: EmotionState,
  mouth: number,
  blink: number
) {
  const fur = av.primaryColor || '#c89f6d';
  const light = av.secondaryColor || '#e3c598';
  const spots = av.accentColor || '#4a3728';

  // Characteristic dorsal mane crest
  ctx.fillStyle = spots;
  ctx.beginPath();
  ctx.moveTo(-unit * 0.28, -unit * 0.72);
  ctx.lineTo(-unit * 0.14, -unit * 1.15);
  ctx.lineTo(0, -unit * 0.92);
  ctx.lineTo(unit * 0.12, -unit * 1.18);
  ctx.lineTo(unit * 0.28, -unit * 0.72);
  ctx.closePath();
  ctx.fill();

  // Iconic large rounded spotted-hyena ears
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * unit * 0.58, -unit * 0.62);
    ctx.rotate(dir * (0.22 + Math.sin(t * 2.5) * 0.04));
    ctx.fillStyle = fur;
    ctx.beginPath();
    ctx.ellipse(0, 0, unit * 0.3, unit * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = spots;
    ctx.beginPath();
    ctx.ellipse(0, unit * 0.03, unit * 0.17, unit * 0.21, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Head & neck
  const g = ctx.createRadialGradient(-unit * 0.2, -unit * 0.25, unit * 0.1, 0, 0, unit * 0.95);
  g.addColorStop(0, light);
  g.addColorStop(0.75, fur);
  g.addColorStop(1, spots);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, unit * 0.82, unit * 0.76, 0, 0, Math.PI * 2);
  ctx.fill();

  // Spotted markings on forehead & cheeks
  ctx.fillStyle = spots;
  ctx.globalAlpha = 0.65;
  const spotCoords = [
    [-0.48, -0.25, 0.07], [0.46, -0.28, 0.08], [-0.55, 0.06, 0.06],
    [0.54, 0.04, 0.07], [-0.22, -0.52, 0.06], [0.24, -0.5, 0.055],
  ];
  for (const [sx, sy, sr] of spotCoords) {
    ctx.beginPath();
    ctx.arc(sx * unit, sy * unit, sr * unit, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Dark muzzle & nose
  ctx.fillStyle = '#3b2b20';
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.26, unit * 0.36, unit * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Eyes
  const eyeScaleY = Math.max(0.1, 1 - blink * 0.9);
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * unit * 0.3, -unit * 0.1);
    ctx.scale(1, eyeScaleY);
    ctx.fillStyle = av.eyeColor || '#f59e0b';
    ctx.beginPath();
    ctx.ellipse(0, 0, unit * 0.14, unit * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(0, 0, unit * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-unit * 0.035, -unit * 0.04, unit * 0.032, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Nose
  ctx.fillStyle = '#181412';
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.16, unit * 0.14, unit * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  // Audio lip-sync jaw
  const open = Math.min(1, mouth * 1.5);
  ctx.strokeStyle = '#181412';
  ctx.lineWidth = Math.max(2, unit * 0.04);
  if (open > 0.08) {
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.ellipse(0, unit * 0.38, unit * (0.14 + open * 0.1), unit * (0.06 + open * 0.14), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, unit * 0.3, unit * 0.14, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  drawAccessory(ctx, unit * 0.92, av, t);
}

function drawFoxWolf(
  ctx: CanvasRenderingContext2D,
  unit: number,
  t: number,
  av: AvatarConfig,
  emo: EmotionState,
  mouth: number,
  blink: number
) {
  const fur = av.primaryColor || '#ea580c';
  const cream = av.secondaryColor || '#fff7ed';
  const dark = av.accentColor || '#1e293b';

  // Pointed fox/wolf ears
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * unit * 0.5, -unit * 0.6);
    ctx.rotate(dir * (0.18 + Math.sin(t * 2.4) * 0.04));
    ctx.fillStyle = fur;
    ctx.beginPath();
    ctx.moveTo(-unit * 0.26, unit * 0.28);
    ctx.lineTo(0, -unit * 0.52);
    ctx.lineTo(unit * 0.26, unit * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = cream;
    ctx.beginPath();
    ctx.moveTo(-unit * 0.12, unit * 0.2);
    ctx.lineTo(0, -unit * 0.26);
    ctx.lineTo(unit * 0.12, unit * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Head
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.ellipse(0, 0, unit * 0.84, unit * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cream cheek tufts
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.24, unit * 0.72, unit * 0.44, 0, 0, Math.PI);
  ctx.fill();

  // Eyes + snout
  const eyeScaleY = Math.max(0.1, 1 - blink * 0.9);
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * unit * 0.3, -unit * 0.08);
    ctx.scale(1, eyeScaleY);
    ctx.fillStyle = av.eyeColor || '#facc15';
    ctx.beginPath();
    ctx.ellipse(0, 0, unit * 0.14, unit * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(0, 0, unit * 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-unit * 0.03, -unit * 0.04, unit * 0.03, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.ellipse(0, unit * 0.18, unit * 0.11, unit * 0.08, 0, 0, Math.PI * 2);
  ctx.fill();

  const open = Math.min(1, mouth * 1.45);
  ctx.strokeStyle = dark;
  ctx.lineWidth = Math.max(2, unit * 0.038);
  if (open > 0.08) {
    ctx.fillStyle = '#7f1d1d';
    ctx.beginPath();
    ctx.ellipse(0, unit * 0.36, unit * (0.12 + open * 0.1), unit * (0.05 + open * 0.13), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, unit * 0.28, unit * 0.13, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  drawAccessory(ctx, unit * 0.9, av, t);
}

function drawDragon(
  ctx: CanvasRenderingContext2D,
  unit: number,
  t: number,
  av: AvatarConfig,
  emo: EmotionState,
  mouth: number,
  blink: number
) {
  const scale = av.primaryColor || '#0f766e';
  const belly = av.secondaryColor || '#2dd4bf';
  const horn = av.accentColor || '#fbbf24';

  // Swept dragon horns
  ctx.fillStyle = horn;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * unit * 0.34, -unit * 0.62);
    ctx.quadraticCurveTo(dir * unit * 0.82, -unit * 1.08, dir * unit * 0.62, -unit * 1.32);
    ctx.quadraticCurveTo(dir * unit * 0.56, -unit * 0.9, dir * unit * 0.16, -unit * 0.68);
    ctx.closePath();
    ctx.fill();
  }

  // Sculpted dragon head
  const g = ctx.createRadialGradient(-unit * 0.2, -unit * 0.2, unit * 0.1, 0, 0, unit * 0.95);
  g.addColorStop(0, belly);
  g.addColorStop(0.75, scale);
  g.addColorStop(1, '#042f2e');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(-unit * 0.72, -unit * 0.72, unit * 1.44, unit * 1.38, unit * 0.52);
  ctx.fill();

  // Slit dragon eyes
  const eyeScaleY = Math.max(0.1, 1 - blink * 0.9);
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(dir * unit * 0.3, -unit * 0.1);
    ctx.scale(1, eyeScaleY);
    ctx.fillStyle = av.eyeColor || '#fde047';
    ctx.beginPath();
    ctx.ellipse(0, 0, unit * 0.15, unit * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.ellipse(0, 0, unit * 0.04, unit * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Nostrils + lip-sync jaw
  ctx.fillStyle = '#042f2e';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(dir * unit * 0.12, unit * 0.16, unit * 0.04, 0, Math.PI * 2);
    ctx.fill();
  }

  const open = Math.min(1, mouth * 1.5);
  ctx.strokeStyle = '#042f2e';
  ctx.lineWidth = Math.max(2, unit * 0.04);
  if (open > 0.08) {
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.ellipse(0, unit * 0.38, unit * (0.18 + open * 0.1), unit * (0.06 + open * 0.15), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-unit * 0.22, unit * 0.34);
    ctx.quadraticCurveTo(0, unit * 0.44, unit * 0.22, unit * 0.34);
    ctx.stroke();
  }

  drawAccessory(ctx, unit * 0.9, av, t);
}
