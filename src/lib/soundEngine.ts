'use client';

export type SoundScene = 'lobby' | 'ferry' | 'phone' | 'bus' | 'borrow' | 'overtime' | 'off';

const STORAGE_KEY = 'sway_sound_enabled';

interface AmbientNodes {
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
}

class SwaySoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private currentScene: SoundScene = 'off';
  private activeAmbient: AmbientNodes | null = null;
  private enabled = true;
  private unlocked = false;
  private lastClickAt = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored === '0') this.enabled = false;
      } catch {
        // Ignore storage errors in private browsing.
      }
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 1 : 0;
      this.masterGain.connect(this.ctx.destination);
      this.buildNoiseBuffers();
    }
    return this.ctx;
  }

  private buildNoiseBuffers() {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;

    const white = this.ctx.createBuffer(1, length, sampleRate);
    const whiteData = white.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      whiteData[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = white;

    const brown = this.ctx.createBuffer(1, length, sampleRate);
    const brownData = brown.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i += 1) {
      const v = Math.random() * 2 - 1;
      brownData[i] = (lastOut + 0.02 * v) / 1.02;
      lastOut = brownData[i];
      brownData[i] *= 2.8;
    }
    this.brownNoiseBuffer = brown;
  }

  unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      this.applyAmbient(this.currentScene);
    }
  }

  setEnabled(next: boolean, playChime = true): boolean {
    this.enabled = next;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors.
      }
    }

    const ctx = this.ensureContext();
    if (ctx && this.masterGain) {
      if (ctx.state === 'suspended' && next) {
        void ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      const now = ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(next ? 1 : 0, now, 0.08);
      if (next) {
        this.applyAmbient(this.currentScene);
        if (playChime) this.playToggleChime(true);
      } else if (playChime) {
        // Play gentle closing chime right before muting master gain.
        this.playToggleChimeBypass(false);
        this.stopAmbient();
      } else {
        this.stopAmbient();
      }
    }
    return this.enabled;
  }

  private playToggleChimeBypass(turningOn: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(turningOn ? 460 : 500, now);
    osc.frequency.exponentialRampToValueAtTime(turningOn ? 620 : 340, now + 0.14);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playToggleChime(turningOn: boolean) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(turningOn ? 440 : 480, now);
    osc.frequency.exponentialRampToValueAtTime(turningOn ? 610 : 340, now + 0.15);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playTypeClick() {
    if (!this.enabled) return;
    const nowMs = performance.now();
    if (nowMs - this.lastClickAt < 38) return;
    this.lastClickAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const pitchJitter = 0.88 + Math.random() * 0.24;

    // 1. Soft wooden tap (short filtered triangle knock).
    const knockOsc = ctx.createOscillator();
    const knockGain = ctx.createGain();
    knockOsc.type = 'triangle';
    knockOsc.frequency.setValueAtTime(520 * pitchJitter, now);
    knockOsc.frequency.exponentialRampToValueAtTime(190 * pitchJitter, now + 0.028);
    knockGain.gain.setValueAtTime(0.0001, now);
    knockGain.gain.exponentialRampToValueAtTime(0.042, now + 0.004);
    knockGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
    knockOsc.connect(knockGain);
    knockGain.connect(this.masterGain);
    knockOsc.start(now);
    knockOsc.stop(now + 0.04);

    // 2. Subtle airy brush noise.
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850 * pitchJitter;
    filter.Q.value = 1.4;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.02, now + 0.003);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.masterGain);
    noise.start(now, Math.random() * 1.4, 0.03);
  }

  setScene(scene: SoundScene) {
    this.currentScene = scene;
    if (!this.unlocked || !this.enabled) {
      this.stopAmbient();
      return;
    }
    this.applyAmbient(scene);
  }

  private stopAmbient() {
    if (!this.activeAmbient || !this.ctx) return;
    const old = this.activeAmbient;
    this.activeAmbient = null;
    const now = this.ctx.currentTime;
    old.gain.gain.cancelScheduledValues(now);
    old.gain.gain.setTargetAtTime(0.0001, now, 0.18);
    window.setTimeout(() => {
      for (const src of old.sources) {
        try {
          src.stop();
        } catch {
          // Ignore already stopped nodes.
        }
      }
      old.gain.disconnect();
    }, 900);
  }

  private applyAmbient(scene: SoundScene) {
    this.stopAmbient();
    if (scene === 'off' || scene === 'lobby' || !this.enabled) return;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer || !this.brownNoiseBuffer) {
      return;
    }
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.connect(this.masterGain);
    const sources: AudioScheduledSourceNode[] = [];

    if (scene === 'ferry') {
      // Soft dark river water bed with gentle LFO sweep.
      const noise = ctx.createBufferSource();
      noise.buffer = this.brownNoiseBuffer;
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 0.7;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.14;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 110;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      noise.connect(filter);
      filter.connect(gain);
      gain.gain.setTargetAtTime(0.058, now, 0.65);

      noise.start(now);
      lfo.start(now);
      sources.push(noise, lfo);
    } else if (scene === 'phone') {
      // Quiet telephone line static hiss + subtle low hum.
      const hiss = ctx.createBufferSource();
      hiss.buffer = this.noiseBuffer;
      hiss.loop = true;

      const hissFilter = ctx.createBiquadFilter();
      hissFilter.type = 'bandpass';
      hissFilter.frequency.value = 1750;
      hissFilter.Q.value = 2.2;

      const hissGain = ctx.createGain();
      hissGain.gain.value = 0.014;
      hiss.connect(hissFilter);
      hissFilter.connect(hissGain);
      hissGain.connect(gain);

      const hum = ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 120;
      const humGain = ctx.createGain();
      humGain.gain.value = 0.012;
      hum.connect(humGain);
      humGain.connect(gain);

      gain.gain.setTargetAtTime(0.85, now, 0.55);

      hiss.start(now);
      hum.start(now);
      sources.push(hiss, hum);
    } else if (scene === 'bus') {
      // Low midnight tunnel engine rumble + ventilation drone.
      const oscA = ctx.createOscillator();
      oscA.type = 'triangle';
      oscA.frequency.value = 48;

      const oscB = ctx.createOscillator();
      oscB.type = 'sine';
      oscB.frequency.value = 51.5;

      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 110;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.042;
      oscA.connect(engineFilter);
      oscB.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(gain);

      const vent = ctx.createBufferSource();
      vent.buffer = this.brownNoiseBuffer;
      vent.loop = true;
      const ventFilter = ctx.createBiquadFilter();
      ventFilter.type = 'lowpass';
      ventFilter.frequency.value = 210;
      const ventGain = ctx.createGain();
      ventGain.gain.value = 0.036;
      vent.connect(ventFilter);
      ventFilter.connect(ventGain);
      ventGain.connect(gain);

      gain.gain.setTargetAtTime(1.0, now, 0.65);

      oscA.start(now);
      oscB.start(now);
      vent.start(now);
      sources.push(oscA, oscB, vent);
    } else if (scene === 'borrow') {
      // Gentle muted evening teahouse room tone.
      const room = ctx.createBufferSource();
      room.buffer = this.brownNoiseBuffer;
      room.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 260;
      filter.Q.value = 0.9;

      const roomGain = ctx.createGain();
      roomGain.gain.value = 0.03;
      room.connect(filter);
      filter.connect(roomGain);
      roomGain.connect(gain);

      gain.gain.setTargetAtTime(1.0, now, 0.65);
      room.start(now);
      sources.push(room);
    } else if (scene === 'overtime') {
      // Quiet late-evening office fluorescent hum + faint air conditioner bed.
      const hum = ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.value = 100;
      const humGain = ctx.createGain();
      humGain.gain.value = 0.008;
      hum.connect(humGain);
      humGain.connect(gain);

      const air = ctx.createBufferSource();
      air.buffer = this.brownNoiseBuffer;
      air.loop = true;
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'lowpass';
      airFilter.frequency.value = 180;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.025;
      air.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(gain);

      gain.gain.setTargetAtTime(1.0, now, 0.65);
      hum.start(now);
      air.start(now);
      sources.push(hum, air);
    }

    this.activeAmbient = { gain, sources };
  }

  handleVisibilityChange(hidden: boolean) {
    if (!this.ctx) return;
    if (hidden && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    } else if (!hidden && this.enabled && this.unlocked && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }
}

export const soundEngine = new SwaySoundEngine();
