export function formatGel(num: number): string {
  return (
    Number(num || 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + ' ₾'
  );
}

export function formatDateGeo(isoDate?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getSafeDateForYear(yearStr: string): string {
  const today = getTodayIso();
  const safeYear = /^\d{4}$/.test(yearStr) ? yearStr : today.slice(0, 4);
  const monthDay = today.slice(4); // -MM-DD
  if (monthDay === '-02-29') {
    const y = Number(safeYear);
    const isLeap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    if (!isLeap) return `${safeYear}-02-28`;
  }
  return `${safeYear}${monthDay}`;
}

export function getNowFormatted(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getTimeShort(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getNameInitial(name?: string | null, fallback = '?'): string {
  const cleaned = String(name ?? '').trim();
  if (!cleaned) return fallback;
  const first = Array.from(cleaned)[0] || '';
  return first ? first.toLocaleUpperCase() : fallback;
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const invTs = String(Math.max(0, 9999999999999 - Date.now())).padStart(13, '0');
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '');
  return `0_${invTs}_${cleanPrefix}_${rand}`;
}

let audioCtx: AudioContext | null = null;
let lastChimeMs = 0;

export function playNotificationChime(enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  const nowMs = Date.now();
  if (nowMs - lastChimeMs < 250) return;
  lastChimeMs = nowMs;

  try {
    const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    if (!audioCtx) audioCtx = new AudioContextCtor();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }

    const t0 = audioCtx.currentTime + 0.01;
    const playTone = (freq: number, start: number, dur: number) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    playTone(659.25, t0, 0.12);
    playTone(783.99, t0 + 0.11, 0.16);
  } catch {
    // Audio playback blocked before user gesture
  }
}
