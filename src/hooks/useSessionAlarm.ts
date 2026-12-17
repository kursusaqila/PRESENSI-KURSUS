import { useCallback, useEffect, useRef, useState } from 'react';

export type BellToneId = 'modern' | 'kantor' | 'marimba' | 'cocomelon' | 'klasik';

export const BELL_TONE_OPTIONS: Array<{ id: BellToneId; label: string }> = [
  { id: 'modern', label: 'Nada Dering HP Modern' },
  { id: 'kantor', label: 'Telepon Kantor Digital' },
  { id: 'marimba', label: 'Nada Panggilan Marimba' },
  { id: 'cocomelon', label: 'Nada Ceria Cocomelon' },
  { id: 'klasik', label: 'Telepon Klasik (Kring-Kring)' },
];

const BELL_STORAGE_KEY = 'aqila_bell_tone';

export function getSelectedBellTone(): BellToneId {
  try {
    const saved = window.localStorage.getItem(BELL_STORAGE_KEY);
    if (
      saved === 'modern' ||
      saved === 'kantor' ||
      saved === 'marimba' ||
      saved === 'cocomelon' ||
      saved === 'klasik'
    ) {
      return saved;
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

export function playLoudSessionBell(ctx: AudioContext, tone?: BellToneId): void {
  const now = ctx.currentTime;
  const bus = createMasterBus(ctx, now);
  const activeTone = tone ?? getSelectedBellTone();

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
