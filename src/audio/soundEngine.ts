export type SoundId =
  | 'batter_pour'
  | 'iron_close'
  | 'iron_sizzle'
  | 'iron_open'
  | 'waffle_pop'
  | 'burn_warning'
  | 'syrup_squirt'
  | 'topping_whoosh'
  | 'topping_boing'
  | 'topping_splat'
  | 'face_bonk'
  | 'bell_ding'
  | 'cash_register'
  | 'plate_smash'
  | 'pigeon_coo'
  | 'ui_pop'
  | 'voice_happy'
  | 'voice_grumpy'
  | 'voice_shocked'
  | 'voice_zen';

const ALL_SOUNDS: SoundId[] = [
  'batter_pour',
  'iron_close',
  'iron_sizzle',
  'iron_open',
  'waffle_pop',
  'burn_warning',
  'syrup_squirt',
  'topping_whoosh',
  'topping_boing',
  'topping_splat',
  'face_bonk',
  'bell_ding',
  'cash_register',
  'plate_smash',
  'pigeon_coo',
  'ui_pop',
  'voice_happy',
  'voice_grumpy',
  'voice_shocked',
  'voice_zen',
];

const AUDIO_MODULES = import.meta.glob('../assets/audio/*.mp3', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const AUDIO_URLS = new Map<SoundId, string>();
for (const [filepath, url] of Object.entries(AUDIO_MODULES)) {
  const filename = filepath.split('/').pop() ?? '';
  const stem = filename.replace(/\.mp3$/i, '') as SoundId;
  if (ALL_SOUNDS.includes(stem)) {
    AUDIO_URLS.set(stem, url);
  }
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SoundId, AudioBuffer>();
  private triedLoad = false;
  private sfxEnabled = true;
  private bgmEnabled = true;
  private radioOwned = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private sizzleTimer = 0;
  private lastSquirtTime = 0;
  private lastPourTime = 0;

  public setSettings(sfx: boolean, bgm: boolean, radioOwned: boolean): void {
    this.sfxEnabled = sfx;
    this.bgmEnabled = bgm;
    this.radioOwned = radioOwned;
    if (!bgm) {
      this.stopBgm();
    } else if (this.ctx && this.ctx.state === 'running') {
      this.startBgm();
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
    if (!this.triedLoad) {
      this.triedLoad = true;
      void this.preloadStaticAudio();
    }
    if (this.bgmEnabled) {
      this.startBgm();
    }
  }

  private async preloadStaticAudio(): Promise<void> {
    if (!this.ctx || AUDIO_URLS.size === 0) return;
    await Promise.all(
      Array.from(AUDIO_URLS.entries()).map(async ([id, url]) => {
        try {
          const res = await fetch(url, { method: 'GET' });
          if (!res.ok) return;
          const type = res.headers.get('content-type') || '';
          if (type.includes('text/html')) return;
          const data = await res.arrayBuffer();
          const buf = await this.ctx!.decodeAudioData(data);
          this.buffers.set(id, buf);
        } catch {
          // Missing or undecodable asset cleanly falls back to procedural Web Audio synthesis
        }
      }),
    );
  }

  public startBgm(): void {
    if (this.bgmTimer !== null || !this.bgmEnabled || !this.ctx) return;
    // Warm cozy Rhodes-like café chord progression (Fmaj7 - Dm7 - Gm7 - C9)
    const chords = [
      [174.61, 220.0, 261.63, 329.63],
      [146.83, 220.0, 261.63, 349.23],
      [196.0, 233.08, 293.66, 349.23],
      [130.81, 233.08, 293.66, 329.63],
    ];
    const melody = [523.25, 587.33, 659.25, 523.25, 440.0, 523.25, 698.46, 659.25];

    const playBeat = () => {
      if (!this.ctx || !this.bgmEnabled || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const chordIdx = this.bgmStep % chords.length;
      const chord = chords[chordIdx];

      for (const freq of chord) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.022, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.3);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 2.4);
      }

      // Extra cozy twinkle chime when the Mint Lo-Fi Radio is owned!
      if (this.radioOwned) {
        const noteFreq = melody[this.bgmStep % melody.length];
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(noteFreq, now + 0.6);
        g.gain.setValueAtTime(0.0001, now + 0.6);
        g.gain.exponentialRampToValueAtTime(0.024, now + 0.64);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);
        osc.connect(g);
        g.connect(this.ctx.destination);
        osc.start(now + 0.6);
        osc.stop(now + 1.4);
      }

      this.bgmStep++;
    };

    playBeat();
    this.bgmTimer = window.setInterval(playBeat, 2350);
  }

  public stopBgm(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  public tickPour(dt: number): void {
    this.lastPourTime += dt;
    if (this.lastPourTime > 0.14) {
      this.lastPourTime = 0;
      this.play('batter_pour', 0.45);
    }
  }

  public tickSizzle(dt: number): void {
    this.sizzleTimer += dt;
    if (this.sizzleTimer > 0.45) {
      this.sizzleTimer = 0;
      this.play('iron_sizzle', 0.35);
    }
  }

  public playSquirtTick(): void {
    const now = performance.now();
    if (now - this.lastSquirtTime < 110) return;
    this.lastSquirtTime = now;
    this.play('syrup_squirt', 0.45);
  }

  public play(id: SoundId, volume = 0.8): void {
    if (!this.sfxEnabled) return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    const buf = this.buffers.get(id);
    if (buf) {
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      src.buffer = buf;
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start();
      return;
    }

    this.playSynth(id, volume);
  }

  private playSynth(id: SoundId, vol: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (
      type: OscillatorType,
      f1: number,
      f2: number,
      dur: number,
      peak: number,
      delay = 0,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f1, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), now + delay + dur);
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(peak * vol, now + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    const noise = (dur: number, filterHz: number, peak: number) => {
      const length = Math.floor(ctx.sampleRate * dur);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = filterHz;
      filter.Q.value = 1.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(peak * vol, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
    };

    switch (id) {
      case 'batter_pour':
        tone('sine', 220, 340, 0.11, 0.14);
        break;
      case 'iron_close':
        tone('triangle', 180, 68, 0.14, 0.28);
        noise(0.08, 900, 0.15);
        break;
      case 'iron_sizzle':
        noise(0.38, 3600, 0.06);
        break;
      case 'iron_open':
        tone('triangle', 260, 420, 0.12, 0.2);
        noise(0.22, 2400, 0.08);
        break;
      case 'waffle_pop':
        tone('sine', 300, 620, 0.16, 0.22);
        tone('sine', 420, 560, 0.1, 0.16, 0.22);
        break;
      case 'burn_warning':
        tone('triangle', 880, 880, 0.12, 0.18, 0);
        tone('triangle', 880, 880, 0.14, 0.18, 0.16);
        break;
      case 'syrup_squirt':
        tone('sine', 340, 210, 0.08, 0.11);
        break;
      case 'topping_whoosh':
        noise(0.14, 1400, 0.14);
        tone('sine', 260, 520, 0.12, 0.08);
        break;
      case 'topping_boing':
        tone('sine', 210, 460, 0.16, 0.18);
        break;
      case 'topping_splat':
        noise(0.1, 700, 0.16);
        tone('sawtooth', 160, 75, 0.09, 0.08);
        break;
      case 'face_bonk':
        tone('sine', 520, 140, 0.14, 0.34);
        tone('triangle', 980, 460, 0.12, 0.18, 0.04);
        break;
      case 'bell_ding':
        tone('sine', 1567.98, 1567.98, 0.9, 0.26);
        tone('sine', 3135.96, 3135.96, 0.55, 0.11);
        break;
      case 'cash_register':
        tone('triangle', 1046.5, 1046.5, 0.14, 0.2, 0);
        tone('triangle', 1318.5, 1318.5, 0.3, 0.22, 0.08);
        break;
      case 'plate_smash':
        noise(0.32, 2600, 0.25);
        tone('square', 420, 110, 0.18, 0.12);
        break;
      case 'pigeon_coo':
        tone('sine', 420, 320, 0.12, 0.16, 0);
        tone('sine', 390, 490, 0.16, 0.16, 0.12);
        break;
      case 'ui_pop':
        tone('sine', 480, 680, 0.07, 0.14);
        break;
      case 'voice_happy':
        tone('triangle', 520, 760, 0.12, 0.16, 0);
        tone('triangle', 680, 880, 0.14, 0.16, 0.12);
        break;
      case 'voice_grumpy':
        tone('sawtooth', 230, 140, 0.2, 0.09, 0);
        tone('sawtooth', 180, 110, 0.2, 0.08, 0.18);
        break;
      case 'voice_shocked':
        tone('sine', 360, 920, 0.14, 0.18);
        break;
      case 'voice_zen':
        tone('sine', 340, 390, 0.32, 0.12);
        break;
    }
  }

  public dispose(): void {
    this.stopBgm();
    this.ctx?.close().catch(() => undefined);
  }
}
