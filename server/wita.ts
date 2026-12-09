const WITA_TIMEZONE = 'Asia/Makassar';

export function getWitaNowParts(date: Date = new Date()): {
  tanggal: string; // YYYY-MM-DD
  waktu: string;   // HH:mm:ss
  hhmm: string;    // HH:mm
  iso: string;
} {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: WITA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour') === '24' ? '00' : get('hour');
  const minute = get('minute');
  const second = get('second');

  const tanggal = `${year}-${month}-${day}`;
  const waktu = `${hour}:${minute}:${second}`;
  const hhmm = `${hour}:${minute}`;
  return {
    tanggal,
    waktu,
    hhmm,
    iso: `${tanggal}T${waktu}+08:00`,
  };
}

export function getWitaDateOffset(daysOffset: number, fromDate: Date = new Date()): string {
  const target = new Date(fromDate.getTime() + daysOffset * 86_400_000);
  return getWitaNowParts(target).tanggal;
}
