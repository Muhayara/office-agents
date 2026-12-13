import type { Pt } from '@office/world';

const samples = ['marble', 'carpet', 'gravel', 'espresso', 'water', 'server'] as const;
export type Sound = typeof samples[number] | 'door' | 'lift' | 'granted' | 'denied' | 'meeting' | 'notice' | 'typing';
export type Emitter = { id: string; sound: Sound; point: Pt; gain: number; range?: number };
type Listener = { point: Pt; right: Pt; blocked: (from: Pt, to: Pt) => boolean };
type Voice = {
  source: AudioBufferSourceNode; filter: BiquadFilterNode; level: GainNode;
  pan: StereoPannerNode; sound: Sound; emitter?: Emitter; loop: boolean;
};

const MAX_SOURCES = 8;

export class OfficeAudio {
  private context?: AudioContext;
  private master?: GainNode;
  private buffers = new Map<Sound, AudioBuffer>();
  private voices = new Map<string, Voice>();
  private loading?: AbortController;
  private listener?: Listener;
  private volume = 0.65;
  private serial = 0;
  private enabled = false;

  get playing() { return this.enabled && this.context?.state === 'running'; }

  async enable() {
    const ctx = this.context ??= new AudioContext();
    if (!this.master) {
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(ctx.destination);
    }
    await ctx.resume();
    if (ctx !== this.context) return false;
    this.enabled = true;
    this.setVolume(this.volume);
    if (!this.loading && samples.some(name => !this.buffers.has(name))) {
      const controller = this.loading = new AbortController();
      void Promise.allSettled(samples.map(async name => {
        if (this.buffers.has(name)) return;
        const response = await fetch(`${import.meta.env.BASE_URL}audio/${name}.ogg`, { signal: controller.signal });
        if (!response.ok) throw new Error(`Audio ${name}: HTTP ${response.status}`);
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        if (ctx === this.context) this.buffers.set(name, buffer);
      })).then(() => { if (this.loading === controller) this.loading = undefined; });
    }
    return true;
  }

  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.context && this.master) this.master.gain.setTargetAtTime(
      this.enabled ? this.volume : 0, this.context.currentTime, 0.025);
  }

  mute() {
    this.enabled = false;
    this.setVolume(this.volume);
    this.clear();
  }

  clear() {
    for (const [id, voice] of this.voices) this.stop(id, voice);
    this.listener = undefined;
  }

  dispose() {
    this.mute();
    this.loading?.abort();
    this.loading = undefined;
    this.buffers.clear();
    void this.context?.close().catch(() => {});
    this.context = undefined;
    this.master = undefined;
  }

  setListener(listener?: Listener) {
    this.listener = listener;
    if (!listener) for (const [id, voice] of this.voices) {
      if (voice.emitter) this.stop(id, voice);
    }
  }

  private distance({ point }: Emitter) {
    const listener = this.listener;
    return listener ? Math.hypot(point.x - listener.point.x, point.z - listener.point.z) : Infinity;
  }

  private mix(voice: Voice, immediate = false) {
    const { emitter } = voice;
    const listener = this.listener;
    if (!emitter || !listener || !this.context) return;
    const distance = this.distance(emitter);
    const range = emitter.range ?? 10;
    const occluded = listener.blocked(listener.point, emitter.point);
    const level = emitter.gain * Math.max(0, 1 - distance / range) ** 2 * (occluded ? 0.42 : 1);
    const pan = Math.max(-1, Math.min(1, ((emitter.point.x - listener.point.x) * listener.right.x
      + (emitter.point.z - listener.point.z) * listener.right.z) / Math.max(1, distance)));
    const now = this.context.currentTime;
    for (const [param, value] of [[voice.level.gain, level], [voice.filter.frequency, occluded ? 650 : 9500],
      [voice.pan.pan, pan]] as const) {
      if (immediate) param.setValueAtTime(value, now);
      else param.setTargetAtTime(value, now, 0.065);
    }
  }

  play(sound: Sound, gain: number, point?: Pt) {
    const id = `event:${++this.serial}`;
    const emitter = point ? { id, sound, gain, point } : undefined;
    if (!this.playing || (emitter && this.distance(emitter) >= 10) || !this.buffer(sound)) return;
    if (this.voices.size >= MAX_SOURCES) {
      const loop = [...this.voices].reverse().find(([, voice]) => voice.loop);
      if (loop) this.stop(...loop);
    }
    this.start(id, sound, gain, false, emitter);
  }

  syncLoops(emitters: Emitter[]) {
    if (!this.playing) return;
    const capacity = MAX_SOURCES - [...this.voices.values()].filter(voice => !voice.loop).length;
    const selected = emitters.filter(e => this.distance(e) < (e.range ?? 10) && this.buffer(e.sound))
      .sort((a, b) => this.distance(a) - this.distance(b)).slice(0, capacity);
    const ids = new Set(selected.map(e => e.id));
    for (const [id, voice] of this.voices) {
      if (voice.loop && !ids.has(id)) this.stop(id, voice);
      else if (voice.emitter && this.distance(voice.emitter) >= (voice.emitter.range ?? 10)) this.stop(id, voice);
      else if (!voice.loop) this.mix(voice);
    }
    for (const emitter of selected) {
      const voice = this.voices.get(emitter.id);
      if (voice) {
        voice.emitter = emitter;
        this.mix(voice);
      } else this.start(emitter.id, emitter.sound, emitter.gain, true, emitter);
    }
  }

  debug() {
    return [...this.voices.entries()].map(([id, voice]) => ({
      id, sound: voice.sound, cutoff: voice.filter.frequency.value, gain: voice.level.gain.value,
    }));
  }

  private start(id: string, sound: Sound, gain: number, loop: boolean, emitter?: Emitter) {
    const ctx = this.context;
    if (!ctx || !this.master || this.voices.size >= MAX_SOURCES) return;
    const buffer = this.buffer(sound);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 9500;
    const level = ctx.createGain();
    level.gain.value = gain;
    const pan = ctx.createStereoPanner();
    source.connect(filter).connect(level).connect(pan).connect(this.master);
    const voice = { source, filter, level, pan, sound, emitter, loop };
    this.voices.set(id, voice);
    this.mix(voice, true);
    source.onended = () => this.disconnect(id, voice);
    source.start();
  }

  private stop(id: string, voice: Voice) {
    voice.source.stop();
    this.disconnect(id, voice);
  }

  private disconnect(id: string, voice: Voice) {
    voice.source.onended = null;
    for (const node of [voice.source, voice.filter, voice.level, voice.pan]) node.disconnect();
    if (this.voices.get(id) === voice) this.voices.delete(id);
  }

  private buffer(sound: Sound) {
    const cached = this.buffers.get(sound);
    if (cached || !this.context || samples.some(name => name === sound)) return cached;
    const duration = sound === 'typing' ? 1.4 : sound === 'door' ? 0.55 : 0.65;
    const sampleRate = 22050;
    const buffer = this.context.createBuffer(1, Math.floor(duration * sampleRate), sampleRate);
    const data = buffer.getChannelData(0);
    const notes = sound === 'lift' ? [660, 880] : sound === 'meeting' ? [523, 659, 784]
      : sound === 'notice' ? [740, 988] : [sound === 'granted' ? 880 : 220];
    let filtered = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / sampleRate;
      filtered += ((Math.random() * 2 - 1) - filtered) * 0.22;
      const pulse = Math.max(0, Math.sin(Math.PI * t / duration));
      if (sound === 'door') data[i] = pulse * (filtered * 0.8 + Math.sin(t * 450) * 0.10);
      else if (sound === 'typing') data[i] = filtered * Math.exp(-120 * ((t + 0.02) % 0.14)) * pulse;
      else data[i] = notes.reduce((sum, hz, index) => {
        const elapsed = t - index * 0.12;
        if (elapsed < 0) return sum;
        const decay = sound === 'granted' || sound === 'denied' ? 28 : 9;
        return sum + Math.sin(2 * Math.PI * hz * elapsed) * Math.min(1, elapsed * 140) * Math.exp(-decay * elapsed) * 0.35;
      }, 0);
    }
    this.buffers.set(sound, buffer);
    return buffer;
  }
}
