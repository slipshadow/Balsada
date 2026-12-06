import { api } from './api';

export interface VoiceAudioCallbacks {
  onMicLevel: (level: number) => void;
  onMouthLevel: (level: number) => void;
  onSpeechStart: () => void;
  onSpeechEnd: (audioBlob: Blob) => void;
  onSpeakingChange: (speaking: boolean) => void;
  onBargeIn: () => void;
}

/**
 * 100% Local Zero-API Full-Duplex Voice Engine:
 * - Web Audio API microphone VAD + automatic speech segmentation
 * - Instant barge-in interruption when the user speaks over the companion
 * - Local WAV playback through AnalyserNode for real-time lip-sync mouth levels
 */
export class LocalVoiceEngine {
  private audioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private outAnalyser: AnalyserNode | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];

  private rafId: number | null = null;
  private active = false;
  private muted = false;
  private isUserSpeaking = false;
  private isAssistantSpeaking = false;
  private silenceStart = 0;
  private speechStart = 0;

  private vadThreshold = 0.022;
  private noiseFloor = 0.008;
  private bargeInEnabled = true;

  private ttsQueue: Array<{ text: string; voiceName: string; rate: number; pitch: number }> = [];
  private playingQueue = false;
  private currentSource: AudioBufferSourceNode | null = null;
  private callbacks: VoiceAudioCallbacks;

  constructor(callbacks: VoiceAudioCallbacks) {
    this.callbacks = callbacks;
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && this.isUserSpeaking) {
      this.stopRecording(false);
    }
  }

  public setVadThreshold(val: number) {
    this.vadThreshold = Math.max(0.008, Math.min(0.15, val));
  }

  public setBargeIn(enabled: boolean) {
    this.bargeInEnabled = enabled;
  }

  private ensureAudioContext(): AudioContext {
    if (!this.audioCtx) {
      this.audioCtx = new AudioContext();
      this.outAnalyser = this.audioCtx.createAnalyser();
      this.outAnalyser.fftSize = 256;
      this.outAnalyser.connect(this.audioCtx.destination);
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  public async startCall(): Promise<void> {
    const ctx = this.ensureAudioContext();
    // Microphone picked in Settings > Devices (falls back to the system default if it was unplugged).
    const micId = localStorage.getItem('balsada_mic') || '';
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(micId ? { deviceId: { ideal: micId } } : {}),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const src = ctx.createMediaStreamSource(this.micStream);
    this.micAnalyser = ctx.createAnalyser();
    this.micAnalyser.fftSize = 512;
    src.connect(this.micAnalyser);

    this.active = true;
    this.loop();
  }

  public stopCall(): void {
    this.active = false;
    this.interruptPlayback();
    this.stopRecording(false);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.micAnalyser = null;
    this.callbacks.onMicLevel(0);
    this.callbacks.onMouthLevel(0);
  }

  public interruptPlayback(): void {
    this.ttsQueue = [];
    this.playingQueue = false;
    if (this.currentSource) {
      try {
        this.currentSource.stop();
      } catch {
        // ignore
      }
      this.currentSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.isAssistantSpeaking) {
      this.isAssistantSpeaking = false;
      this.callbacks.onSpeakingChange(false);
    }
    this.callbacks.onMouthLevel(0);
  }

  public enqueueSpeech(text: string, voiceName: string, rate: number, pitch: number): void {
    const clean = text.replace(/[*_`#>-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    this.ttsQueue.push({ text: clean, voiceName, rate, pitch });
    if (!this.playingQueue) {
      this.drainQueue();
    }
  }

  private async drainQueue(): Promise<void> {
    this.playingQueue = true;
    this.isAssistantSpeaking = true;
    this.callbacks.onSpeakingChange(true);

    while (this.ttsQueue.length > 0 && this.playingQueue) {
      const item = this.ttsQueue.shift()!;
      try {
        const wavBuf = await api.synthesizeTTS(item.text, item.voiceName, item.rate, item.pitch);
        if (!this.playingQueue) break;

        if (wavBuf && wavBuf.byteLength > 44) {
          const ctx = this.ensureAudioContext();
          const decoded = await ctx.decodeAudioData(wavBuf.slice(0));
          if (!this.playingQueue) break;

          await new Promise<void>((resolve) => {
            const src = ctx.createBufferSource();
            src.buffer = decoded;
            src.connect(this.outAnalyser!);
            this.currentSource = src;
            src.onended = () => {
              if (this.currentSource === src) this.currentSource = null;
              resolve();
            };
            src.start(0);
          });
        } else {
          // Zero-API browser speechSynthesis fallback
          await this.speakFallback(item.text, item.rate, item.pitch);
        }
      } catch {
        // ignore individual chunk failure
      }
    }

    this.playingQueue = false;
    this.isAssistantSpeaking = false;
    this.callbacks.onSpeakingChange(false);
    this.callbacks.onMouthLevel(0);
  }

  private speakFallback(text: string, rate: number, pitch: number): Promise<void> {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        resolve();
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.rate = rate;
      u.pitch = pitch;
      const pulse = window.setInterval(() => {
        if (!this.playingQueue) {
          clearInterval(pulse);
          return;
        }
        this.callbacks.onMouthLevel(0.35 + Math.random() * 0.45);
      }, 90);
      u.onend = () => {
        clearInterval(pulse);
        this.callbacks.onMouthLevel(0);
        resolve();
      };
      u.onerror = () => {
        clearInterval(pulse);
        resolve();
      };
      window.speechSynthesis.speak(u);
    });
  }

  private startRecording(): void {
    if (!this.micStream || this.mediaRecorder) return;
    this.recordedChunks = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';
    const rec = new MediaRecorder(this.micStream, { mimeType });
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.recordedChunks.push(ev.data);
    };
    rec.start(120);
    this.mediaRecorder = rec;
    this.isUserSpeaking = true;
    this.speechStart = performance.now();
    this.silenceStart = 0;
    this.callbacks.onSpeechStart();
  }

  private stopRecording(emitBlob: boolean): void {
    const rec = this.mediaRecorder;
    this.mediaRecorder = null;
    this.isUserSpeaking = false;
    this.silenceStart = 0;
    if (!rec) return;

    const chunks = this.recordedChunks;
    this.recordedChunks = [];
    rec.onstop = () => {
      if (emitBlob && chunks.length > 0) {
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        if (blob.size > 1500) {
          this.callbacks.onSpeechEnd(blob);
        }
      }
    };
    if (rec.state !== 'inactive') {
      rec.stop();
    }
  }

  private loop = () => {
    if (!this.active) return;

    // 1. Measure assistant output audio for real-time lip-sync
    if (this.outAnalyser && this.currentSource) {
      const outData = new Uint8Array(this.outAnalyser.frequencyBinCount);
      this.outAnalyser.getByteFrequencyData(outData);
      let sum = 0;
      const voiceBins = Math.min(40, outData.length);
      for (let i = 2; i < voiceBins; i++) sum += outData[i];
      const level = Math.min(1, (sum / (voiceBins * 145)));
      this.callbacks.onMouthLevel(level);
    }

    // 2. Measure mic RMS for VAD + Barge-In
    if (this.micAnalyser && !this.muted) {
      const buf = new Float32Array(this.micAnalyser.fftSize);
      this.micAnalyser.getFloatTimeDomainData(buf);
      let sq = 0;
      for (let i = 0; i < buf.length; i++) sq += buf[i] * buf[i];
      const rms = Math.sqrt(sq / buf.length);
      this.callbacks.onMicLevel(Math.min(1, rms * 10));

      const now = performance.now();
      // Adaptively track room noise floor when not speaking so fans/AC never jam VAD open
      if (!this.isUserSpeaking && !this.isAssistantSpeaking) {
        this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04;
      }
      const baseThresh = Math.max(this.vadThreshold, this.noiseFloor * 2.4);
      const effectiveThresh = this.isAssistantSpeaking ? baseThresh * 2.1 : baseThresh;

      if (rms > effectiveThresh) {
        this.silenceStart = 0;
        if (this.isAssistantSpeaking && this.bargeInEnabled) {
          this.interruptPlayback();
          this.callbacks.onBargeIn();
        }
        if (!this.isUserSpeaking) {
          this.startRecording();
        } else if (now - this.speechStart > 12000) {
          // Cap max single utterance at 12s so it always flushes and replies
          this.stopRecording(true);
        }
      } else if (this.isUserSpeaking) {
        if (!this.silenceStart) {
          this.silenceStart = now;
        } else if (now - this.silenceStart > 800 && now - this.speechStart > 350) {
          this.stopRecording(true);
        }
      }
    } else {
      this.callbacks.onMicLevel(0);
    }

    this.rafId = requestAnimationFrame(this.loop);
  };
}
