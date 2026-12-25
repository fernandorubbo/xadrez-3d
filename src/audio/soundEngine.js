/**
 * Procedural cinematic Web Audio API engine tailored per chess theme.
 * Includes stereo convolution hall reverb, original subtle themed ambient music beds
 * (3/4 celesta-waltz + strings for 'magical'; cello/brass drone + ethereal elven choir +
 * Nordic horn for 'epic-forge'), and weapon-specific SFX.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxGain = null;
    this.ambientGain = null;
    this.reverb = null;
    this.reverbSend = null;
    this.noiseBuffer = null;

    this.muted = false;
    this.masterVolume = 0.72;
    this.sfxVolume = 0.85;
    this.ambientVolume = 0.34;
    this.profile = 'magical';

    this._ambientNodes = [];
    this._timers = [];
    this._unlocked = false;
    this._motifIdx = 0;
  }

  unlock() {
    if (this._unlocked && this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.ambientGain = this.ctx.createGain();

    // Gentle limiter/compressor prevents clipping during big sovereign captures
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 4;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    this.sfxGain.connect(this.master);
    this.ambientGain.connect(this.master);

    // Shared stereo hall reverb send
    this.reverb = this.ctx.createConvolver();
    this.reverbSend = this.ctx.createGain();
    this.reverbSend.gain.value = 0.32;
    const revFilter = this.ctx.createBiquadFilter();
    revFilter.type = 'lowpass';
    revFilter.frequency.value = 2800;
    this.reverbSend.connect(this.reverb);
    this.reverb.connect(revFilter);
    revFilter.connect(this.master);
    this.ambientGain.connect(this.reverbSend);
    this._buildReverbIR();

    this.noiseBuffer = this._createNoiseBuffer(3.0);
    this._unlocked = true;
    this._applyVolumes();
    this._startAmbient();
  }

  _buildReverbIR() {
    if (!this.ctx || !this.reverb) return;
    const isEpic = this.profile === 'epic-forge' || this.profile === 'fellowship';
    const dur = this.profile === 'epic-forge' ? 2.9 : this.profile === 'fellowship' ? 2.7 : 2.2;
    const decay = isEpic ? 2.45 : 2.8;
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * dur);
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * (0.45 + t * 0.4) + white * (0.55 - t * 0.4);
        data[i] = lp * env * 0.55;
      }
    }
    this.reverb.buffer = buf;
  }

  setProfile(profile) {
    if (this.profile === profile) return;
    this.profile = profile;
    this._motifIdx = 0;
    if (this._unlocked) {
      this._buildReverbIR();
      this._stopAmbient();
      this._startAmbient();
    }
  }

  setVolumes({ muted, master, sfx, ambient } = {}) {
    if (typeof muted === 'boolean') this.muted = muted;
    if (typeof master === 'number') this.masterVolume = master;
    if (typeof sfx === 'number') this.sfxVolume = sfx;
    if (typeof ambient === 'number') this.ambientVolume = ambient;
    this._applyVolumes();
  }

  _applyVolumes() {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(this.sfxVolume, now, 0.04);
    this.ambientGain.gain.setTargetAtTime(this.ambientVolume, now, 0.18);
  }

  _createNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _jitter(val, pct = 0.04) {
    return val * (1 + (Math.random() * 2 - 1) * pct);
  }

  _tone(freq, dur, { type = 'sine', gain = 0.15, delay = 0, endFreq = null, attack = 0.008, dest = this.sfxGain, wet = 0, jitter = 0.025 } = {}) {
    if (!this.ctx || !dest) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    const f0 = jitter ? this._jitter(freq, jitter) : freq;
    osc.frequency.setValueAtTime(Math.max(24, f0), t0);
    if (endFreq !== null) {
      const f1 = jitter ? this._jitter(endFreq, jitter) : endFreq;
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, f1), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(attack, dur * 0.45));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(dest);
    if (wet > 0 && this.reverbSend && dest === this.sfxGain) {
      const wg = this.ctx.createGain();
      wg.gain.value = wet * this.sfxVolume;
      g.connect(wg);
      wg.connect(this.reverbSend);
    }
    osc.start(t0);
    osc.stop(t0 + dur + 0.04);
  }

  /** Warm bell-like FM celesta / harp note (for magical theme). */
  _celesta(freq, dur = 1.6, { gain = 0.06, delay = 0, dest = this.ambientGain } = {}) {
    if (!this.ctx || !dest) return;
    const t0 = this.ctx.currentTime + delay;
    const car = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modG = this.ctx.createGain();
    const g = this.ctx.createGain();
    car.type = 'sine';
    car.frequency.setValueAtTime(freq, t0);
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 4.0, t0);
    modG.gain.setValueAtTime(freq * 1.15, t0);
    modG.gain.exponentialRampToValueAtTime(0.5, t0 + 0.14);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    mod.connect(modG);
    modG.connect(car.frequency);
    car.connect(g);
    g.connect(dest);
    car.start(t0); mod.start(t0);
    car.stop(t0 + dur + 0.04); mod.stop(t0 + 0.2);
  }

  /** Warm French horn note (for Middle-earth / epic theme). */
  _horn(freq, dur = 1.8, { gain = 0.075, delay = 0, attack = 0.16, dest = this.ambientGain } = {}) {
    if (!this.ctx || !dest) return;
    const t0 = this.ctx.currentTime + delay;
    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    o1.type = 'sawtooth'; o1.frequency.setValueAtTime(freq, t0);
    o2.type = 'sawtooth'; o2.frequency.setValueAtTime(freq * 1.004, t0);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(freq * 1.6, t0);
    filt.frequency.linearRampToValueAtTime(freq * 4.2, t0 + attack * 1.4);
    filt.frequency.exponentialRampToValueAtTime(freq * 1.8, t0 + dur);
    filt.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.setValueAtTime(gain * 0.85, t0 + dur * 0.68);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o1.connect(filt); o2.connect(filt);
    filt.connect(g); g.connect(dest);
    o1.start(t0); o2.start(t0);
    o1.stop(t0 + dur + 0.05); o2.stop(t0 + dur + 0.05);
  }

  /** Formant-filtered ethereal elven choir swell ("oo/ah"). */
  _choirNote(freq, dur = 4.2, { gain = 0.032, delay = 0, dest = this.ambientGain } = {}) {
    if (!this.ctx || !dest) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t0);
    const f1 = this.ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 460; f1.Q.value = 4.5;
    const f2 = this.ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1120; f2.Q.value = 5.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + dur * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(f1); osc.connect(f2);
    f1.connect(g); f2.connect(g);
    g.connect(dest);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  _noise(dur, { filterType = 'bandpass', freq = 800, endFreq = null, q = 1.2, gain = 0.18, delay = 0, attack = 0.01, dest = this.sfxGain, wet = 0 } = {}) {
    if (!this.ctx || !this.noiseBuffer || !dest) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(this._jitter(freq, 0.06), t0);
    if (endFreq !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, this._jitter(endFreq, 0.06)), t0 + dur);
    }
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + Math.min(attack, dur * 0.45));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    if (wet > 0 && this.reverbSend && dest === this.sfxGain) {
      const wg = this.ctx.createGain();
      wg.gain.value = wet * this.sfxVolume;
      g.connect(wg);
      wg.connect(this.reverbSend);
    }
    src.start(t0, Math.random() * 1.8);
    src.stop(t0 + dur + 0.04);
  }

  /** Gentle breathy pastoral tin-whistle note (for 'fellowship' & 'western' themes). */
  _whistle(freq, dur, { gain = 0.045, delay = 0, glideTo = null, dest = this.ambientGain } = {}) {
    if (!this.ctx || !dest) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, glideTo), t0 + dur * 0.65);
    }
    const over = this.ctx.createOscillator();
    over.type = 'triangle';
    over.frequency.setValueAtTime(freq * 2, t0);
    if (glideTo !== null) {
      over.frequency.exponentialRampToValueAtTime(Math.max(80, glideTo * 2), t0 + dur * 0.65);
    }
    const overG = this.ctx.createGain();
    overG.gain.value = 0.14;
    const vib = this.ctx.createOscillator();
    vib.frequency.value = 5.4;
    const vibG = this.ctx.createGain();
    vibG.gain.value = freq * 0.0065;
    vib.connect(vibG); vibG.connect(osc.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0008, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    osc.connect(g); over.connect(overG); overG.connect(g); g.connect(dest);
    osc.start(t0); over.start(t0); vib.start(t0);
    osc.stop(t0 + dur + 0.05); over.stop(t0 + dur + 0.05); vib.stop(t0 + dur + 0.05);
    this._noise(dur * 0.85, { filterType: 'bandpass', freq: freq * 1.8, q: 5.5, gain: gain * 0.16, delay, dest });
  }

  /** Warm Spaghetti Western plucked acoustic guitar / twang string note. */
  _guitarPluck(freq, dur = 1.6, { gain = 0.055, delay = 0, dest = this.ambientGain, wet = 0.45 } = {}) {
    if (!this.ctx || !dest) return;
    const t0 = this.ctx.currentTime + delay;
    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    o1.type = 'sawtooth'; o1.frequency.setValueAtTime(freq, t0);
    o2.type = 'triangle'; o2.frequency.setValueAtTime(freq * 1.002, t0);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(Math.min(4800, freq * 7.5), t0);
    filt.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 1.45), t0 + dur * 0.85);
    filt.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0005, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.009);
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    o1.connect(filt); o2.connect(filt);
    filt.connect(g); g.connect(dest);
    if (wet > 0 && this.reverbSend && dest === this.sfxGain) {
      const wg = this.ctx.createGain();
      wg.gain.value = wet * this.sfxVolume;
      g.connect(wg); wg.connect(this.reverbSend);
    }
    o1.start(t0); o2.start(t0);
    o1.stop(t0 + dur + 0.05); o2.stop(t0 + dur + 0.05);
  }

  _startAmbient() {
    if (!this.ctx || !this.ambientGain) return;
    if (this.profile === 'classic') return; // Clean quiet club mood for Classic theme
    const now = this.ctx.currentTime;
    const isMagic = this.profile === 'magical';
    const isFellowship = this.profile === 'fellowship';
    const isWestern = this.profile === 'western';

    // 1. Soft hall air / canyon wind bed with gentle LFO sweep
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    const windFilt = this.ctx.createBiquadFilter();
    windFilt.type = isWestern ? 'bandpass' : 'lowpass';
    windFilt.frequency.value = isWestern ? 340 : (isMagic ? 220 : 190);
    if (isWestern) windFilt.Q.value = 1.4;
    const windLfo = this.ctx.createOscillator();
    windLfo.frequency.value = isWestern ? 0.09 : (isMagic ? 0.11 : 0.08);
    const windLfoG = this.ctx.createGain();
    windLfoG.gain.value = isWestern ? 95 : 55;
    windLfo.connect(windLfoG); windLfoG.connect(windFilt.frequency);
    const windG = this.ctx.createGain();
    windG.gain.setValueAtTime(0.001, now);
    windG.gain.linearRampToValueAtTime(isWestern ? 0.11 : (isMagic ? 0.12 : 0.16), now + 2.0);
    windSrc.connect(windFilt); windFilt.connect(windG); windG.connect(this.ambientGain);
    windSrc.start(now); windLfo.start(now);
    this._ambientNodes.push(windSrc, windLfo, windG);

    // 2. Warm continuous detuned string/cello drone (D minor for magical/western, D/A fifth for fellowship, B/D Phrygian fifth for epic)
    const droneFreqs = (isMagic || isFellowship || isWestern) ? [73.42, 110.0, 146.83] : [61.74, 92.5, 123.47];
    const padFilt = this.ctx.createBiquadFilter();
    padFilt.type = 'lowpass';
    padFilt.frequency.value = isWestern ? 240 : (isMagic ? 340 : 280);
    const padG = this.ctx.createGain();
    padG.gain.setValueAtTime(0.001, now);
    padG.gain.linearRampToValueAtTime(isWestern ? 0.024 : (isMagic ? 0.036 : 0.042), now + 2.6);
    padFilt.connect(padG); padG.connect(this.ambientGain);
    for (const f of droneFreqs) {
      for (const det of [-0.003, 0.003]) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f * (1 + det);
        o.connect(padFilt);
        o.start(now);
        this._ambientNodes.push(o);
      }
    }
    this._ambientNodes.push(padG);

    // 3. Occasional subtle fire/lantern crackle
    const scheduleCrackle = () => {
      const id = window.setTimeout(() => {
        if (this.ctx?.state === 'running') {
          this._noise(0.025 + Math.random() * 0.02, {
            filterType: 'bandpass',
            freq: 2400 + Math.random() * 2600,
            q: 3.5,
            gain: isWestern ? 0.015 : (isMagic ? 0.022 : 0.028),
            dest: this.ambientGain,
          });
        }
        scheduleCrackle();
      }, 450 + Math.random() * 1400);
      this._timers.push(id);
    };
    scheduleCrackle();

    // 4. Original themed melodic phrases (every 5.5 - 9.5s)
    const schedulePhrase = (first = false) => {
      const wait = first ? 1200 : (5800 + Math.random() * 3800);
      const id = window.setTimeout(() => {
        if (this.ctx?.state === 'running') {
          if (isWestern) {
            // Original Spaghetti Western desert guitar arpeggios & distant canyon whistle in D minor / Dorian
            const mode = this._motifIdx++ % 3;
            if (mode === 0) {
              const notes = [[146.83, 0], [220.0, 0.34], [293.66, 0.68], [349.23, 1.04], [329.63, 1.48], [293.66, 1.92]];
              for (const [f, d] of notes) this._guitarPluck(f, 2.0, { gain: 0.048, delay: d });
            } else if (mode === 1) {
              // Haunting lone canyon whistle + slow bass guitar echo
              this._guitarPluck(146.83, 2.4, { gain: 0.045, delay: 0 });
              this._whistle(587.33, 1.15, { gain: 0.032, delay: 0.25, glideTo: 659.25 });
              this._whistle(698.46, 0.9, { gain: 0.03, delay: 1.5 });
              this._whistle(587.33, 1.8, { gain: 0.028, delay: 2.35, glideTo: 440.0 });
            } else {
              // Twangy low Western fifth strum + high shimmer
              const notes = [[146.83, 0], [174.61, 0.28], [220.0, 0.56], [261.63, 0.92], [220.0, 1.4], [146.83, 1.95]];
              for (const [f, d] of notes) this._guitarPluck(f, 2.2, { gain: 0.046, delay: d });
            }
          } else if (isMagic) {
            // Whimsical mysterious 3/4 celesta-waltz arpeggios in D minor (original motifs)
            const motifs = [
              [[440, 0], [587.33, 0.42], [659.25, 0.84], [523.25, 1.26], [493.88, 1.68], [440, 2.1]],
              [[587.33, 0], [698.46, 0.44], [880, 0.88], [830.61, 1.32], [698.46, 1.76], [659.25, 2.2]],
              [[349.23, 0], [440, 0.4], [587.33, 0.8], [554.37, 1.2], [659.25, 1.65], [587.33, 2.15]],
            ];
            const m = motifs[this._motifIdx++ % motifs.length];
            for (const [f, d] of m) {
              this._celesta(f, 2.0, { gain: 0.048, delay: d });
            }
          } else if (isFellowship) {
            // Original pastoral whistle (Shire mood), noble Gondor horn, and soft elven choir in D major
            const mode = this._motifIdx++ % 3;
            if (mode === 0) {
              const notes = [[587.33, 0, 1.0], [659.25, 0.55, 0.7], [739.99, 1.05, 1.2], [880.0, 1.85, 1.1], [739.99, 2.6, 1.4], [587.33, 3.45, 1.8]];
              for (const [f, d, dur] of notes) this._whistle(f, dur, { gain: 0.038, delay: d });
            } else if (mode === 1) {
              this._horn(146.83, 2.4, { gain: 0.06, delay: 0 });
              this._horn(220.0, 2.6, { gain: 0.065, delay: 1.5 });
              this._horn(293.66, 2.9, { gain: 0.052, delay: 3.1 });
            } else {
              this._choirNote(369.99, 4.4, { gain: 0.026, delay: 0 });
              this._choirNote(440.0, 4.6, { gain: 0.024, delay: 0.4 });
              this._choirNote(587.33, 4.2, { gain: 0.02, delay: 1.1 });
            }
          } else {
            // Noble Middle-earth-inspired horn + ethereal elven choir swells (original motifs)
            const mode = this._motifIdx++ % 3;
            if (mode === 0) {
              this._horn(185.0, 2.2, { gain: 0.06, delay: 0 });
              this._horn(246.94, 2.4, { gain: 0.065, delay: 1.5 });
              this._horn(277.18, 2.8, { gain: 0.055, delay: 3.1 });
            } else if (mode === 1) {
              this._choirNote(369.99, 4.6, { gain: 0.03, delay: 0 });
              this._choirNote(493.88, 4.8, { gain: 0.026, delay: 0.35 });
              this._choirNote(554.37, 4.4, { gain: 0.02, delay: 1.1 });
            } else {
              // Distant forge anvil + noble fifth horn
              this._tone(1046.5, 1.4, { type: 'triangle', gain: 0.022, dest: this.ambientGain, jitter: 0 });
              this._tone(1568.0, 1.1, { type: 'sine', gain: 0.015, dest: this.ambientGain, jitter: 0 });
              this._horn(123.47, 2.8, { gain: 0.055, delay: 0.6 });
              this._horn(185.0, 2.6, { gain: 0.05, delay: 1.9 });
            }
          }
        }
        schedulePhrase(false);
      }, wait);
      this._timers.push(id);
    };
    schedulePhrase(true);
  }

  _stopAmbient() {
    for (const id of this._timers) clearTimeout(id);
    this._timers = [];
    for (const node of this._ambientNodes) {
      try {
        if (node.stop) node.stop();
        if (node.disconnect) node.disconnect();
      } catch {}
    }
    this._ambientNodes = [];
  }

  _woodClick(gain = 0.22, pitch = 190) {
    this._noise(0.032, { filterType: 'bandpass', freq: pitch * 6.5, q: 2.4, gain: gain * 0.9 });
    this._tone(pitch, 0.055, { type: 'triangle', gain, endFreq: pitch * 0.45 });
  }

  playSelect(color) {
    this.unlock();
    if (this.profile === 'classic') {
      this._woodClick(0.11, color === 'w' ? 320 : 250);
      return;
    }
    if (this.profile === 'western') {
      // Crisp bone/iron tap + faint acoustic pluck
      this._woodClick(0.13, color === 'w' ? 300 : 210);
      this._guitarPluck(color === 'w' ? 440 : 220, 0.55, { gain: 0.065, dest: this.sfxGain, wet: 0.35 });
      return;
    }
    this._noise(0.05, { freq: 1450, q: 2.5, gain: 0.07 });
    if (this.profile === 'magical') {
      this._celesta(color === 'w' ? 880 : 392, 0.75, { gain: 0.11, dest: this.sfxGain });
      this._celesta(color === 'w' ? 1174.66 : 466.16, 0.65, { gain: 0.05, delay: 0.04, dest: this.sfxGain });
    } else {
      if (color === 'w') {
        this._tone(587.33, 0.45, { type: 'sine', gain: 0.09, wet: 0.4 });
        this._tone(880, 0.42, { type: 'triangle', gain: 0.05, delay: 0.03, wet: 0.4 });
      } else {
        this._tone(165, 0.34, { type: 'triangle', gain: 0.12, endFreq: 132, wet: 0.3 });
        this._noise(0.08, { freq: 1100, q: 4.5, gain: 0.08 });
      }
    }
  }

  playIllegal() {
    this.unlock();
    this._tone(130, 0.09, { type: 'triangle', gain: 0.14, endFreq: 95 });
    this._tone(110, 0.11, { type: 'triangle', gain: 0.14, delay: 0.11, endFreq: 80 });
  }

  playMove(pieceType, color, distance = 1, moveStyle = '') {
    this.unlock();
    if (this.profile === 'classic') {
      this._woodClick(0.22, pieceType === 'p' ? 230 : 175);
      return;
    }
    if (this.profile === 'western') {
      if (pieceType === 'n') {
        // Crisp mustang double hoof-clop on frontier wood
        this._woodClick(0.2, 260);
        setTimeout(() => this._woodClick(0.22, 195), 115);
        setTimeout(() => this._woodClick(0.26, 155), 340);
        return;
      }
      this._woodClick(0.24, pieceType === 'p' ? 235 : pieceType === 'r' ? 135 : 175);
      if (color === 'b') {
        this._tone(520, 0.14, { type: 'triangle', gain: 0.045, endFreq: 380, delay: 0.03, wet: 0.25 });
      }
      return;
    }
    const dur = Math.min(0.62, 0.22 + distance * 0.065);
    if (pieceType === 'p' && moveStyle !== 'bishop_float') {
      // Two brisk armored/stone footsteps
      const steps = distance > 1.3 ? 3 : 2;
      for (let i = 0; i < steps; i++) {
        const d = i * (dur / (steps + 0.4));
        this._noise(0.07, { filterType: 'bandpass', freq: 620, endFreq: 320, q: 1.8, gain: 0.13, delay: d });
        this._tone(96 - i * 4, 0.08, { type: 'triangle', gain: 0.13, delay: d + 0.01, endFreq: 54 });
      }
    } else if (pieceType === 'r') {
      // Heavy rumbling march (Hagrid / Azkaban / Númenor / Barad-dûr)
      this._noise(dur, { filterType: 'lowpass', freq: 320, endFreq: 170, q: 1.0, gain: 0.28, wet: 0.35 });
      this._tone(64, dur, { type: 'sawtooth', gain: 0.065, endFreq: 48 });
      this._tone(54, 0.26, { type: 'sine', gain: 0.28, delay: dur * 0.84, endFreq: 30, wet: 0.4 });
    } else if (pieceType === 'b' || moveStyle === 'bishop_float') {
      // Eerie icy float for Dementor / glowing whisper glide for wizards & elves
      const isDementor = this.profile === 'magical' && color === 'b' && pieceType === 'p';
      this._noise(dur, {
        filterType: 'bandpass',
        freq: isDementor ? 480 : (color === 'w' ? 1350 : 720),
        endFreq: isDementor ? 190 : (color === 'w' ? 2100 : 420),
        q: isDementor ? 3.8 : 2.6,
        gain: isDementor ? 0.15 : 0.11,
        wet: 0.45,
      });
      if (!isDementor) {
        this._tone(color === 'w' ? 523.25 : 220, dur, { type: 'sine', gain: 0.055, endFreq: color === 'w' ? 659.25 : 185, wet: 0.4 });
      }
    } else if (pieceType === 'n') {
      // Galloping takeoff + wing flap (HP) or warg growl (RoP B) + double hoof landing
      this._noise(0.26, { filterType: 'bandpass', freq: 380, endFreq: 960, q: 1.3, gain: 0.16, wet: 0.25 });
      if (this.profile === 'magical') {
        // Wing whoosh for Buckbeak / Testrálio
        this._noise(0.22, { filterType: 'lowpass', freq: 520, endFreq: 180, gain: 0.2, delay: 0.12 });
      } else if (this.profile === 'fellowship' && color === 'b') {
        // Nazgul faint spectral screech on gallop
        this._noise(0.32, { filterType: 'bandpass', freq: 1450, endFreq: 560, q: 4.5, gain: 0.14, wet: 0.5 });
      } else if (color === 'b') {
        this._tone(102, 0.26, { type: 'sawtooth', gain: 0.08, endFreq: 68 });
      }
      this._tone(98, 0.12, { type: 'triangle', gain: 0.22, delay: 0.34, endFreq: 52 });
      this._noise(0.08, { freq: 760, q: 1.8, gain: 0.18, delay: 0.34 });
      this._tone(84, 0.14, { type: 'triangle', gain: 0.2, delay: 0.44, endFreq: 44 });
    } else if (pieceType === 'q') {
      this._noise(dur, { filterType: 'bandpass', freq: 760, endFreq: 1650, q: 1.8, gain: 0.14, wet: 0.4 });
      if (this.profile === 'magical') {
        this._celesta(color === 'w' ? 1046.5 : 311.13, 0.85, { gain: 0.05, delay: 0.08, dest: this.sfxGain });
      } else {
        this._tone(color === 'w' ? 587.33 : 246.94, dur * 0.9, { type: 'sine', gain: 0.06, endFreq: color === 'w' ? 739.99 : 207.65, wet: 0.45 });
      }
    } else {
      // King solemn stone stride
      this._noise(0.2, { filterType: 'lowpass', freq: 360, gain: 0.16, wet: 0.3 });
      this._tone(70, 0.28, { type: 'triangle', gain: 0.26, delay: 0.12, endFreq: 40, wet: 0.35 });
    }
  }

  playWandFlick(color = 'w') {
    this.unlock();
    this._noise(0.14, { filterType: 'bandpass', freq: 1800, endFreq: 4200, q: 2.8, gain: 0.16, wet: 0.35 });
    this._celesta(color === 'w' ? 1568 : 466.16, 0.45, { gain: 0.07, dest: this.sfxGain });
  }

  playCharge(attackStyle, color, duration = 0.65) {
    this.unlock();
    if (this.profile === 'classic') return;
    const d = Math.max(0.2, duration);
    if (['beam_cast', 'arcane_slash', 'staff_pulse'].includes(attackStyle)) {
      if (color === 'w') {
        // Golden crystalline wand gather + shimmering sparkles
        this._tone(440, d, { type: 'sine', gain: 0.1, endFreq: 1320, attack: d * 0.3, wet: 0.5 });
        this._celesta(1174.66, 0.6, { gain: 0.05, delay: d * 0.2, dest: this.sfxGain });
        this._celesta(1760.0, 0.5, { gain: 0.055, delay: d * 0.52, dest: this.sfxGain });
        this._noise(d, { filterType: 'bandpass', freq: 900, endFreq: 3400, q: 3.5, gain: 0.09, attack: d * 0.3 });
      } else {
        // Sinister dark-arts emerald rising hum (Voldemort / Bellatrix / Lucius)
        this._tone(98, d, { type: 'sawtooth', gain: 0.08, endFreq: 246, attack: d * 0.35, wet: 0.45 });
        this._tone(147, d * 0.9, { type: 'triangle', gain: 0.09, delay: d * 0.08, endFreq: 311, attack: d * 0.3 });
        this._noise(d, { filterType: 'bandpass', freq: 380, endFreq: 1900, q: 4.0, gain: 0.11, attack: d * 0.25 });
      }
    } else if (attackStyle === 'ring_pulse' || attackStyle === 'lava_fissure' || attackStyle === 'beacon_beam') {
      // Resonant Middle-earth ring / forge / Orodruin swell
      this._tone(color === 'w' ? 392 : 82.4, d, { type: 'triangle', gain: 0.13, endFreq: color === 'w' ? 784 : 164.8, attack: d * 0.3, wet: 0.55 });
      this._horn(color === 'w' ? 293.66 : 110, d * 0.95, { gain: 0.08, attack: d * 0.25, dest: this.sfxGain });
    } else if (attackStyle === 'horse_cleave' || attackStyle === 'warg_pounce') {
      this._noise(d * 0.7, { filterType: 'bandpass', freq: 340, endFreq: 900, q: 1.8, gain: 0.15 });
      if (this.profile === 'magical') {
        this._noise(0.28, { filterType: 'lowpass', freq: 520, endFreq: 160, gain: 0.2, delay: d * 0.25 });
      }
      if (attackStyle === 'warg_pounce') {
        this._tone(88, d * 0.85, { type: 'sawtooth', gain: 0.1, endFreq: 152, attack: 0.08 });
      }
    } else if (['sword_slam', 'mace_slam', 'griffin_dive', 'serpent_lunge', 'spear_sweep'].includes(attackStyle)) {
      this._tone(60, d, { type: 'triangle', gain: 0.16, endFreq: 112, attack: d * 0.3, wet: 0.45 });
      this._horn(color === 'w' ? 246.94 : 92.5, d, { gain: 0.09, attack: d * 0.25, dest: this.sfxGain });
    } else if (attackStyle === 'western_colt') {
      // Crisp double-click Colt Peacemaker hammer cock + tense acoustic guitar harmonic
      this._noise(0.03, { filterType: 'bandpass', freq: 3400, q: 4.5, gain: 0.16, delay: 0.08 });
      this._noise(0.035, { filterType: 'bandpass', freq: 4200, q: 5.0, gain: 0.2, delay: 0.19 });
      this._guitarPluck(color === 'w' ? 293.66 : 146.83, 0.75, { gain: 0.08, delay: 0.02, dest: this.sfxGain, wet: 0.55 });
    } else if (attackStyle === 'western_lasso') {
      // Airy lasso whirl + rope whip crack
      this._noise(d * 0.85, { filterType: 'bandpass', freq: 520, endFreq: 2100, q: 3.2, gain: 0.18, wet: 0.35 });
      this._noise(0.08, { filterType: 'bandpass', freq: 3200, endFreq: 950, q: 2.2, gain: 0.24, delay: d * 0.55 });
    } else if (attackStyle === 'western_mustang') {
      // Dramatic spectral stallion whinny (expressive pitched sweep with vibrato feel) + sand hoof buildup
      this._tone(580, 0.22, { type: 'sawtooth', gain: 0.09, endFreq: 1080, attack: 0.03, wet: 0.55 });
      this._tone(1040, 0.32, { type: 'triangle', gain: 0.1, delay: 0.16, endFreq: 420, wet: 0.55 });
      this._noise(d * 0.8, { filterType: 'bandpass', freq: 720, endFreq: 1550, q: 2.4, gain: 0.15, wet: 0.4 });
    } else if (attackStyle === 'western_cannon') {
      // Sizzling black-powder fuse + heavy iron rumble
      this._noise(d * 0.9, { filterType: 'highpass', freq: 3600, gain: 0.11, wet: 0.2 });
      this._tone(68, d * 0.7, { type: 'triangle', gain: 0.14, endFreq: 96, attack: 0.08, wet: 0.35 });
    } else if (attackStyle === 'western_winchester') {
      // Classic metallic Winchester lever-action cycle ("clack-clack!") + subtle glint chime
      this._noise(0.035, { filterType: 'bandpass', freq: 2900, q: 4.5, gain: 0.18, delay: 0.06 });
      this._tone(1520, 0.05, { type: 'triangle', gain: 0.08, delay: 0.06, endFreq: 920 });
      this._noise(0.04, { filterType: 'bandpass', freq: 3800, q: 5.5, gain: 0.22, delay: 0.18 });
      this._tone(2180, 0.14, { type: 'sine', gain: 0.055, delay: 0.28, wet: 0.5 });
    } else if (attackStyle === 'western_dynamite') {
      // Sparkling dynamite fuse hiss during arc flight
      this._noise(d * 0.95, { filterType: 'bandpass', freq: 4400, endFreq: 5600, q: 1.8, gain: 0.14, wet: 0.2 });
    } else {
      // 3-partial metallic steel sword/spear/cleaver draw ring
      const base = color === 'w' ? 1180 : 760;
      this._tone(base, d * 0.45, { type: 'triangle', gain: 0.055, delay: d * 0.1, endFreq: base * 1.32, wet: 0.4 });
      this._tone(base * 2.14, d * 0.38, { type: 'sine', gain: 0.032, delay: d * 0.12, endFreq: base * 2.55, wet: 0.4 });
      this._noise(d * 0.5, { filterType: 'bandpass', freq: 2200, endFreq: 4200, q: 6.5, gain: 0.1, delay: d * 0.1 });
    }
  }

  playHit(damageType = 'slash', color = 'w') {
    this.unlock();
    const heavy = ['crush', 'sovereign', 'shockwave', 'impact_slash', 'charge'].includes(damageType);
    this._tone(heavy ? 88 : 155, heavy ? 0.26 : 0.14, { type: 'sine', gain: heavy ? 0.34 : 0.22, endFreq: 32, wet: 0.35 });
    this._noise(0.11, { filterType: 'highpass', freq: heavy ? 1000 : 1900, gain: heavy ? 0.3 : 0.24, wet: 0.25 });
    if (damageType === 'slash' || damageType === 'pierce' || damageType === 'arcane_slash' || damageType === 'radiant_slash') {
      // Crisp metallic steel clang
      this._tone(1680, 0.18, { type: 'triangle', gain: 0.075, endFreq: 980, wet: 0.4 });
      this._tone(2740, 0.14, { type: 'sine', gain: 0.04, endFreq: 1840, wet: 0.35 });
    } else if (damageType === 'forge') {
      // Resonant anvil ring
      this._tone(1046.5, 0.6, { type: 'triangle', gain: 0.12, wet: 0.6, jitter: 0 });
      this._tone(1568, 0.48, { type: 'sine', gain: 0.07, wet: 0.55, jitter: 0 });
    } else if (damageType === 'arcane' || damageType === 'sovereign') {
      this._celesta(color === 'w' ? 1318.5 : 233.08, 0.7, { gain: 0.08, dest: this.sfxGain });
    }
  }

  playAttack(pieceType, attackStyle, color) {
    this.unlock();
    if (this.profile === 'classic' || attackStyle === 'classic_tap') {
      this._woodClick(0.3, 150);
      return;
    }
    if (attackStyle === 'western_colt') {
      // Deep Colt Peacemaker canyon gunshot + rolling desert echo + western guitar chord sting
      this._noise(0.28, { filterType: 'lowpass', freq: 2600, endFreq: 240, gain: 0.42, wet: 0.65 });
      this._tone(165, 0.24, { type: 'sine', gain: 0.4, endFreq: 34, wet: 0.55 });
      this._noise(0.18, { filterType: 'bandpass', freq: 1100, endFreq: 380, q: 1.4, gain: 0.16, delay: 0.16, wet: 0.7 });
      this._guitarPluck(color === 'w' ? 293.66 : 146.83, 1.15, { gain: 0.09, delay: 0.08, dest: this.sfxGain, wet: 0.55 });
      return;
    }
    if (attackStyle === 'western_lasso') {
      // Crisp single fan-fire revolver crack (called 3x in rapid sequence!)
      this._noise(0.14, { filterType: 'bandpass', freq: 2400, endFreq: 420, q: 1.2, gain: 0.34, wet: 0.45 });
      this._tone(210, 0.13, { type: 'sine', gain: 0.28, endFreq: 48, wet: 0.4 });
      return;
    }
    if (attackStyle === 'western_mustang') {
      // Seismic double-hoof desert stomp + dusty shockwave rumble
      this._tone(115, 0.44, { type: 'sine', gain: 0.44, endFreq: 26, wet: 0.5 });
      this._noise(0.38, { filterType: 'lowpass', freq: 720, endFreq: 110, gain: 0.38, wet: 0.5 });
      this._tone(180, 0.16, { type: 'triangle', gain: 0.22, delay: 0.04, endFreq: 44, wet: 0.35 });
      return;
    }
    if (attackStyle === 'western_cannon') {
      // Heavy frontier fort bronze cannon boom + fiery blast echo
      this._tone(88, 0.62, { type: 'sine', gain: 0.48, endFreq: 22, wet: 0.65 });
      this._noise(0.55, { filterType: 'lowpass', freq: 950, endFreq: 95, gain: 0.42, wet: 0.65 });
      this._noise(0.28, { filterType: 'bandpass', freq: 1650, endFreq: 380, q: 1.0, gain: 0.2, delay: 0.06, wet: 0.5 });
      return;
    }
    if (attackStyle === 'western_winchester') {
      // Sharp Winchester rifle crack + classic Spaghetti Western canyon ricochet ("piiuuu!")
      this._noise(0.2, { filterType: 'highpass', freq: 950, gain: 0.36, wet: 0.55 });
      this._tone(240, 0.16, { type: 'sine', gain: 0.34, endFreq: 46, wet: 0.45 });
      this._tone(2650, 0.34, { type: 'sine', gain: 0.12, delay: 0.06, endFreq: 680, wet: 0.65 });
      this._tone(1980, 0.26, { type: 'triangle', gain: 0.06, delay: 0.08, endFreq: 520, wet: 0.6 });
      return;
    }
    if (attackStyle === 'western_dynamite') {
      // Punchy compact dynamite bang + tumbling sandstone gravel
      this._tone(125, 0.36, { type: 'sine', gain: 0.42, endFreq: 30, wet: 0.5 });
      this._noise(0.34, { filterType: 'lowpass', freq: 1800, endFreq: 160, gain: 0.38, wet: 0.5 });
      this._noise(0.18, { filterType: 'bandpass', freq: 2900, endFreq: 1200, q: 1.6, gain: 0.16, delay: 0.12, wet: 0.35 });
      return;
    }
    if (attackStyle === 'western_duel') {
      // Punchy Spaghetti Western duel impact: crisp whip-crack + weighty bone/iron strike + acoustic guitar sting!
      this._noise(0.11, { filterType: 'bandpass', freq: 2600, endFreq: 720, q: 1.8, gain: 0.28, wet: 0.35 });
      this._tone(118, 0.28, { type: 'sine', gain: 0.32, endFreq: 34, wet: 0.35 });
      this._guitarPluck(color === 'w' ? 293.66 : 146.83, 1.0, { gain: 0.095, delay: 0.04, dest: this.sfxGain, wet: 0.5 });
      this._guitarPluck(color === 'w' ? 440.0 : 220.0, 0.85, { gain: 0.065, delay: 0.09, dest: this.sfxGain, wet: 0.5 });
      return;
    }
    if (attackStyle === 'pan_bonk') {
      // Samwise's iconic cast-iron frying pan clang!
      this._noise(0.08, { filterType: 'bandpass', freq: 2200, q: 2.0, gain: 0.22 });
      this._tone(415, 0.36, { type: 'triangle', gain: 0.22, endFreq: 392, wet: 0.45, jitter: 0 });
      this._tone(865, 0.3, { type: 'sine', gain: 0.14, wet: 0.45, jitter: 0 });
      this._tone(1490, 0.24, { type: 'triangle', gain: 0.1, wet: 0.4, jitter: 0 });
      this._tone(2310, 0.16, { type: 'sine', gain: 0.06, wet: 0.35, jitter: 0 });
    } else if (attackStyle === 'wraith_slash') {
      // Witch-king / Mouth of Sauron spectral screech + dark blade sweep
      this._noise(0.42, { filterType: 'bandpass', freq: 1850, endFreq: 520, q: 5.2, gain: 0.24, wet: 0.55 });
      this._tone(196, 0.4, { type: 'sawtooth', gain: 0.12, endFreq: 68, wet: 0.5 });
      this._horn(98, 0.48, { gain: 0.12, attack: 0.02, dest: this.sfxGain });
    } else if (attackStyle === 'dual_slash' || attackStyle === 'spear_thrust' || attackStyle === 'cleaver_chop') {
      this._noise(0.15, { filterType: 'bandpass', freq: 2400, endFreq: 680, q: 1.5, gain: 0.24, wet: 0.25 });
      this._tone(color === 'w' ? 1240 : 680, 0.11, { type: 'triangle', gain: 0.09, endFreq: 320 });
    } else if (attackStyle === 'horse_cleave' || attackStyle === 'warg_pounce') {
      this._noise(0.28, { filterType: 'bandpass', freq: 1100, endFreq: 260, q: 1.0, gain: 0.32, wet: 0.35 });
      this._tone(attackStyle === 'warg_pounce' ? 130 : 520, 0.24, { type: 'sawtooth', gain: 0.09, endFreq: 78 });
    } else if (attackStyle === 'beam_cast' || attackStyle === 'staff_pulse') {
      if (color === 'w') {
        // Expelliarmus / Stupefy bright crackling golden bolt
        this._tone(880, 0.38, { type: 'sawtooth', gain: 0.11, endFreq: 220, wet: 0.55 });
        this._tone(1760, 0.32, { type: 'sine', gain: 0.09, endFreq: 660, wet: 0.6 });
        this._noise(0.32, { filterType: 'bandpass', freq: 3200, endFreq: 520, q: 2.0, gain: 0.24, wet: 0.45 });
      } else {
        // Avada Kedavra ominous emerald thunder-whip + sub drop
        this._tone(240, 0.48, { type: 'sawtooth', gain: 0.16, endFreq: 42, wet: 0.6 });
        this._tone(620, 0.22, { type: 'square', gain: 0.07, endFreq: 95, wet: 0.4 });
        this._noise(0.38, { filterType: 'bandpass', freq: 2100, endFreq: 260, q: 2.8, gain: 0.3, wet: 0.5 });
      }
    } else if (attackStyle === 'ring_pulse') {
      // Celebrimbor golden hammer strike + harmonic ring wave
      this.playHit('forge', color);
      this._tone(587.33, 0.7, { type: 'sine', gain: 0.14, endFreq: 293.66, wet: 0.65 });
      this._tone(880, 0.6, { type: 'triangle', gain: 0.08, delay: 0.05, wet: 0.65 });
    } else if (attackStyle === 'lava_fissure') {
      // Grinding earth-crack + erupting magma pillar
      this._noise(0.55, { filterType: 'lowpass', freq: 620, endFreq: 140, gain: 0.34, wet: 0.5 });
      this._tone(92, 0.52, { type: 'sawtooth', gain: 0.12, endFreq: 38, wet: 0.45 });
    } else if (attackStyle === 'beacon_beam') {
      this._noise(0.48, { filterType: 'bandpass', freq: color === 'w' ? 1600 : 720, endFreq: 280, q: 1.4, gain: 0.3, wet: 0.55 });
      this._horn(color === 'w' ? 369.99 : 92.5, 0.65, { gain: 0.14, attack: 0.04, dest: this.sfxGain });
    } else if (attackStyle === 'arcane_slash' || attackStyle === 'starlight_spin' || attackStyle === 'ash_slash') {
      this._noise(0.32, { filterType: 'bandpass', freq: 2100, endFreq: 420, q: 1.5, gain: 0.28, wet: 0.45 });
      this._tone(color === 'w' ? 987.77 : 311.13, 0.3, { type: 'triangle', gain: 0.12, endFreq: color === 'w' ? 493.88 : 116.5, wet: 0.5 });
    } else {
      // Sovereign slam / Sauron mace slam / Hagrid umbrella boom
      this._tone(110, 0.58, { type: 'sine', gain: 0.38, endFreq: 28, wet: 0.55 });
      this._noise(0.44, { filterType: 'lowpass', freq: 560, endFreq: 95, gain: 0.34, wet: 0.45 });
      this._horn(color === 'w' ? 293.66 : 73.42, 0.55, { gain: 0.14, attack: 0.02, dest: this.sfxGain });
    }
  }

  playDestruction(damageType, victimType, attackerColor, victimColor) {
    this.unlock();
    if (this.profile === 'classic') {
      this._woodClick(0.26, 130);
      return;
    }
    const weight = victimType === 'p' ? 0.72 : victimType === 'r' || victimType === 'q' ? 1.3 : 1.0;

    // Layer 1: Impact crack
    this._tone(105 / Math.sqrt(weight), 0.28 * weight, { type: 'sine', gain: 0.3 * Math.min(1.25, weight), endFreq: 30, wet: 0.4 });
    this._noise(0.13, { filterType: 'highpass', freq: 1400, gain: 0.26, wet: 0.3 });

    // Layer 2: Material crunch (marble/stone vs forged iron)
    const isIron = (this.profile === 'epic-forge' || this.profile === 'fellowship') && victimColor === 'b';
    this._noise(0.32 * weight, {
      filterType: 'bandpass',
      freq: isIron ? 980 : 660,
      endFreq: isIron ? 320 : 190,
      q: isIron ? 2.4 : 1.0,
      gain: 0.32 * Math.min(1.2, weight),
      delay: 0.04,
      wet: 0.4,
    });
    if (isIron) {
      this._tone(440, 0.32, { type: 'square', gain: 0.055, delay: 0.04, endFreq: 165, wet: 0.35 });
    }

    // Layer 3: Tumbling debris pebbles/shards (180ms - 1350ms)
    const pebbleCount = victimType === 'p' ? 7 : victimType === 'r' ? 14 : 10;
    for (let i = 0; i < pebbleCount; i++) {
      const d = 0.18 + i * (0.08 + Math.random() * 0.045);
      const decay = 1 - i / (pebbleCount + 1);
      this._noise(0.06, {
        filterType: 'bandpass',
        freq: (isIron ? 1700 : 1150) + Math.random() * 1450,
        q: isIron ? 4.5 : 2.8,
        gain: 0.11 * decay,
        delay: d,
        wet: 0.3,
      });
    }

    // Theme-tuned arcane / starlight / ember tail
    if (['arcane', 'arcane_slash', 'forge', 'radiant_slash', 'beacon', 'shockwave', 'sovereign'].includes(damageType)) {
      const notes = attackerColor === 'w' ? [880, 1174.66, 1568] : [220, 261.63, 155.56];
      notes.forEach((f, idx) => {
        if (this.profile === 'magical') {
          this._celesta(f, 0.65, { gain: 0.05, delay: 0.08 + idx * 0.07, dest: this.sfxGain });
        } else {
          this._tone(f, 0.45, { type: 'sine', gain: 0.05, delay: 0.08 + idx * 0.07, wet: 0.55 });
        }
      });
    }
  }

  playCheck(byColor) {
    this.unlock();
    if (this.profile === 'classic') {
      this._woodClick(0.24, 280);
      setTimeout(() => this._woodClick(0.24, 340), 90);
      return;
    }
    if (this.profile === 'magical') {
      this._celesta(byColor === 'w' ? 880 : 415.3, 1.1, { gain: 0.11, dest: this.sfxGain });
      this._horn(byColor === 'w' ? 293.66 : 155.56, 0.85, { gain: 0.12, attack: 0.03, dest: this.sfxGain });
    } else {
      const base = byColor === 'w' ? 246.94 : 110;
      this._horn(base, 1.0, { gain: 0.16, attack: 0.05, dest: this.sfxGain });
      this._horn(base * 1.5, 0.95, { gain: 0.12, attack: 0.08, dest: this.sfxGain });
      this._tone(62, 0.45, { type: 'sine', gain: 0.25, endFreq: 34, wet: 0.4 });
    }
  }

  playCastle(color) {
    this.unlock();
    if (this.profile === 'classic') {
      this._woodClick(0.22, 180);
      setTimeout(() => this._woodClick(0.22, 210), 110);
      return;
    }
    this._noise(0.5, { filterType: 'lowpass', freq: 380, endFreq: 210, gain: 0.24, wet: 0.35 });
    this._celesta(color === 'w' ? 659.25 : 329.63, 0.9, { gain: 0.08, delay: 0.08, dest: this.sfxGain });
    this._tone(68, 0.24, { type: 'triangle', gain: 0.24, delay: 0.44, endFreq: 40, wet: 0.35 });
  }

  playPromotion(color) {
    this.unlock();
    const chord = color === 'w' ? [440, 554.37, 659.25, 880] : [220, 261.63, 329.63, 440];
    chord.forEach((f, i) => {
      if (this.profile === 'magical') {
        this._celesta(f * 1.5, 1.2, { gain: 0.09, delay: i * 0.09, dest: this.sfxGain });
      } else {
        this._horn(f, 1.1, { gain: 0.1, delay: i * 0.09, dest: this.sfxGain });
      }
    });
    if (this.profile === 'epic-forge') {
      this._tone(1046.5, 0.5, { type: 'triangle', gain: 0.08, delay: 0.12, wet: 0.55 });
    }
  }

  playLessonSuccess() {
    this.unlock();
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this._celesta(f, 1.1, { gain: 0.1, delay: i * 0.08, dest: this.sfxGain });
    });
  }

  playGameOver(result) {
    this.unlock();
    if (this.profile === 'magical') {
      const chord = result === 'win' ? [293.66, 369.99, 440, 587.33, 739.99] : [293.66, 349.23, 440, 587.33];
      chord.forEach((f, i) => this._celesta(f, 2.0, { gain: 0.09, delay: i * 0.14, dest: this.sfxGain }));
      this._horn(result === 'win' ? 293.66 : 146.83, 2.2, { gain: 0.12, delay: 0.2, dest: this.sfxGain });
    } else {
      const chord = result === 'win' ? [185, 246.94, 369.99] : [123.47, 146.83, 185];
      chord.forEach((f, i) => this._horn(f, 2.4, { gain: 0.12, delay: i * 0.16, dest: this.sfxGain }));
      this._choirNote(result === 'win' ? 493.88 : 246.94, 3.0, { gain: 0.05, delay: 0.3, dest: this.sfxGain });
    }
  }
}
