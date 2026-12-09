import { useCallback, useEffect, useRef, useState } from 'react';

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

export function playLoudSessionBell(ctx: AudioContext): void {
  const now = ctx.currentTime;

  // DynamicsCompressor keeps output crisp and loud on small laptop/kiosk speakers
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-16, now);
  compressor.knee.setValueAtTime(8, now);
  compressor.ratio.setValueAtTime(12, now);
  compressor.attack.setValueAtTime(0.001, now);
  compressor.release.setValueAtTime(0.12, now);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.95, now);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  // Crisp smartphone / reception "Ding-Dong" bell (E6 -> C6)
  const notes = [
    { freq: 1318.51, start: 0.0, decay: 0.55 },
    { freq: 1046.5, start: 0.22, decay: 0.85 },
  ];

  for (const note of notes) {
    const t0 = now + note.start;
    // Pure sine bell partials + brief clapper overtone for phone-notification clarity
    const partials = [
      { mult: 1.0, peak: 0.9, decay: note.decay },
      { mult: 2.0, peak: 0.36, decay: note.decay * 0.65 },
      { mult: 3.0, peak: 0.14, decay: 0.16 },
      { mult: 4.0, peak: 0.08, decay: 0.09 },
    ];

    for (const part of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq * part.mult, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.exponentialRampToValueAtTime(part.peak, t0 + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + part.decay);

      osc.connect(gain);
      gain.connect(compressor);
      osc.start(t0);
      osc.stop(t0 + part.decay + 0.03);
    }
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
    }, 2400);

    return () => {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [active, ringNow]);

  return { unlockAudio, ringNow, audioBlocked };
}
