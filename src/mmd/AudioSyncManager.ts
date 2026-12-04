import { ImportedAudioTrack } from '../types';

class AudioSyncManager {
  private audioEl: HTMLAudioElement | null = null;
  private ctx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;

  private activeTrack: ImportedAudioTrack | null = null;
  private volume = 0.85;
  private muted = false;

  // Procedural offline groove timer for built-in demo dances
  private grooveTimer: number | null = null;
  private grooveStep = 0;

  private ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.gainNode.connect(this.ctx.destination);
      if (this.recordDest) {
        this.gainNode.connect(this.recordDest);
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  unlock(isPlaying = false) {
    this.ensureContext();
    if (isPlaying && this.audioEl && this.activeTrack && !this.activeTrack.isProcedural && this.audioEl.paused) {
      this.audioEl.play().catch(() => {});
    }
  }

  async loadAudioFile(buffer: ArrayBuffer, name: string, mimeType = 'audio/mpeg'): Promise<ImportedAudioTrack> {
    this.stopProceduralGroove();
    this.lastAppliedRate = -1;
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSource = null;
    }
    if (this.audioEl) {
      this.audioEl.pause();
      URL.revokeObjectURL(this.audioEl.src);
    }

    const blob = new Blob([buffer], { type: mimeType || 'audio/mpeg' });
    const url = URL.createObjectURL(blob);

    const el = new Audio();
    el.src = url;
    el.loop = true;
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';

    let failed = false;
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      el.addEventListener('loadedmetadata', done, { once: true });
      el.addEventListener('canplay', done, { once: true });
      el.addEventListener('error', () => {
        failed = true;
        resolve();
      }, { once: true });
      setTimeout(done, 1500);
    });

    if (failed && (!Number.isFinite(el.duration) || el.duration <= 0)) {
      URL.revokeObjectURL(url);
      throw new Error(`Could not decode audio track "${name}".`);
    }

    this.ensureContext();
    if (this.ctx && this.gainNode) {
      try {
        this.mediaSource = this.ctx.createMediaElementSource(el);
        this.mediaSource.connect(this.gainNode);
      } catch {
        // Fallback if element source already attached
      }
    }

    this.audioEl = el;
    const track: ImportedAudioTrack = {
      id: `audio_${Date.now()}`,
      name,
      url,
      duration: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0,
      isProcedural: false,
    };
    this.activeTrack = track;
    return track;
  }

  getActiveTrack(): ImportedAudioTrack | null {
    return this.activeTrack;
  }

  clearExternalTrack() {
    if (this.mediaSource) {
      try {
        this.mediaSource.disconnect();
      } catch {
        // Ignore
      }
      this.mediaSource = null;
    }
    if (this.audioEl) {
      this.audioEl.pause();
      URL.revokeObjectURL(this.audioEl.src);
      this.audioEl = null;
    }
    this.activeTrack = null;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  private lastAppliedRate = -1;
  private syncFrameCounter = 0;

  syncPlayback(isPlaying: boolean, timelineSeconds: number, speed: number) {
    if (this.audioEl && this.activeTrack && !this.activeTrack.isProcedural) {
      const targetRate = Math.max(0.25, Math.min(2.0, speed));
      if (Math.abs(this.lastAppliedRate - targetRate) > 0.001) {
        this.audioEl.playbackRate = targetRate;
        this.lastAppliedRate = targetRate;
      }

      if ((this.syncFrameCounter++ & 7) === 0) {
        const targetTime = this.audioEl.duration > 0 ? timelineSeconds % this.audioEl.duration : timelineSeconds;
        if (Math.abs(this.audioEl.currentTime - targetTime) > 0.25) {
          this.audioEl.currentTime = targetTime;
        }
      }

      if (isPlaying && this.audioEl.paused) {
        this.ensureContext();
        this.audioEl.play().catch(() => {});
      } else if (!isPlaying && !this.audioEl.paused) {
        this.audioEl.pause();
      }
      this.stopProceduralGroove();
      return;
    }

    if (isPlaying && !this.muted && this.volume > 0.02) {
      if (this.grooveTimer === null) {
        this.startProceduralGroove(speed);
      }
    } else if (this.grooveTimer !== null) {
      this.stopProceduralGroove();
    }
  }

  private startProceduralGroove(speed: number) {
    if (this.grooveTimer !== null) return;
    this.ensureContext();
    const stepMs = Math.max(120, Math.round(250 / Math.max(0.5, speed)));
    const bassNotes = [65.41, 65.41, 77.78, 87.31, 65.41, 98.0, 87.31, 77.78];

    const tick = () => {
      if (!this.ctx || !this.gainNode || this.muted) return;
      const t = this.ctx.currentTime;
      const idx = this.grooveStep % bassNotes.length;

      // Soft warm synth bass + gentle hi-hat pulse
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bassNotes[idx], t);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(this.gainNode);
      osc.start(t);
      osc.stop(t + 0.19);

      if (this.grooveStep % 2 === 0) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(115, t);
        kick.frequency.exponentialRampToValueAtTime(36, t + 0.11);
        kg.gain.setValueAtTime(0.18, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        kick.connect(kg);
        kg.connect(this.gainNode);
        kick.start(t);
        kick.stop(t + 0.13);
      }

      this.grooveStep++;
    };

    tick();
    this.grooveTimer = window.setInterval(tick, stepMs);
  }

  stopProceduralGroove() {
    if (this.grooveTimer !== null) {
      clearInterval(this.grooveTimer);
      this.grooveTimer = null;
    }
  }

  getRecordingAudioTracks(): MediaStreamTrack[] {
    this.ensureContext();
    return this.recordDest ? this.recordDest.stream.getAudioTracks() : [];
  }
}

export const audioSyncManager = new AudioSyncManager();
