import { useCallback, useEffect, useRef, useState } from 'react';

export type BellToneId =
  | 'modern'
  | 'kantor'
  | 'marimba'
  | 'cocomelon'
  | 'klasik'
  | 'sirine'
  | 'klakson'
  | 'rapid';

export const BELL_TONE_OPTIONS: Array<{ id: BellToneId; label: string }> = [
  { id: 'modern', label: 'Nada Dering HP Modern' },
  { id: 'kantor', label: 'Telepon Kantor Digital' },
  { id: 'marimba', label: 'Nada Panggilan Marimba' },
  { id: 'cocomelon', label: 'Nada Ceria Cocomelon' },
  { id: 'klasik', label: 'Telepon Klasik (Kring-Kring)' },
  { id: 'sirine', label: 'Sirine Darurat Menggelegar' },
  { id: 'klakson', label: 'Klakson & Bel Besi Brutal' },
  { id: 'rapid', label: 'Alarm Beruntun Cepat' },
];

const VALID_BELL_TONES = new Set<string>(BELL_TONE_OPTIONS.map((o) => o.id));
const BELL_STORAGE_KEY = 'aqila_bell_tone';

export function getSelectedBellTone(): BellToneId {
  try {
    const saved = window.localStorage.getItem(BELL_STORAGE_KEY);
    if (saved && VALID_BELL_TONES.has(saved)) {
      return saved as BellToneId;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'modern';
}

export function setSelectedBellTone(tone: BellToneId): void {
  try {
    window.localStorage.setItem(BELL_STORAGE_KEY, tone);
  } catch {
    // Ignore storage access errors
  }
}

function getOrCreateAudioContext(
  ref: React.MutableRefObject<AudioContext | null>,
): AudioContext | null {
  try {
    if (!ref.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        ref.current = new AudioCtx();
      }
    }
    return ref.current;
  } catch {
    return null;
  }
}

function createMasterBus(ctx: AudioContext, now: number): GainNode {
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-16, now);
  compressor.knee.setValueAtTime(8, now);
  compressor.ratio.setValueAtTime(12, now);
  compressor.attack.setValueAtTime(0.001, now);
  compressor.release.setValueAtTime(0.1, now);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.95, now);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);
  return compressor as unknown as GainNode;
}

function playMelodicNotes(
  ctx: AudioContext,
  bus: AudioNode,
  now: number,
  notes: Array<{ freq: number; start: number; decay: number; peak?: number }>,
  wave: OscillatorType = 'sine',
  overtoneMix = 0.28,
): void {
  for (const note of notes) {
    const t0 = now + note.start;
    const peak = note.peak ?? 0.85;

    const partials = [
      { mult: 1.0, amp: peak, decay: note.decay, type: wave },
      { mult: 2.0, amp: peak * overtoneMix, decay: note.decay * 0.6, type: 'sine' as OscillatorType },
      { mult: 3.0, amp: peak * 0.1, decay: Math.min(0.12, note.decay * 0.4), type: 'sine' as OscillatorType },
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(note.freq * p.mult, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.001, p.amp), t0 + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + p.decay);

      osc.connect(gain);
      gain.connect(bus);
      osc.start(t0);
      osc.stop(t0 + p.decay + 0.03);
    }
  }
}

function playModernPhoneRing(ctx: AudioContext, bus: AudioNode, now: number): void {
  // Crisp smartphone incoming-call melody (bright polyphonic chord arpeggio)
  playMelodicNotes(
    ctx,
    bus,
    now,
    [
      { freq: 659.25, start: 0.0, decay: 0.28, peak: 0.72 }, // E5
      { freq: 830.61, start: 0.13, decay: 0.28, peak: 0.76 }, // G#5
      { freq: 987.77, start: 0.26, decay: 0.3, peak: 0.82 }, // B5
      { freq: 1318.51, start: 0.39, decay: 0.45, peak: 0.9 }, // E6
      { freq: 987.77, start: 0.62, decay: 0.26, peak: 0.75 }, // B5
      { freq: 1318.51, start: 0.78, decay: 0.65, peak: 0.92 }, // E6
    ],
    'triangle',
    0.25,
  );
}

function playOfficePhoneRing(ctx: AudioContext, bus: AudioNode, now: number): void {
  // Crisp digital office desk-phone warble ("tu-li-tu-li-tu-li")
  const notes: Array<{ freq: number; start: number; decay: number; peak: number }> = [];
  const pattern = [1046.5, 1396.91]; // C6 <-> F6
  for (let i = 0; i < 10; i++) {
    notes.push({
      freq: pattern[i % 2],
      start: i * 0.075,
      decay: 0.095,
      peak: 0.78,
    });
  }
  // Brief pause then second short cadence
  for (let i = 0; i < 6; i++) {
    notes.push({
      freq: pattern[i % 2],
      start: 0.95 + i * 0.075,
      decay: 0.095,
      peak: 0.78,
    });
  }
  playMelodicNotes(ctx, bus, now, notes, 'sine', 0.2);
}

function playMarimbaPhoneRing(ctx: AudioContext, bus: AudioNode, now: number): void {
  // Warm smartphone marimba call ringtone
  playMelodicNotes(
    ctx,
    bus,
    now,
    [
      { freq: 523.25, start: 0.0, decay: 0.24, peak: 0.85 }, // C5
      { freq: 659.25, start: 0.14, decay: 0.24, peak: 0.85 }, // E5
      { freq: 783.99, start: 0.28, decay: 0.24, peak: 0.88 }, // G5
      { freq: 1046.5, start: 0.42, decay: 0.36, peak: 0.92 }, // C6
      { freq: 783.99, start: 0.64, decay: 0.24, peak: 0.82 }, // G5
      { freq: 880.0, start: 0.78, decay: 0.26, peak: 0.84 }, // A5
      { freq: 1046.5, start: 0.94, decay: 0.52, peak: 0.92 }, // C6
    ],
    'sine',
    0.16,
  );
}

function playClassicTelephoneRing(ctx: AudioContext, bus: AudioNode, now: number): void {
  const bursts = [
    { start: 0.0, duration: 0.62 },
    { start: 0.82, duration: 0.62 },
  ];
  const carriers = [
    { freq: 523.25, level: 0.22 },
    { freq: 1396.91, level: 0.48 },
    { freq: 1760.0, level: 0.42 },
    { freq: 2349.32, level: 0.16 },
  ];

  for (const burst of bursts) {
    const t0 = now + burst.start;
    const tEnd = t0 + burst.duration;

    const envGain = ctx.createGain();
    envGain.gain.setValueAtTime(0.0001, t0);
    envGain.gain.exponentialRampToValueAtTime(1.0, t0 + 0.012);
    envGain.gain.setValueAtTime(1.0, tEnd - 0.025);
    envGain.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    envGain.connect(bus);

    const tremoloGain = ctx.createGain();
    tremoloGain.gain.setValueAtTime(0.55, t0);
    tremoloGain.connect(envGain);

    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(20, t0);
    lfoDepth.gain.setValueAtTime(0.42, t0);
    lfo.connect(lfoDepth);
    lfoDepth.connect(tremoloGain.gain);
    lfo.start(t0);
    lfo.stop(tEnd + 0.02);

    for (const c of carriers) {
      const osc = ctx.createOscillator();
      const toneGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(c.freq, t0);
      toneGain.gain.setValueAtTime(c.level, t0);

      osc.connect(toneGain);
      toneGain.connect(tremoloGain);
      osc.start(t0);
      osc.stop(tEnd + 0.02);
    }
  }
}

function playCocomelonJingle(ctx: AudioContext, bus: AudioNode, now: number): void {
  // Playful bright xylophone/marimba intro jingle inspired by cheerful nursery chime
  playMelodicNotes(
    ctx,
    bus,
    now,
    [
      { freq: 783.99, start: 0.0, decay: 0.18, peak: 0.8 }, // G5
      { freq: 659.25, start: 0.14, decay: 0.18, peak: 0.8 }, // E5
      { freq: 523.25, start: 0.28, decay: 0.18, peak: 0.82 }, // C5
      { freq: 587.33, start: 0.42, decay: 0.18, peak: 0.82 }, // D5
      { freq: 659.25, start: 0.56, decay: 0.18, peak: 0.84 }, // E5
      { freq: 783.99, start: 0.7, decay: 0.22, peak: 0.86 }, // G5
      { freq: 1046.5, start: 0.94, decay: 0.18, peak: 0.9 }, // C6
      { freq: 1046.5, start: 1.08, decay: 0.18, peak: 0.9 }, // C6
      { freq: 880.0, start: 1.22, decay: 0.2, peak: 0.88 }, // A5
      { freq: 783.99, start: 1.36, decay: 0.22, peak: 0.88 }, // G5
      { freq: 1046.5, start: 1.54, decay: 0.55, peak: 0.94 }, // C6!
    ],
    'sine',
    0.26,
  );
}

function createOverdriveBus(ctx: AudioContext, now: number): AudioNode {
  // Heavy soft-clipping saturator + presence boost + brickwall limiter for maximum startling loudness
  const shaper = ctx.createWaveShaper();
  const samples = 1024;
  const curve = new Float32Array(samples);
  const drive = 4.2;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive);
  }
  shaper.curve = curve;
  shaper.oversample = '4x';

  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.setValueAtTime(2200, now);
  presence.Q.setValueAtTime(0.9, now);
  presence.gain.setValueAtTime(7, now);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.setValueAtTime(-8, now);
  limiter.knee.setValueAtTime(2, now);
  limiter.ratio.setValueAtTime(20, now);
  limiter.attack.setValueAtTime(0.001, now);
  limiter.release.setValueAtTime(0.06, now);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(1.0, now);

  shaper.connect(presence);
  presence.connect(limiter);
  limiter.connect(masterGain);
  masterGain.connect(ctx.destination);
  return shaper;
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function playImpactBoom(
  ctx: AudioContext,
  bus: AudioNode,
  startTime: number,
  noiseBuffer: AudioBuffer,
  level = 1.0,
): void {
  // Shocking sub-bass punch
  const sub = ctx.createOscillator();
  const subGain = ctx.createGain();
  sub.type = 'sawtooth';
  sub.frequency.setValueAtTime(150, startTime);
  sub.frequency.exponentialRampToValueAtTime(42, startTime + 0.34);
  subGain.gain.setValueAtTime(0.0001, startTime);
  subGain.gain.linearRampToValueAtTime(0.95 * level, startTime + 0.004);
  subGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.38);
  sub.connect(subGain);
  subGain.connect(bus);
  sub.start(startTime);
  sub.stop(startTime + 0.4);

  // Harsh transient crack/blast
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1800, startTime);
  filter.frequency.exponentialRampToValueAtTime(220, startTime + 0.28);
  filter.Q.setValueAtTime(0.7, startTime);
  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.0001, startTime);
  nGain.gain.linearRampToValueAtTime(0.85 * level, startTime + 0.003);
  nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.3);
  noise.connect(filter);
  filter.connect(nGain);
  nGain.connect(bus);
  noise.start(startTime);
  noise.stop(startTime + 0.32);
}

function playSirineMenggelegar(ctx: AudioContext, bus: AudioNode, now: number): void {
  const duration = 2.4;
  const noiseBuffer = createNoiseBuffer(ctx, duration);

  // Two startling low-end thunderous impact slams
  playImpactBoom(ctx, bus, now, noiseBuffer, 1.0);
  playImpactBoom(ctx, bus, now + 1.12, noiseBuffer, 0.92);

  // Layered dissonant air-raid siren sweeping aggressively up & down
  const voices: Array<{
    type: OscillatorType;
    mult: number;
    offset: number;
    level: number;
  }> = [
    { type: 'sawtooth', mult: 1.0, offset: 0, level: 0.72 },
    { type: 'square', mult: 1.06, offset: 22, level: 0.56 }, // dissonant grating twin
    { type: 'sawtooth', mult: 0.5, offset: -4, level: 0.52 }, // roaring lower octave
  ];

  const sweeps: Array<{ time: number; freq: number }> = [
    { time: 0.0, freq: 620 },
    { time: 0.36, freq: 1580 },
    { time: 0.72, freq: 560 },
    { time: 1.12, freq: 1720 },
    { time: 1.5, freq: 610 },
    { time: 1.92, freq: 1680 },
    { time: 2.34, freq: 720 },
  ];

  const masterEnv = ctx.createGain();
  masterEnv.gain.setValueAtTime(0.0001, now);
  masterEnv.gain.linearRampToValueAtTime(1.0, now + 0.008);
  masterEnv.gain.setValueAtTime(1.0, now + duration - 0.14);
  masterEnv.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  masterEnv.connect(bus);

  for (const v of voices) {
    const osc = ctx.createOscillator();
    const vGain = ctx.createGain();
    osc.type = v.type;
    vGain.gain.setValueAtTime(v.level, now);

    osc.frequency.setValueAtTime(sweeps[0].freq * v.mult + v.offset, now);
    for (let i = 1; i < sweeps.length; i++) {
      osc.frequency.linearRampToValueAtTime(
        sweeps[i].freq * v.mult + v.offset,
        now + sweeps[i].time,
      );
    }

    osc.connect(vGain);
    vGain.connect(masterEnv);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  // Noisy industrial air-hiss riding under the siren
  const hiss = ctx.createBufferSource();
  hiss.buffer = noiseBuffer;
  const hissFilter = ctx.createBiquadFilter();
  hissFilter.type = 'bandpass';
  hissFilter.frequency.setValueAtTime(1800, now);
  hissFilter.Q.setValueAtTime(1.2, now);
  const hissGain = ctx.createGain();
  hissGain.gain.setValueAtTime(0.28, now);
  hiss.connect(hissFilter);
  hissFilter.connect(hissGain);
  hissGain.connect(masterEnv);
  hiss.start(now);
  hiss.stop(now + duration + 0.03);
}

function playAirHornBlast(
  ctx: AudioContext,
  bus: AudioNode,
  startTime: number,
  duration: number,
  noiseBuffer: AudioBuffer,
): void {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(1.0, startTime + 0.005);
  env.gain.setValueAtTime(1.0, startTime + Math.max(0.02, duration - 0.04));
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  env.connect(bus);

  // Thick detuned stadium air-horn chord stack
  const chord: Array<{ freq: number; type: OscillatorType; level: number }> = [
    { freq: 220, type: 'sawtooth', level: 0.45 },
    { freq: 223.5, type: 'sawtooth', level: 0.4 },
    { freq: 277.2, type: 'square', level: 0.34 },
    { freq: 329.6, type: 'sawtooth', level: 0.38 },
    { freq: 440, type: 'sawtooth', level: 0.48 },
    { freq: 558.5, type: 'square', level: 0.32 },
  ];

  for (const c of chord) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = c.type;
    osc.frequency.setValueAtTime(c.freq * 0.96, startTime);
    osc.frequency.linearRampToValueAtTime(c.freq, startTime + 0.025);
    g.gain.setValueAtTime(c.level, startTime);
    osc.connect(g);
    g.connect(env);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  // Raw brass air blast noise
  const blast = ctx.createBufferSource();
  blast.buffer = noiseBuffer;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1200, startTime);
  bp.Q.setValueAtTime(0.6, startTime);
  const bGain = ctx.createGain();
  bGain.gain.setValueAtTime(0.32, startTime);
  blast.connect(bp);
  bp.connect(bGain);
  bGain.connect(env);
  blast.start(startTime);
  blast.stop(startTime + duration + 0.02);
}

function playKlaksonBelBrutal(ctx: AudioContext, bus: AudioNode, now: number): void {
  const noiseBuffer = createNoiseBuffer(ctx, 2.5);

  // Blast 1: instant shocking air horn + thunder boom
  playImpactBoom(ctx, bus, now, noiseBuffer, 1.0);
  playAirHornBlast(ctx, bus, now, 0.52, noiseBuffer);

  // Middle: frantic ear-splitting metallic school fire bell clatter (0.50 -> 1.50)
  const bellStart = now + 0.48;
  const bellDur = 1.02;
  const bellEnv = ctx.createGain();
  bellEnv.gain.setValueAtTime(0.0001, bellStart);
  bellEnv.gain.linearRampToValueAtTime(1.0, bellStart + 0.006);
  bellEnv.gain.setValueAtTime(1.0, bellStart + bellDur - 0.05);
  bellEnv.gain.exponentialRampToValueAtTime(0.0001, bellStart + bellDur);
  bellEnv.connect(bus);

  const clapper = ctx.createGain();
  clapper.gain.setValueAtTime(0.6, bellStart);
  clapper.connect(bellEnv);

  const lfo = ctx.createOscillator();
  const lfoDepth = ctx.createGain();
  lfo.type = 'square';
  lfo.frequency.setValueAtTime(34, bellStart);
  lfoDepth.gain.setValueAtTime(0.55, bellStart);
  lfo.connect(lfoDepth);
  lfoDepth.connect(clapper.gain);
  lfo.start(bellStart);
  lfo.stop(bellStart + bellDur + 0.02);

  const partials = [
    { freq: 1174.66, level: 0.5 },
    { freq: 1661.22, level: 0.46 },
    { freq: 2217.46, level: 0.44 },
    { freq: 2959.96, level: 0.36 },
    { freq: 3729.31, level: 0.28 },
  ];
  for (const p of partials) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(p.freq, bellStart);
    g.gain.setValueAtTime(p.level, bellStart);
    osc.connect(g);
    g.connect(clapper);
    osc.start(bellStart);
    osc.stop(bellStart + bellDur + 0.02);
  }

  // Metallic noise rattle
  const rattle = ctx.createBufferSource();
  rattle.buffer = noiseBuffer;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(2400, bellStart);
  const rGain = ctx.createGain();
  rGain.gain.setValueAtTime(0.3, bellStart);
  rattle.connect(hp);
  hp.connect(rGain);
  rGain.connect(clapper);
  rattle.start(bellStart);
  rattle.stop(bellStart + bellDur + 0.02);

  // Blast 2: double thunderous air-horn slam to finish
  playImpactBoom(ctx, bus, now + 1.48, noiseBuffer, 0.95);
  playAirHornBlast(ctx, bus, now + 1.48, 0.34, noiseBuffer);
  playImpactBoom(ctx, bus, now + 1.88, noiseBuffer, 1.0);
  playAirHornBlast(ctx, bus, now + 1.88, 0.54, noiseBuffer);
}

function playAlarmBeruntunCepat(ctx: AudioContext, bus: AudioNode, now: number): void {
  const stepSec = 0.085;
  const hitDur = 0.062;
  const totalHits = 28; // ~2.38s relentless frantic staccato alarm
  const noiseBuffer = createNoiseBuffer(ctx, 2.5);

  const pairs: Array<[number, number]> = [
    [1864.66, 1975.53], // A#6 + B6 clashing shrill buzz
    [1396.91, 1479.98], // F6 + F#6 harsh low bite
    [2217.46, 2349.32], // C#7 + D7 piercing spike
    [1567.98, 1661.22], // G6 + G#6 grating mid-high
  ];

  for (let i = 0; i < totalHits; i++) {
    const t0 = now + i * stepSec;
    const [f1, f2] = pairs[i % pairs.length];
    const isAccent = i % 4 === 0;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(isAccent ? 1.0 : 0.88, t0 + 0.003);
    env.gain.setValueAtTime(isAccent ? 1.0 : 0.82, t0 + hitDur - 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + hitDur);
    env.connect(bus);

    // Dual dissonant square + sawtooth staccato beepers
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'square';
    o1.frequency.setValueAtTime(f1, t0);
    g1.gain.setValueAtTime(0.62, t0);
    o1.connect(g1);
    g1.connect(env);
    o1.start(t0);
    o1.stop(t0 + hitDur + 0.01);

    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'sawtooth';
    o2.frequency.setValueAtTime(f2, t0);
    g2.gain.setValueAtTime(0.54, t0);
    o2.connect(g2);
    g2.connect(env);
    o2.start(t0);
    o2.stop(t0 + hitDur + 0.01);

    // Crisp noisy metallic click transient on every hit
    const click = ctx.createBufferSource();
    click.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isAccent ? 3200 : 2500, t0);
    bp.Q.setValueAtTime(1.1, t0);
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(isAccent ? 0.52 : 0.34, t0);
    click.connect(bp);
    bp.connect(cGain);
    cGain.connect(env);
    click.start(t0);
    click.stop(t0 + Math.min(0.03, hitDur));

    // Punchy low thump on every 4th beat so the rhythm hits hard
    if (isAccent) {
      const thump = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      thump.type = 'sawtooth';
      thump.frequency.setValueAtTime(220, t0);
      thump.frequency.exponentialRampToValueAtTime(68, t0 + 0.07);
      thumpGain.gain.setValueAtTime(0.0001, t0);
      thumpGain.gain.linearRampToValueAtTime(0.85, t0 + 0.003);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.075);
      thump.connect(thumpGain);
      thumpGain.connect(bus);
      thump.start(t0);
      thump.stop(t0 + 0.085);
    }
  }
}

export function playLoudSessionBell(ctx: AudioContext, tone?: BellToneId): void {
  const now = ctx.currentTime;
  const activeTone = tone ?? getSelectedBellTone();

  if (activeTone === 'sirine') {
    const bus = createOverdriveBus(ctx, now);
    playSirineMenggelegar(ctx, bus, now);
    return;
  }

  if (activeTone === 'klakson') {
    const bus = createOverdriveBus(ctx, now);
    playKlaksonBelBrutal(ctx, bus, now);
    return;
  }

  if (activeTone === 'rapid') {
    const bus = createOverdriveBus(ctx, now);
    playAlarmBeruntunCepat(ctx, bus, now);
    return;
  }

  const bus = createMasterBus(ctx, now);

  switch (activeTone) {
    case 'kantor':
      playOfficePhoneRing(ctx, bus, now);
      break;
    case 'marimba':
      playMarimbaPhoneRing(ctx, bus, now);
      break;
    case 'cocomelon':
      playCocomelonJingle(ctx, bus, now);
      break;
    case 'klasik':
      playClassicTelephoneRing(ctx, bus, now);
      break;
    case 'modern':
    default:
      playModernPhoneRing(ctx, bus, now);
      break;
  }
}

export function useSessionAlarm(active: boolean) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<number | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const unlockAudio = useCallback(async () => {
    const ctx = getOrCreateAudioContext(audioCtxRef);
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Still suspended until direct user gesture
      }
    }
    setAudioBlocked(ctx.state === 'suspended');
    return ctx;
  }, []);

  useEffect(() => {
    const handleInteraction = () => {
      void unlockAudio();
    };
    window.addEventListener('pointerdown', handleInteraction, { passive: true });
    window.addEventListener('keydown', handleInteraction, { passive: true });
    window.addEventListener('touchstart', handleInteraction, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
      window.removeEventListener('touchstart', handleInteraction);
    };
  }, [unlockAudio]);

  const ringNow = useCallback(async () => {
    try {
      const ctx = await unlockAudio();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        setAudioBlocked(true);
        return;
      }
      setAudioBlocked(false);
      playLoudSessionBell(ctx);
    } catch {
      // Ignore audio failures
    }
  }, [unlockAudio]);

  useEffect(() => {
    if (!active) {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    void ringNow();
    intervalRef.current = window.setInterval(() => {
      void ringNow();
    }, 2800);

    return () => {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [active, ringNow]);

  return { unlockAudio, ringNow, audioBlocked };
}
