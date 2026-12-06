// lib/alarms.ts
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from './supabase';
import { initNotifications, syncReminders } from './reminders';
import { tehranToUtcIso } from './jalali';

// یادآوری تماس با مالک: چند ماه بعد از تاریخ قرارداد اجاره
export const ALARM_AFTER_MONTHS = 11;
const ALARM_HOUR = 10; // ساعت ۱۰ صبح به وقت تهران

const DEAL_KIND = 'deal_alarm';
const OLD_KIND = 'rent_contract'; // زنگ‌های تب قدیمی «قرارداد اجاره»
const MAX_ALARMS = 40;

type Jdate = [number, number, number];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

// جمع ماه شمسی؛ اگر روز در ماه مقصد نبود، به آخر ماه می‌رود
export function addJalaliMonths(jy: number, jm: number, jd: number, n: number): Jdate {
  const total = jy * 12 + (jm - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const maxDay = nm <= 6 ? 31 : nm <= 11 ? 30 : 29;
  return [ny, nm, Math.min(jd, maxDay)];
}

export function rentAlarmPlan(jy: number, jm: number, jd: number) {
  const a = addJalaliMonths(jy, jm, jd, ALARM_AFTER_MONTHS);
  return {
    alarmIso: tehranToUtcIso(a[0], a[1], a[2], ALARM_HOUR, 0),
    alarmText: `${a[0]}/${pad(a[1])}/${pad(a[2])}`,
  };
}

export type AlarmSync = { enabled: boolean; count: number };

async function runSync(): Promise<AlarmSync> {
  // نسخهٔ وب اعلان ندارد
  if (Platform.OS === 'web') return { enabled: false, count: 0 };

  const ok = await initNotifications();
  if (!ok) return { enabled: false, count: 0 };

  const { data: sess } = await supabase.auth.getSession();
  const uid = sess.session?.user.id;
  if (!uid) return { enabled: true, count: 0 };

  // فقط قراردادهای اجارهٔ خود همین مشاور
  const { data, error } = await supabase
    .from('deals')
    .select('id, client_name, property_address, alarm_at')
    .eq('created_by', uid)
    .eq('deal_type', 'rent')
    .eq('alarm_state', 'pending')
    .gt('alarm_at', new Date().toISOString())
    .order('alarm_at', { ascending: true })
    .limit(MAX_ALARMS);

  if (error) throw error;

  // زنگ‌های قبلی قراردادها پاک و از نو تنظیم می‌شوند
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of all) {
      const kind = (n.content as any)?.data?.kind;
      if (kind === DEAL_KIND || kind === OLD_KIND) {
        await Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
      }
    }
  } catch (e) {
    console.warn('list scheduled failed:', e);
  }

  let count = 0;
  for (const r of (data ?? []) as any[]) {
    const when = new Date(r.alarm_at).getTime();
    if (!Number.isFinite(when) || when <= Date.now() + 5000) continue;

    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'سررسید قرارداد اجاره',
          body:
            `مستأجر: ${r.client_name}\n${r.property_address}\n` +
            'با مالک تماس بگیر: تمدید می‌شود یا مستأجر تخلیه می‌کند؟',
          data: { kind: DEAL_KIND, dealId: r.id },
          sound: true,
        } as any,
        trigger: { type: 'date', date: new Date(when) } as any,
      });
      count++;
    } catch (e) {
      console.warn('deal alarm failed:', e);
    }
  }

  return { enabled: true, count };
}

// اجراها پشت سر هم انجام می‌شوند تا زنگ تکراری ساخته نشود
let queue: Promise<unknown> = Promise.resolve();

export function syncDealAlarms(): Promise<AlarmSync> {
  const next = queue.then(runSync, runSync);
  queue = next.catch(() => undefined);
  return next;
}

// یادآوری بازدیدها و قراردادهای اجاره با هم (هر بار که برنامه باز می‌شود)
export async function syncAllAlarms(): Promise<{ visits: number; contracts: number }> {
  const visits = await syncReminders().catch((e) => {
    console.warn('visit sync:', e);
    return 0;
  });
  const contracts = await syncDealAlarms()
    .then((r) => r.count)
    .catch((e) => {
      console.warn('deal alarm sync:', e);
      return 0;
    });
  return { visits, contracts };
}