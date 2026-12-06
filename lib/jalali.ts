// lib/jalali.ts
// همان تبدیل کد پایتونی قدیمی + ساعت ثابت تهران (UTC+3:30، بدون DST)

const G_DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const J_DIM = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29];
const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';
const TEHRAN_MS = 3.5 * 60 * 60 * 1000;

export function normalizeDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));
}

export function g2j(
  gy: number, gm: number, gd: number
): [number, number, number] {
  const gy2 = gy - 1600, gm2 = gm - 1, gd2 = gd - 1;
  let g = 365 * gy2
    + Math.floor((gy2 + 3) / 4)
    - Math.floor((gy2 + 99) / 100)
    + Math.floor((gy2 + 399) / 400);

  for (let i = 0; i < gm2; i++) g += G_DIM[i];
  if (gm2 > 1 && ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0)) {
    g += 1;
  }
  g += gd2;

  let j = g - 79;
  const jnp = Math.floor(j / 12053);
  j %= 12053;

  let jy = 979 + 33 * jnp + 4 * Math.floor(j / 1461);
  j %= 1461;

  if (j >= 366) {
    jy += Math.floor((j - 1) / 365);
    j = (j - 1) % 365;
  }

  let i = 0;
  while (i < 11 && j >= J_DIM[i]) {
    j -= J_DIM[i];
    i++;
  }
  return [jy, i + 1, j + 1];
}

export function j2g(
  jy: number, jm: number, jd: number
): [number, number, number] {
  const jy2 = jy - 979, jm2 = jm - 1, jd2 = jd - 1;

  let j = 365 * jy2
    + Math.floor(jy2 / 33) * 8
    + Math.floor((jy2 % 33 + 3) / 4);

  for (let i = 0; i < jm2; i++) j += J_DIM[i];
  j += jd2;

  let g = j + 79;
  let gy = 1600 + 400 * Math.floor(g / 146097);
  g %= 146097;

  let leap = true;
  if (g >= 36525) {
    g -= 1;
    gy += 100 * Math.floor(g / 36524);
    g %= 36524;
    if (g >= 365) g += 1;
    else leap = false;
  }

  gy += 4 * Math.floor(g / 1461);
  g %= 1461;

  if (g >= 366) {
    leap = false;
    g -= 1;
    gy += Math.floor(g / 365);
    g %= 365;
  }

  let i = 0;
  while (g >= G_DIM[i] + (i === 1 && leap ? 1 : 0)) {
    g -= G_DIM[i] + (i === 1 && leap ? 1 : 0);
    i++;
  }
  return [gy, i + 1, g + 1];
}

export function parseJalali(text: string): [number, number, number] {
  const parts = normalizeDigits(text.trim())
    .split(/[\/\-.]/)
    .map((p) => p.trim());

  if (parts.length !== 3 || !parts.every((p) => /^\d+$/.test(p))) {
    throw new Error('تاریخ رو به شکل ۱۴۰۴/۰۶/۲۹ وارد کن.');
  }

  const [jy, jm, jd] = parts.map(Number);
  const maxDay = jm === 12 ? 30 : J_DIM[jm - 1];

  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > maxDay) {
    throw new Error('تاریخ شمسی نامعتبر است.');
  }
  return [jy, jm, jd];
}

export function parseClock(text: string): [number, number] {
  const m = normalizeDigits(text.trim()).match(/^(\d{1,2}):(\d{2})$/);
  if (!m) throw new Error('ساعت رو به شکل ۱۶:۳۰ وارد کن.');
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error('ساعت نامعتبر است.');
  return [h, min];
}

function tehranParts(iso: string) {
  return new Date(new Date(iso).getTime() + TEHRAN_MS);
}

export function jalaliFromUtc(iso: string): string {
  const t = tehranParts(iso);
  const [y, m, d] = g2j(
    t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()
  );
  return `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

export function todayJalali(): string {
  return jalaliFromUtc(new Date().toISOString());
}

export function tehranDateTime(iso: string): string {
  const t = tehranParts(iso);
  const hh = String(t.getUTCHours()).padStart(2, '0');
  const mm = String(t.getUTCMinutes()).padStart(2, '0');
  return `${jalaliFromUtc(iso)} ساعت ${hh}:${mm}`;
}

// تاریخ/ساعت واردشده «به وقت تهران» → لحظهٔ UTC برای ذخیره
export function tehranToUtcIso(
  jy: number, jm: number, jd: number, hh: number, mm: number
): string {
  const [gy, gm, gd] = j2g(jy, jm, jd);
  const ms = Date.UTC(gy, gm - 1, gd, hh, mm, 0) - TEHRAN_MS;
  return new Date(ms).toISOString();
}

export function remindAtIso(visitIso: string, minutesBefore: number): string {
  return new Date(
    new Date(visitIso).getTime() - minutesBefore * 60_000
  ).toISOString();
}