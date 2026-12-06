// lib/reminders.ts
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { supabase } from './supabase';
import { tehranDateTime } from './jalali';

const CHANNEL = 'visits';

// داخل Expo Go هستیم؟ (در این حالت ساختن کانال اندروید کرش میدهد)
const IS_EXPO_GO =
  Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let handlerReady = false;
let channelReady = false;

function setupHandler() {
  if (handlerReady) return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () =>
        ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        } as any),
    });
    handlerReady = true;
  } catch (e) {
    console.warn('notification handler:', e);
  }
}

async function ensureChannel(): Promise<void> {
  // در Expo Go کانال نساز؛ اعلان با کانال پیشفرض میرود
  if (Platform.OS !== 'android' || IS_EXPO_GO || channelReady) return;

  try {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'یادآوری بازدید',
      importance: (Notifications as any).AndroidImportance?.HIGH ?? 4,
      vibrationPattern: [0, 250, 250, 250],
    } as any);
    channelReady = true;
  } catch (e) {
    console.warn('notification channel skipped:', e);
  }
}

function channelIdOrUndefined(): string | undefined {
  return Platform.OS === 'android' && channelReady ? CHANNEL : undefined;
}

export async function initNotifications(): Promise<boolean> {
  // نسخهٔ وب اعلان ندارد
  if (Platform.OS === 'web') return false;

  setupHandler();
  await ensureChannel();

  try {
    const perm: any = await Notifications.requestPermissionsAsync();
    return !!(perm?.granted || perm?.status === 'granted');
  } catch (e) {
    console.warn('permission request failed:', e);
    return false;
  }
}

export type ReminderInput = {
  visitId: string;
  remindAt: string;
  visitAt: string;
  minutesBefore: number;
  customerName: string;
  propertyTitle: string;
};

export async function scheduleVisitReminder(
  i: ReminderInput
): Promise<string | null> {
  const when = new Date(i.remindAt).getTime();
  if (!Number.isFinite(when) || when <= Date.now() + 5000) return null;

  const channelId = channelIdOrUndefined();

  const trigger: any = {
    type:
      (Notifications as any).SchedulableTriggerInputTypes?.DATE ?? 'date',
    date: new Date(when),
    ...(channelId ? { channelId } : {}),
  };

  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: '🔔 یادآوری بازدید',
        body:
          `${i.minutesBefore} دقیقه دیگه · ${i.customerName}\n` +
          `${i.propertyTitle}\n${tehranDateTime(i.visitAt)}`,
        data: { visitId: i.visitId },
        sound: true,
      } as any,
      trigger,
    });
  } catch (e) {
    console.warn('schedule reminder failed:', e);
    return null;
  }
}

export async function cancelReminder(id: string | null): Promise<void> {
  if (!id) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // قبلاً پخش شده یا پاک شده؛ مهم نیست
  }
}

function rel(v: any): any {
  if (!v) return null;
  return Array.isArray(v) ? v[0] : v;
}

export async function syncReminders(): Promise<number> {
  const ok = await initNotifications();
  if (!ok) return 0;

  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of all) {
      if ((n.content as any)?.data?.visitId) {
        await Notifications.cancelScheduledNotificationAsync(
          n.identifier
        ).catch(() => {});
      }
    }
  } catch (e) {
    console.warn('list scheduled failed:', e);
  }

  const now = new Date();
  const until = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const { data, error } = await supabase
    .from('visits')
    .select(
      `id, visit_at, remind_at, remind_minutes_before,
       customers(full_name), properties(title)`
    )
    .eq('status', 'scheduled')
    .gte('remind_at', now.toISOString())
    .lte('remind_at', until.toISOString())
    .limit(100);

  if (error) throw error;

  let count = 0;
  for (const r of (data ?? []) as any[]) {
    const id = await scheduleVisitReminder({
      visitId: r.id,
      remindAt: r.remind_at,
      visitAt: r.visit_at,
      minutesBefore: r.remind_minutes_before,
      customerName: rel(r.customers)?.full_name ?? 'مشتری',
      propertyTitle: rel(r.properties)?.title ?? 'فایل',
    });

    if (id) {
      await supabase
        .from('visits')
        .update({ notification_id: id })
        .eq('id', r.id);
      count++;
    }
  }
  return count;
}