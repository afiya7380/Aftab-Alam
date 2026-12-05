import type { CardColor, CardValue, GameEventSummary, GameSettings } from '../shared/types.ts';

type VoiceLocale = 'en' | 'es' | 'fr';

const COLOR_WORDS: Record<VoiceLocale, Record<CardColor, string>> = {
  en: { red: 'Red', blue: 'Blue', green: 'Green', yellow: 'Yellow' },
  es: { red: 'Rojo', blue: 'Azul', green: 'Verde', yellow: 'Amarillo' },
  fr: { red: 'Rouge', blue: 'Bleu', green: 'Vert', yellow: 'Jaune' },
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicGain: GainNode | null = null;
  private musicInterval: ReturnType<typeof setInterval> | null = null;
  private settings: GameSettings | null = null;
  private lastSpokenAt = 0;
  private lastSpokenKey = '';

  public updateSettings(settings: GameSettings) {
    this.settings = settings;
    if (settings.musicEnabled) {
      this.startAmbientMusic();
    } else {
      this.stopAmbientMusic();
    }
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(settings.musicVolume * 0.08, this.ctx.currentTime, 0.1);
    }
    if (!settings.voiceEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  private getCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private volume(): number {
    if (this.settings && !this.settings.soundEnabled) return 0;
    return this.settings?.soundVolume ?? 0.75;
  }

  private voiceVolume(): number {
    if (this.settings && !this.settings.voiceEnabled) return 0;
    return this.settings?.voiceVolume ?? 0.85;
  }

  public vibrate(pattern: number | number[]) {
    if (!this.settings?.vibrationEnabled) return;
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(pattern);
    }
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainMult = 0.2,
    delay = 0,
    endFreq?: number
  ) {
    const vol = this.volume();
    if (vol <= 0) return;
    const ctx = this.getCtx();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq && endFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
    }

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, vol * gainMult), start + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private noiseSweep(params: {
    duration: number;
    fromFreq: number;
    toFreq: number;
    q?: number;
    gainMult?: number;
    delay?: number;
    filterType?: BiquadFilterType;
  }) {
    const vol = this.volume();
    if (vol <= 0) return;
    const ctx = this.getCtx();
    if (!ctx) return;

    const start = ctx.currentTime + (params.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = params.filterType ?? 'bandpass';
    filter.Q.setValueAtTime(params.q ?? 2.2, start);
    filter.frequency.setValueAtTime(params.fromFreq, start);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(60, params.toFreq),
      start + params.duration
    );

    const gain = ctx.createGain();
    const peak = Math.max(0.001, vol * (params.gainMult ?? 0.22));
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.025, params.duration * 0.35));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + params.duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + params.duration + 0.02);
  }

  public click() {
    this.tone(580, 0.045, 'triangle', 0.11, 0, 440);
  }

  public cardSelect() {
    // Crisp card-edge flick + soft tonal tick
    this.noiseSweep({ duration: 0.045, fromFreq: 2400, toFreq: 1100, q: 3.2, gainMult: 0.14 });
    this.tone(680, 0.055, 'sine', 0.12, 0, 820);
    this.vibrate(10);
  }

  public cardPlay(color?: CardColor | 'wild', value?: CardValue) {
    const pitchMap: Record<string, number> = {
      red: 392,
      blue: 440,
      green: 493.88,
      yellow: 523.25,
      wild: 587.33,
    };
    const freq = pitchMap[color ?? 'blue'] ?? 440;

    // 1. Airy card whoosh across the felt
    this.noiseSweep({
      duration: 0.13,
      fromFreq: 1850,
      toFreq: 480,
      q: 1.6,
      gainMult: 0.24,
    });
    // 2. Crisp card-slap impact on the discard stack (delayed slightly for throw flight)
    this.noiseSweep({
      duration: 0.05,
      fromFreq: 950,
      toFreq: 280,
      q: 1.2,
      gainMult: 0.22,
      delay: 0.075,
    });
    this.tone(150, 0.075, 'sine', 0.2, 0.075, 62);
    // 3. Harmonic confirmation shimmer colored by suit
    this.tone(freq, 0.11, 'triangle', 0.18, 0.08);
    this.tone(freq * 1.5, 0.09, 'sine', 0.09, 0.105);

    if (value === 'wild4') {
      this.tone(110, 0.26, 'sawtooth', 0.16, 0.08, 52);
    }
    this.vibrate(16);
  }

  public cardDraw(count = 1) {
    const snaps = Math.min(4, Math.max(1, count));
    for (let i = 0; i < snaps; i++) {
      const d = i * 0.065;
      this.noiseSweep({
        duration: 0.075,
        fromFreq: 1400,
        toFreq: 2600,
        q: 2.0,
        gainMult: 0.18,
        delay: d,
      });
      this.tone(320 + i * 42, 0.07, 'sine', 0.12, d + 0.015, 450 + i * 45);
    }
  }

  public shuffle() {
    for (let i = 0; i < 10; i++) {
      const delay = i * 0.038;
      this.noiseSweep({
        duration: 0.032,
        fromFreq: 1600 + (i % 3) * 300,
        toFreq: 750,
        q: 2.6,
        gainMult: 0.16,
        delay,
      });
      this.tone(240 + i * 28, 0.035, 'triangle', 0.07, delay);
    }
  }

  public yourTurn() {
    this.tone(587.33, 0.12, 'sine', 0.12, 0);
    this.tone(880, 0.16, 'sine', 0.13, 0.075);
  }

  public skip() {
    this.noiseSweep({ duration: 0.11, fromFreq: 1900, toFreq: 520, q: 1.8, gainMult: 0.22 });
    this.tone(523.25, 0.09, 'triangle', 0.16, 0.04, 349.23);
    this.tone(261.63, 0.18, 'sawtooth', 0.12, 0.1, 196);
    this.vibrate([20, 30, 20]);
  }

  public reverse() {
    this.noiseSweep({ duration: 0.18, fromFreq: 500, toFreq: 2200, q: 2.2, gainMult: 0.2 });
    this.tone(330, 0.08, 'sine', 0.15, 0.02, 440);
    this.tone(440, 0.09, 'sine', 0.15, 0.08, 659.25);
    this.tone(659.25, 0.13, 'triangle', 0.16, 0.14, 523.25);
    this.vibrate([15, 25, 15]);
  }

  public drawPenalty(count = 2) {
    this.cardDraw(count);
    this.tone(210, 0.16, 'sawtooth', 0.15, 0.04, 130);
    this.tone(164.81, 0.24, 'triangle', 0.18, 0.11, 98);
    this.vibrate([35, 40, 35]);
  }

  public wild(isDrawFour = false) {
    this.noiseSweep({ duration: 0.22, fromFreq: 900, toFreq: 3400, q: 1.5, gainMult: 0.18 });
    const chord = isDrawFour
      ? [392, 493.88, 587.33, 783.99, 987.77]
      : [392, 493.88, 587.33, 783.99];
    chord.forEach((f, idx) => {
      this.tone(f, 0.17, 'triangle', 0.15, idx * 0.05);
    });
    if (isDrawFour) {
      this.tone(98, 0.3, 'sawtooth', 0.18, 0.06, 55);
      this.vibrate([30, 25, 50]);
    }
  }

  public jumpIn() {
    this.noiseSweep({ duration: 0.09, fromFreq: 2200, toFreq: 700, q: 1.8, gainMult: 0.24 });
    this.tone(659.25, 0.09, 'triangle', 0.2, 0.02);
    this.tone(987.77, 0.15, 'triangle', 0.2, 0.07);
    this.vibrate([20, 20, 35]);
  }

  public unoCall() {
    this.tone(587.33, 0.13, 'triangle', 0.24, 0);
    this.tone(739.99, 0.13, 'triangle', 0.24, 0.09);
    this.tone(880, 0.22, 'triangle', 0.26, 0.18);
    this.tone(1174.66, 0.34, 'sine', 0.22, 0.24);
    this.vibrate([30, 40, 60]);
  }

  public unoPenalty() {
    this.tone(246.94, 0.16, 'sawtooth', 0.17, 0, 196);
    this.tone(185, 0.28, 'sawtooth', 0.18, 0.14, 123.47);
    this.cardDraw(2);
    this.vibrate([50, 30, 50]);
  }

  public challengeSuccess() {
    [440, 554.37, 659.25, 880].forEach((n, idx) => {
      this.tone(n, 0.18, 'triangle', 0.18, idx * 0.065);
    });
  }

  public victory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, idx) => {
      this.tone(n, 0.32, 'triangle', 0.21, idx * 0.09);
      this.tone(n * 0.5, 0.28, 'sine', 0.11, idx * 0.09);
    });
    this.vibrate([40, 40, 80]);
  }

  public defeat() {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((n, idx) => this.tone(n, 0.24, 'sine', 0.18, idx * 0.12));
  }

  public packOpen() {
    this.noiseSweep({ duration: 0.24, fromFreq: 900, toFreq: 3800, q: 1.6, gainMult: 0.22 });
    const chord = [392, 523.25, 659.25, 783.99, 1046.5];
    chord.forEach((n, idx) => {
      this.tone(n, 0.24, 'triangle', 0.18, idx * 0.055);
    });
    this.vibrate([20, 25, 45]);
  }

  public coinCelebrate() {
    const notes = [783.99, 987.77, 1174.66, 1567.98];
    notes.forEach((n, idx) => {
      this.tone(n, 0.16, 'sine', 0.15, idx * 0.07);
    });
  }

  public speak(
    text: string,
    opts?: { key?: string; priority?: 'high' | 'normal'; pitch?: number; rate?: number }
  ) {
    const vol = this.voiceVolume();
    if (vol <= 0 || !text.trim()) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const now = Date.now();
    const priority = opts?.priority ?? 'normal';
    const key = opts?.key ?? text;

    if (priority === 'normal' && now - this.lastSpokenAt < 650) return;
    if (key === this.lastSpokenKey && now - this.lastSpokenAt < 1100) return;

    this.lastSpokenAt = now;
    this.lastSpokenKey = key;

    try {
      const synth = window.speechSynthesis;
      if (priority === 'high' || synth.pending || synth.speaking) {
        synth.cancel();
      }

      const utter = new SpeechSynthesisUtterance(text);
      const lang: VoiceLocale = this.settings?.language ?? 'en';
      utter.lang = lang === 'es' ? 'es-ES' : lang === 'fr' ? 'fr-FR' : 'en-US';
      utter.volume = Math.min(1, Math.max(0.1, vol));
      utter.pitch = opts?.pitch ?? 1.06;
      utter.rate = opts?.rate ?? 1.08;

      const voices = synth.getVoices();
      if (voices.length > 0) {
        const prefix = lang;
        const preferred =
          voices.find(
            (v) =>
              v.lang.toLowerCase().startsWith(prefix) &&
              /(google|natural|enhanced|aria|samantha|daniel|alex)/i.test(v.name)
          ) ?? voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
        if (preferred) {
          utter.voice = preferred;
        }
      }

      synth.speak(utter);
    } catch {
      // ignore SpeechSynthesis restrictions
    }
  }

  public announceEvent(event: GameEventSummary, isLocalWinner?: boolean) {
    if (this.voiceVolume() <= 0) return;
    const lang: VoiceLocale = this.settings?.language ?? 'en';
    const colorWord = event.color ? COLOR_WORDS[lang][event.color] : '';

    switch (event.type) {
      case 'game_start':
        this.speak(
          lang === 'es' ? '¡Partida lista!' : lang === 'fr' ? 'Partie prête !' : 'Match ready!',
          { key: 'game_start', priority: 'normal', pitch: 1.05, rate: 1.06 }
        );
        break;
      case 'uno_called':
        this.speak('UNO!', { key: `uno_${event.actorId}`, priority: 'high', pitch: 1.24, rate: 1.04 });
        break;
      case 'uno_caught':
        this.speak(
          lang === 'es'
            ? '¡Atrapado! ¡Más dos!'
            : lang === 'fr'
              ? 'Pris ! Plus deux !'
              : 'Caught! Plus two!',
          { key: 'uno_caught', priority: 'high', pitch: 1.16, rate: 1.08 }
        );
        break;
      case 'turn_skipped':
        this.speak(
          lang === 'es' ? '¡Salto!' : lang === 'fr' ? 'Tour passé !' : 'Skip!',
          { key: 'skip', priority: 'normal', pitch: 1.12, rate: 1.12 }
        );
        break;
      case 'direction_reversed':
        this.speak(
          lang === 'es' ? '¡Reversa!' : lang === 'fr' ? 'Inversion !' : 'Reverse!',
          { key: 'reverse', priority: 'normal', pitch: 1.12, rate: 1.1 }
        );
        break;
      case 'wild_color':
        if (event.card?.value === 'wild4') {
          const phrase =
            lang === 'es'
              ? `¡Toma cuatro! ${colorWord}`
              : lang === 'fr'
                ? `Plus quatre ! ${colorWord}`
                : `Wild Draw Four! ${colorWord}!`;
          this.speak(phrase, { key: 'wild4', priority: 'high', pitch: 1.08, rate: 1.04 });
        } else {
          const phrase =
            lang === 'es'
              ? `¡Comodín! ${colorWord}`
              : lang === 'fr'
                ? `Joker ! ${colorWord}`
                : `Wild! ${colorWord}!`;
          this.speak(phrase, { key: 'wild', priority: 'normal', pitch: 1.1, rate: 1.08 });
        }
        break;
      case 'draw_penalty':
        if (event.card?.value === 'draw2' || event.card?.value === 'wild4') {
          const cnt = event.count ?? (event.card.value === 'wild4' ? 4 : 2);
          const phrase =
            lang === 'es'
              ? `¡Toma ${cnt}!`
              : lang === 'fr'
                ? `Pioche ${cnt} !`
                : cnt > 4
                  ? `Stacked! Plus ${cnt}!`
                  : `Draw ${cnt}!`;
          this.speak(phrase, { key: 'draw_penalty', priority: 'high', pitch: 1.1, rate: 1.06 });
        }
        break;
      case 'jump_in':
        this.speak(
          lang === 'es' ? '¡Intercepción!' : lang === 'fr' ? 'Interception !' : 'Jump in!',
          { key: 'jump_in', priority: 'high', pitch: 1.18, rate: 1.12 }
        );
        break;
      case 'seven_swap':
        this.speak(
          lang === 'es' ? '¡Cambio de manos!' : lang === 'fr' ? 'Échange !' : 'Hands swapped!',
          { key: 'seven_swap', priority: 'normal', pitch: 1.08, rate: 1.08 }
        );
        break;
      case 'zero_rotate':
        this.speak(
          lang === 'es' ? '¡Rotación!' : lang === 'fr' ? 'Rotation !' : 'Hands rotated!',
          { key: 'zero_rotate', priority: 'normal', pitch: 1.08, rate: 1.08 }
        );
        break;
      case 'wd4_challenge_won':
        this.speak(
          lang === 'es' ? '¡Desafío ganado!' : lang === 'fr' ? 'Défi gagné !' : 'Bluff caught!',
          { key: 'wd4_win', priority: 'high', pitch: 1.14, rate: 1.06 }
        );
        break;
      case 'wd4_challenge_lost':
        this.speak(
          lang === 'es'
            ? '¡Desafío fallido! Más seis.'
            : lang === 'fr'
              ? 'Défi perdu ! Plus six.'
              : 'Challenge failed! Plus six.',
          { key: 'wd4_loss', priority: 'high', pitch: 0.98, rate: 1.05 }
        );
        break;
      case 'player_won':
        this.speak(
          isLocalWinner
            ? lang === 'es'
              ? '¡Victoria!'
              : lang === 'fr'
                ? 'Victoire !'
                : 'Victory! You win!'
            : lang === 'es'
              ? `${event.actorName ?? 'Jugador'} gana`
              : lang === 'fr'
                ? `${event.actorName ?? 'Joueur'} gagne`
                : `${event.actorName ?? 'Player'} wins!`,
          { key: 'player_won', priority: 'high', pitch: 1.12, rate: 1.02 }
        );
        break;
    }
  }

  private startAmbientMusic() {
    if (this.musicInterval) return;
    const ctx = this.getCtx();
    if (!ctx) return;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = (this.settings?.musicVolume ?? 0.35) * 0.08;
    this.musicGain.connect(ctx.destination);

    const chord = [220, 261.63, 329.63, 392, 440, 329.63];
    let step = 0;
    this.musicInterval = setInterval(() => {
      if (!this.settings?.musicEnabled || !this.ctx || !this.musicGain) return;
      const osc = this.ctx.createOscillator();
      const noteGain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = chord[step % chord.length];
      step++;

      const now = this.ctx.currentTime;
      noteGain.gain.setValueAtTime(0.001, now);
      noteGain.gain.linearRampToValueAtTime(0.4, now + 0.3);
      noteGain.gain.exponentialRampToValueAtTime(0.001, now + 1.8);

      osc.connect(noteGain);
      noteGain.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 1.9);
    }, 1800);
  }

  private stopAmbientMusic() {
    if (this.musicInterval) {
      clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
  }
}

export const soundEngine = new SoundEngine();
