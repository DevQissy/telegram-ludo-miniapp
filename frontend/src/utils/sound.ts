class SoundManager {
  private ctx: AudioContext | null = null;
  private enabled = true;

  constructor() {
    const saved = localStorage.getItem('ludo_sound_enabled');
    if (saved !== null) {
      this.enabled = saved === 'true';
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    localStorage.setItem('ludo_sound_enabled', String(this.enabled));
    if (this.enabled) {
      this.playClick();
    }
    return this.enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.12,
    delay = 0,
    slideTo?: number
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
    }

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  playClick(): void {
    this.tone(540, 0.055, 'triangle', 0.08, 0, 680);
  }

  playDiceRoll(): void {
    // Crisp wooden dice rattle cadence
    const clicks = [0, 0.055, 0.115, 0.185, 0.26, 0.34];
    clicks.forEach((delay, idx) => {
      const base = 240 + (idx % 3) * 70 + Math.random() * 60;
      this.tone(base, 0.045, 'square', 0.05, delay, base * 0.65);
    });
  }

  playSix(): void {
    this.tone(523.25, 0.09, 'triangle', 0.12, 0);
    this.tone(659.25, 0.09, 'triangle', 0.12, 0.07);
    this.tone(783.99, 0.16, 'triangle', 0.14, 0.14);
  }

  playStep(): void {
    this.tone(420, 0.06, 'sine', 0.1, 0, 560);
  }

  playCapture(): void {
    this.tone(360, 0.12, 'sawtooth', 0.12, 0, 120);
    this.tone(580, 0.12, 'triangle', 0.12, 0.1, 840);
  }

  playHome(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, 0.15, 'triangle', 0.13, i * 0.075);
    });
  }

  playWin(): void {
    const notes = [523.25, 659.25, 783.99, 659.25, 1046.5];
    const times = [0, 0.11, 0.22, 0.34, 0.46];
    notes.forEach((n, i) => {
      this.tone(n, i === notes.length - 1 ? 0.45 : 0.13, 'triangle', 0.15, times[i]);
    });
  }

  playError(): void {
    this.tone(240, 0.14, 'sawtooth', 0.08, 0, 160);
  }
}

export const sound = new SoundManager();
