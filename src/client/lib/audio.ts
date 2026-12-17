/**
 * Pure Web Audio API procedural soundscape & tactile SFX.
 * Zero external audio assets. Muted by default until the visitor opts in.
 */

const STORAGE_KEY = 'poppop.sound.enabled.v1';
// D major pentatonic frequencies (Hz) across two gentle octaves
const PENTATONIC_HZ = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0];

class ClearingAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private dreamGain: GainNode | null = null;
  private enabled = false;
  private noteIndex = 0;
  private cricketTimer: number | null = null;
  private isNight = false;
  private isRaining = false;
  private inDream = false;

  constructor() {
    // Always start muted by default; only unlock on explicit user gesture.
    this.enabled = false;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(next: boolean): boolean {
    this.enabled = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage restrictions
    }
    if (next) {
      this.ensureContext();
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.2);
      }
      this.startCricketLoop();
    } else {
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.15);
      }
      this.stopCricketLoop();
    }
    return this.enabled;
  }

  toggle(): boolean {
    return this.setEnabled(!this.enabled);
  }

  private ensureContext(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = 0.0001;
    master.connect(ctx.destination);

    // Filtered pink-ish noise buffer for wind & rain
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.8;
    }

    // Wind layer
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 1.4;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.06;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();

    // Rain layer
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = buf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1200;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0001;
    rainSrc.connect(rainFilter).connect(rainGain).connect(master);
    rainSrc.start();

    // Dream warm pad drone (D3 + A3 gentle fifth)
    const dreamGain = ctx.createGain();
    dreamGain.gain.value = 0.0001;
    dreamGain.connect(master);
    for (const freq of [146.83, 220.0, 293.66]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0.04;
      osc.connect(g).connect(dreamGain);
      osc.start();
    }

    this.ctx = ctx;
    this.masterGain = master;
    this.windGain = windGain;
    this.rainGain = rainGain;
    this.dreamGain = dreamGain;
  }

  updateAtmosphere(params: { night: boolean; raining: boolean; windStrength: number; inDream: boolean }): void {
    this.isNight = params.night;
    this.isRaining = params.raining;
    this.inDream = params.inDream;
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const windTarget = params.inDream ? 0.02 : 0.04 + Math.min(0.14, params.windStrength * 0.12);
    const rainTarget = params.inDream ? 0.0001 : params.raining ? 0.12 : 0.0001;
    const dreamTarget = params.inDream ? 0.45 : 0.0001;
    this.windGain?.gain.setTargetAtTime(windTarget, now, 0.6);
    this.rainGain?.gain.setTargetAtTime(rainTarget, now, 0.6);
    this.dreamGain?.gain.setTargetAtTime(dreamTarget, now, 0.8);
  }

  private startCricketLoop(): void {
    if (this.cricketTimer !== null || typeof window === 'undefined') return;
    this.cricketTimer = window.setInterval(() => {
      if (!this.enabled || !this.ctx || !this.masterGain) return;
      if (!this.isNight || this.isRaining || this.inDream) return;
      if (Math.random() > 0.55) return;
      const now = this.ctx.currentTime;
      for (let pulse = 0; pulse < 3; pulse += 1) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 4150 + Math.random() * 140;
        const t = now + pulse * 0.065;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.018, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
        osc.connect(g).connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.055);
      }
    }, 1700);
  }

  private stopCricketLoop(): void {
    if (this.cricketTimer !== null) {
      clearInterval(this.cricketTimer);
      this.cricketTimer = null;
    }
  }

  /** Plays a soft pentatonic wind chime or dream chime note. */
  playChime(stepIndex?: number, dreamy = false): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const idx = stepIndex !== undefined ? Math.abs(stepIndex) % PENTATONIC_HZ.length : this.noteIndex++ % PENTATONIC_HZ.length;
    const freq = PENTATONIC_HZ[idx] * (dreamy ? 1.5 : 1.0);
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const overtone = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    overtone.type = 'triangle';
    overtone.frequency.value = freq * 2.01;
    const overGain = this.ctx.createGain();
    overGain.gain.value = 0.16;

    const dur = dreamy ? 2.4 : 1.35;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.24, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(g);
    overtone.connect(overGain).connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    overtone.start(now);
    osc.stop(now + dur + 0.05);
    overtone.stop(now + dur + 0.05);
  }

  /** A soft rising pentatonic arpeggio for a level or stage gained. */
  playLevelUp(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const start = this.ctx.currentTime;
    const steps = [2, 4, 5, 7];
    steps.forEach((step, i) => {
      if (!this.ctx || !this.masterGain) return;
      const freq = PENTATONIC_HZ[step];
      const at = start + i * 0.09;
      const dur = 0.9;
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const overGain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      overtone.type = 'sine';
      overtone.frequency.value = freq * 2.005;
      overGain.gain.value = 0.12;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(g);
      overtone.connect(overGain).connect(g);
      g.connect(this.masterGain);
      osc.start(at);
      overtone.start(at);
      osc.stop(at + dur + 0.05);
      overtone.stop(at + dur + 0.05);
    });
  }

  playPondPlop(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.11);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.18, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playKiteSqueak(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(780, now);
    osc.frequency.exponentialRampToValueAtTime(1240, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.19);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.15, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playLanternLaunch(): void {
    if (!this.enabled) return;
    this.playChime(0, true);
    setTimeout(() => this.playChime(3, true), 140);
  }

  playShootingStar(): void {
    if (!this.enabled) return;
    this.playChime(5, true);
    setTimeout(() => this.playChime(8, true), 110);
  }

  /** Toy instrument voices for playable creations (chime, bell, drum, harp, horn, gong). */
  playCreationNote(timbre: string, frequency = 440, delayMs = 0): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + delayMs / 1000;
    const voice = timbre || 'chime';
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const g = ctx.createGain();
    const overGain = ctx.createGain();
    const freq = Math.max(60, Math.min(2000, Number.isFinite(frequency) ? frequency : 440));
    let dur = 1.3;
    if (voice === 'bell' || voice === 'gong') {
      osc.type = 'sine';
      overtone.type = 'triangle';
      osc.frequency.value = freq;
      overtone.frequency.value = freq * 2.76;
      overGain.gain.value = voice === 'gong' ? 0.12 : 0.22;
      dur = voice === 'gong' ? 2.6 : 1.8;
    } else if (voice === 'drum') {
      osc.type = 'sine';
      overtone.type = 'sine';
      osc.frequency.setValueAtTime(freq * 1.6, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(45, freq * 0.55), now + 0.14);
      overtone.frequency.value = freq * 0.5;
      overGain.gain.value = 0.03;
      dur = 0.3;
    } else if (voice === 'horn') {
      osc.type = 'sawtooth';
      overtone.type = 'square';
      osc.frequency.value = freq;
      overtone.frequency.value = freq * 1.5;
      overGain.gain.value = 0.05;
      dur = 0.9;
    } else if (voice === 'harp') {
      osc.type = 'triangle';
      overtone.type = 'sine';
      osc.frequency.value = freq;
      overtone.frequency.value = freq * 2.0;
      overGain.gain.value = 0.2;
      dur = 1.25;
    } else {
      osc.type = 'sine';
      overtone.type = 'triangle';
      osc.frequency.value = freq;
      overtone.frequency.value = freq * 2.01;
      overGain.gain.value = 0.16;
      dur = 1.35;
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(voice === 'drum' ? 0.3 : 0.22, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    overtone.connect(overGain).connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    overtone.start(now);
    osc.stop(now + dur + 0.06);
    overtone.stop(now + dur + 0.06);
  }

  /** Elastic snap when a launcher fires. */
  playLaunchTwang(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.13);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.22, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** Soft thump/clink when a projectile lands on a target. */
  playHitThump(topple = false): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = topple ? 'square' : 'sine';
    osc.frequency.setValueAtTime(topple ? 420 : 170, now);
    osc.frequency.exponentialRampToValueAtTime(topple ? 180 : 70, now + 0.12);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(topple ? 0.14 : 0.24, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }
}

export const clearingAudio = new ClearingAudio();
