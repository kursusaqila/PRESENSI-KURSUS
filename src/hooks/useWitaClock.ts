import { useEffect, useState } from 'react';

export interface WitaClockState {
  timeString: string; // HH:mm:ss
  dateString: string; // Selasa, 8 Desember 2026
  isoDate: string;    // YYYY-MM-DD
  hhmm: string;       // HH:mm
}

function formatWitaNow(): WitaClockState {
  const now = new Date();
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Makassar',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);

  const isoDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  const dateString = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);

  return {
    timeString: timeParts,
    dateString,
    isoDate,
    hhmm: timeParts.slice(0, 5),
  };
}

export function useWitaClock(): WitaClockState {
  const [clock, setClock] = useState<WitaClockState>(() => formatWitaNow());

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatWitaNow());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return clock;
}
