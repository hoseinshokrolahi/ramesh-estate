// components/Deals.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../lib/supabase';
import {
  j2g,
  jalaliFromUtc,
  parseJalali,
  tehranDateTime,
  todayJalali,
} from '../lib/jalali';
import {
  ALARM_AFTER_MONTHS,
  rentAlarmPlan,
  syncDealAlarms,
} from '../lib/alarms';
import { Chips, amountOrNull } from './PropertyExtras';

type DealType = 'sale' | 'rent';
type PeriodKey = 'month' | 'm3' | 'm6' | 'm12' | 'all' | 'custom';
type Range = { from: string | null; to: string | null };
type AlarmState = 'pending' | 'renewed' | 'vacated';
type AlarmAction = 'renew' | 'vacate' | 'postpone' | 'reopen';

type DealRow = {
  id: string;
  created_by: string;
  deal_type: DealType;
  contract_date: string;
  owner_name: string;
  client_name: string;
  property_address: string;
  commission_owner_toman: number;
  commission_client_toman: number;
  has_tracking_code: boolean;
  tracking_cost_toman: number;
  consultant_share_percent: number;
  note: string | null;
  alarm_at: string | null;
  alarm_state: AlarmState | null;
  office_users: any;
};

const MILLION = 1_000_000;
// باید با پیش‌فرض ستون consultant_share_percent در دیتابیس یکی باشد
const DEFAULT_PERCENT = 45;
const MAX_ROWS = 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const DEAL_COLS = `
  id, created_by, deal_type, contract_date, owner_name, client_name,
  property_address, commission_owner_toman, commission_client_toman,
  has_tracking_code, tracking_cost_toman, consultant_share_percent,
  note, alarm_at, alarm_state, office_users(full_name)
`;

const PERIODS = [
  { key: 'month', label: 'ماه جاری' },
  { key: 'm3', label: '۳ ماه اخیر' },
  { key: 'm6', label: '۶ ماه اخیر' },
  { key: 'm12', label: '۱۲ ماه اخیر' },
  { key: 'all', label: 'همه' },
  { key: 'custom', label: 'بازهٔ دلخواه' },
];

const DEAL_TYPES = [
  { key: 'sale', label: 'فروش' },
  { key: 'rent', label: 'اجاره' },
];

const YES_NO = [
  { key: 'yes', label: 'گرفته شده' },
  { key: 'no', label: 'گرفته نشده' },
];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function isoOf(jy: number, jm: number, jd: number): string {
  const [gy, gm, gd] = j2g(jy, jm, jd);
  return `${gy}-${pad(gm)}-${pad(gd)}`;
}

function jalaliTextToIso(text: string): string {
  const [jy, jm, jd] = parseJalali(text);
  return isoOf(jy, jm, jd);
}

function presetRange(key: PeriodKey): Range {
  if (key === 'all' || key === 'custom') return { from: null, to: null };

  const [jy, jm, jd] = parseJalali(todayJalali());
  if (key === 'month') return { from: isoOf(jy, jm, 1), to: null };

  const back = key === 'm3' ? 3 : key === 'm6' ? 6 : 12;
  const total = jy * 12 + (jm - 1) - back;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const maxDay = nm <= 6 ? 31 : nm <= 11 ? 30 : 29;
  return { from: isoOf(ny, nm, Math.min(jd, maxDay)), to: null };
}

// (کمیسیون دو طرف − هزینهٔ کد رهگیری) × درصد = سهم مشاور
function calc(d: {
  commission_owner_toman: number;
  commission_client_toman: number;
  has_tracking_code: boolean;
  tracking_cost_toman: number;
  consultant_share_percent: number;
}) {
  const total =
    Number(d.commission_owner_toman) + Number(d.commission_client_toman);
  const cost = d.has_tracking_code ? Number(d.tracking_cost_toman) : 0;
  const net = total - cost;
  const share = Math.round((net * Number(d.consultant_share_percent)) / 100);
  return { total, cost, net, share, office: net - share };
}

function isDue(d: DealRow): boolean {
  return (
    d.alarm_state === 'pending' &&
    d.alarm_at !== null &&
    new Date(d.alarm_at).getTime() <= Date.now()
  );
}

function alarmText(d: DealRow): string | null {
  if (d.deal_type !== 'rent' || !d.alarm_state) return null;
  if (d.alarm_state === 'renewed') return 'یادآوری: بسته شد (تمدید شد)';
  if (d.alarm_state === 'vacated') return 'یادآوری: بسته شد (مستأجر تخلیه می‌کند)';
  if (isDue(d)) return 'زمان تماس با مالک رسیده است';
  return `یادآوری تماس با مالک: ${d.alarm_at ? tehranDateTime(d.alarm_at) : '—'}`;
}

function rel(v: any): any {
  if (!v) return null;
  return Array.isArray(v) ? v[0] : v;
}

function errText(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) {
    return String((e as any).message);
  }
  return 'خطای پیش‌بینی‌نشده‌ای رخ داد.';
}

function faNum(v: number): string {
  return Number(v).toLocaleString('fa-IR');
}

function money(v: number): string {
  return `${faNum(v)} تومان`;
}

function tryAmount(text: string): number {
  try {
    return amountOrNull(text, MILLION) ?? 0;
  } catch {
    return 0;
  }
}

function toMillionText(v: number): string {
  return String(Math.round(Number(v) / 1000) / 1000);
}

function Field({
  label, value, onChange, placeholder, keyboard = 'default',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  keyboard?: 'default' | 'decimal-pad';
}) {
  return (
    <View style={s.block}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        style={s.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#6e7685"
        keyboardType={keyboard}
      />
    </View>
  );
}

function Btn({
  label, onPress, light, danger, disabled,
}: {
  label: string;
  onPress: () => void;
  light?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        s.btn,
        light && s.btnLight,
        danger && s.btnDanger,
        disabled && s.btnOff,
      ]}
    >
      <Text style={[s.btnTxt, light && s.btnTxtLight]}>{label}</Text>
    </Pressable>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={s.sumRow}>
      <Text style={[s.sumLabel, strong && s.strong]}>{label}</Text>
      <Text style={[s.sumValue, strong && s.strong]}>{value}</Text>
    </View>
  );
}

export function DealsScreen() {
  const [rows, setRows] = useState<DealRow[]>([]);
  const [dueRows, setDueRows] = useState<DealRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [uid, setUid] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [who, setWho] = useState('all');

  const [period, setPeriod] = useState<PeriodKey>('m3');
  const [range, setRange] = useState<Range>(() => presetRange('m3'));
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<DealRow | null>(null);
  const [percent, setPercent] = useState(DEFAULT_PERCENT);
  const [dealType, setDealType] = useState<DealType>('sale');
  const [date, setDate] = useState(todayJalali());
  const [ownerName, setOwnerName] = useState('');
  const [clientName, setClientName] = useState('');
  const [address, setAddress] = useState('');
  const [commOwner, setCommOwner] = useState('');
  const [commClient, setCommClient] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackCost, setTrackCost] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');

  const requestNumber = useRef(0);
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const { data: sess } = await supabase.auth.getSession();
        const { data: role } = await supabase.rpc('my_office_role');
        if (!alive) return;
        setUid(sess.session?.user.id ?? null);
        setIsAdmin(role === 'admin');
      } catch {
        // دسترسی را خود دیتابیس کنترل می‌کند
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(async () => {
    const request = ++requestNumber.current;
    setLoading(true);
    setError('');

    try {
      let q: any = supabase.from('deals').select(DEAL_COLS);
      if (range.from) q = q.gte('contract_date', range.from);
      if (range.to) q = q.lte('contract_date', range.to);

      const [mainRes, dueRes] = await Promise.all([
        q
          .order('contract_date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(MAX_ROWS),
        // قراردادهای سررسیدشده، مستقل از بازهٔ انتخاب‌شده
        supabase
          .from('deals')
          .select(DEAL_COLS)
          .eq('deal_type', 'rent')
          .eq('alarm_state', 'pending')
          .lte('alarm_at', new Date().toISOString())
          .order('alarm_at', { ascending: true })
          .limit(200),
      ]);

      if (request !== requestNumber.current) return;
      if (mainRes.error) throw mainRes.error;
      if (dueRes.error) throw dueRes.error;

      setRows((mainRes.data ?? []) as DealRow[]);
      setDueRows((dueRes.data ?? []) as DealRow[]);
    } catch (e) {
      if (request === requestNumber.current) setError(errText(e));
    } finally {
      if (request === requestNumber.current) setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  function choosePeriod(k: PeriodKey) {
    setPeriod(k);
    setError('');
    if (k !== 'custom') setRange(presetRange(k));
  }

  function applyCustom() {
    try {
      const from = customFrom.trim() ? jalaliTextToIso(customFrom) : null;
      const to = customTo.trim() ? jalaliTextToIso(customTo) : null;
      if (from && to && from > to) {
        throw new Error('تاریخ «از» باید قبل از «تا» باشد.');
      }
      setError('');
      setRange({ from, to });
    } catch (e) {
      setError(errText(e));
    }
  }

  function resetForm() {
    setEditing(null);
    setPercent(DEFAULT_PERCENT);
    setDealType('sale');
    setDate(todayJalali());
    setOwnerName('');
    setClientName('');
    setAddress('');
    setCommOwner('');
    setCommClient('');
    setTracking(false);
    setTrackCost('');
    setNote('');
    setFormError('');
  }

  function startEdit(d: DealRow) {
    setEditing(d);
    setPercent(Number(d.consultant_share_percent));
    setDealType(d.deal_type);
    setDate(jalaliFromUtc(d.contract_date));
    setOwnerName(d.owner_name);
    setClientName(d.client_name);
    setAddress(d.property_address);
    setCommOwner(toMillionText(d.commission_owner_toman));
    setCommClient(toMillionText(d.commission_client_toman));
    setTracking(d.has_tracking_code);
    setTrackCost(d.has_tracking_code ? toMillionText(d.tracking_cost_toman) : '');
    setNote(d.note ?? '');
    setFormError('');
    setInfo('');
    setShowForm(true);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  // زنگ‌های همین گوشی را از نو تنظیم می‌کند
  async function resyncAlarms(): Promise<boolean> {
    try {
      return (await syncDealAlarms()).enabled;
    } catch (e) {
      console.warn('alarm sync:', e);
      return false;
    }
  }

  async function save() {
    setFormError('');
    setInfo('');

    try {
      const dateIso = jalaliTextToIso(date);

      if (!ownerName.trim() || !clientName.trim()) {
        throw new Error('نام هر دو طرف قرارداد را وارد کن.');
      }
      if (!address.trim()) {
        throw new Error('آدرس ملک را وارد کن.');
      }

      const cOwner = amountOrNull(commOwner, MILLION) ?? 0;
      const cClient = amountOrNull(commClient, MILLION) ?? 0;

      let cost = 0;
      if (tracking) {
        const c = amountOrNull(trackCost, MILLION);
        if (c === null) {
          throw new Error(
            'هزینهٔ کد رهگیری را وارد کن. اگر هزینه‌ای نداشت، صفر بنویس.'
          );
        }
        cost = c;
      }

      if (cost > cOwner + cClient) {
        throw new Error(
          'هزینهٔ کد رهگیری نمی‌تواند از مجموع کمیسیون دریافتی بیشتر باشد.'
        );
      }

      const payload: Record<string, unknown> = {
        deal_type: dealType,
        contract_date: dateIso,
        owner_name: ownerName.trim(),
        client_name: clientName.trim(),
        property_address: address.trim(),
        commission_owner_toman: cOwner,
        commission_client_toman: cClient,
        has_tracking_code: tracking,
        tracking_cost_toman: cost,
        note: note.trim() || null,
      };

      // یادآوری تماس با مالک فقط برای قرارداد اجاره
      let newAlarm: { alarmIso: string; alarmText: string } | null = null;

      if (dealType === 'sale') {
        payload.alarm_at = null;
        payload.alarm_state = null;
      } else {
        // در ویرایش، اگر تاریخ عوض نشده باشد یادآوری قبلی دست نمی‌خورد
        const keep =
          editing !== null &&
          editing.deal_type === 'rent' &&
          editing.contract_date === dateIso &&
          editing.alarm_at !== null;

        if (!keep) {
          const [jy, jm, jd] = parseJalali(date);
          newAlarm = rentAlarmPlan(jy, jm, jd);
          payload.alarm_at = newAlarm.alarmIso;
          payload.alarm_state = 'pending';
        }
      }

      setBusy(true);
      const res = editing
        ? await supabase.from('deals').update(payload).eq('id', editing.id).select('id')
        : await supabase.from('deals').insert(payload).select('id');

      if (res.error) throw res.error;
      if (!res.data || res.data.length === 0) {
        throw new Error('ذخیره انجام نشد. اجازهٔ تغییر این قرارداد را نداری.');
      }

      const ownDeal = editing === null || editing.created_by === uid;
      const enabled = await resyncAlarms();

      let msg = 'قرارداد ذخیره شد.';
      if (newAlarm) {
        msg += ` یادآوری تماس با مالک: ${newAlarm.alarmText} ساعت ۱۰ صبح.`;
        if (new Date(newAlarm.alarmIso).getTime() <= Date.now()) {
          msg += ' این تاریخ گذشته است و قرارداد در کادر زرد بالای صفحه می‌آید.';
        } else if (ownDeal && !enabled) {
          msg +=
            ' اعلان روی این دستگاه فعال نیست؛ یادآوری فقط داخل برنامه نشان داده می‌شود.';
        }
      }

      const outside =
        (range.from !== null && dateIso < range.from) ||
        (range.to !== null && dateIso > range.to);
      if (outside) {
        msg +=
          ' تاریخ قرارداد بیرون از بازهٔ انتخاب‌شده است؛ برای دیدنش بازه را عوض کن.';
      }

      setInfo(msg);
      resetForm();
      setShowForm(false);
      await load();
    } catch (e) {
      setFormError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function decide(d: DealRow, action: AlarmAction) {
    setBusy(true);
    setError('');
    setInfo('');

    try {
      let patch: Record<string, unknown>;
      let msg: string;

      if (action === 'postpone') {
        const base = Math.max(
          d.alarm_at ? new Date(d.alarm_at).getTime() : 0,
          Date.now()
        );
        const iso = new Date(base + WEEK_MS).toISOString();
        patch = { alarm_at: iso };
        msg = `یادآوری به ${tehranDateTime(iso)} منتقل شد.`;
      } else if (action === 'reopen') {
        patch = { alarm_state: 'pending' };
        msg = 'یادآوری دوباره فعال شد.';
      } else {
        patch = { alarm_state: action === 'renew' ? 'renewed' : 'vacated' };
        msg =
          action === 'renew'
            ? 'ثبت شد: تمدید شد. قرارداد جدید را هم همین‌جا ثبت کن تا یادآوری سال بعد ساخته شود.'
            : 'ثبت شد: مستأجر تخلیه می‌کند.';
      }

      const { data, error: e } = await supabase
        .from('deals')
        .update(patch)
        .eq('id', d.id)
        .select('id');

      if (e) throw e;
      if (!data || data.length === 0) {
        throw new Error('تغییر انجام نشد. اجازهٔ تغییر این قرارداد را نداری.');
      }

      await resyncAlarms();
      setInfo(msg);
      await load();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  function alarmButtons(d: DealRow) {
    if (d.deal_type !== 'rent' || !d.alarm_state) return null;
    if (!isAdmin && d.created_by !== uid) return null;

    if (d.alarm_state === 'pending') {
      return (
        <View style={s.btns}>
          <Btn
            label="تمدید شد"
            disabled={busy}
            onPress={() => void decide(d, 'renew')}
          />
          <Btn
            label="مستأجر تخلیه می‌کند"
            danger
            disabled={busy}
            onPress={() => void decide(d, 'vacate')}
          />
          <Btn
            label="۷ روز دیگر"
            light
            disabled={busy}
            onPress={() => void decide(d, 'postpone')}
          />
        </View>
      );
    }

    return (
      <View style={s.btns}>
        <Btn
          label="فعال کردن دوبارهٔ یادآوری"
          light
          disabled={busy}
          onPress={() => void decide(d, 'reopen')}
        />
      </View>
    );
  }

  // فیلتر مشاور (فقط برای مدیر)
  const consultants = new Map<string, string>();
  for (const r of rows) {
    if (!consultants.has(r.created_by)) {
      consultants.set(r.created_by, rel(r.office_users)?.full_name ?? 'مشاور');
    }
  }
  const activeWho = consultants.has(who) ? who : 'all';
  const visible =
    activeWho === 'all' ? rows : rows.filter((r) => r.created_by === activeWho);

  const sum = { total: 0, cost: 0, net: 0, share: 0, office: 0, sale: 0, rent: 0 };
  for (const r of visible) {
    const c = calc(r);
    sum.total += c.total;
    sum.cost += c.cost;
    sum.net += c.net;
    sum.share += c.share;
    sum.office += c.office;
    if (r.deal_type === 'sale') sum.sale += 1;
    else sum.rent += 1;
  }

  const isSale = dealType === 'sale';
  const ownerLabel = isSale ? 'فروشنده' : 'موجر';
  const clientLabel = isSale ? 'خریدار' : 'مستأجر';

  const preview = calc({
    commission_owner_toman: tryAmount(commOwner),
    commission_client_toman: tryAmount(commClient),
    has_tracking_code: tracking,
    tracking_cost_toman: tryAmount(trackCost),
    consultant_share_percent: percent,
  });

  const rangeText =
    `از ${range.from ? jalaliFromUtc(range.from) : 'ابتدا'} ` +
    `تا ${range.to ? jalaliFromUtc(range.to) : 'امروز'}`;

  return (
    <ScrollView
      ref={scrollRef}
      style={s.root}
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
    >
      <View style={s.header}>
        <Text style={s.title}>قراردادها و کارکرد</Text>
        <Btn
          label={showForm ? 'بستن' : '+ قرارداد جدید'}
          light={showForm}
          onPress={() => {
            if (!showForm) resetForm();
            setShowForm(!showForm);
          }}
        />
      </View>

      {!!info && <Text style={s.info}>{info}</Text>}
      {!!error && <Text style={s.error}>{error}</Text>}

      {dueRows.length > 0 && (
        <View style={s.alertCard}>
          <Text style={s.alertTitle}>
            {faNum(dueRows.length)} قرارداد اجاره منتظر تماس با مالک
          </Text>
          <Text style={s.dueText}>
            با مالک تماس بگیر و نتیجه را همین‌جا ثبت کن.
          </Text>

          {dueRows.map((d) => (
            <View key={d.id} style={s.dueItem}>
              {isAdmin && d.created_by !== uid && (
                <Text style={s.dueText}>
                  مشاور: {rel(d.office_users)?.full_name ?? '—'}
                </Text>
              )}
              <Text style={s.dueStrong}>
                موجر: {d.owner_name} · مستأجر: {d.client_name}
              </Text>
              <Text style={s.dueText}>آدرس: {d.property_address}</Text>
              <Text style={s.dueText}>
                تاریخ قرارداد: {jalaliFromUtc(d.contract_date)}
                {d.alarm_at ? ` · سررسید یادآوری: ${tehranDateTime(d.alarm_at)}` : ''}
              </Text>
              {alarmButtons(d)}
            </View>
          ))}
        </View>
      )}

      {showForm && (
        <View style={s.card}>
          <Text style={s.section}>
            {editing ? 'ویرایش قرارداد' : 'قرارداد جدید'}
          </Text>

          <Text style={s.label}>نوع قرارداد</Text>
          <Chips
            options={DEAL_TYPES}
            selected={[dealType]}
            onToggle={(k) => setDealType(k as DealType)}
          />

          {!isSale && (
            <Text style={s.small}>
              با ذخیرهٔ قرارداد اجاره، یادآوری تماس با مالک برای{' '}
              {faNum(ALARM_AFTER_MONTHS)} ماه بعد از تاریخ قرارداد فعال می‌شود.
            </Text>
          )}

          <Field
            label="تاریخ قرارداد (شمسی)"
            value={date}
            onChange={setDate}
            placeholder="۱۴۰۴/۰۱/۰۱"
          />
          <Field label={`نام ${ownerLabel} *`} value={ownerName} onChange={setOwnerName} />
          <Field label={`نام ${clientLabel} *`} value={clientName} onChange={setClientName} />
          <Field
            label={isSale ? 'آدرس ملک مورد معامله *' : 'آدرس ملک مورد اجاره *'}
            value={address}
            onChange={setAddress}
          />

          <Field
            label={`کمیسیون دریافتی از ${ownerLabel} — میلیون تومان`}
            value={commOwner}
            onChange={setCommOwner}
            keyboard="decimal-pad"
            placeholder="مثلاً ۱۲۰ یعنی ۱۲۰ میلیون تومان"
          />
          <Field
            label={`کمیسیون دریافتی از ${clientLabel} — میلیون تومان`}
            value={commClient}
            onChange={setCommClient}
            keyboard="decimal-pad"
          />

          <Text style={s.label}>کد رهگیری</Text>
          <Chips
            options={YES_NO}
            selected={[tracking ? 'yes' : 'no']}
            onToggle={(k) => setTracking(k === 'yes')}
          />

          {tracking && (
            <Field
              label="هزینهٔ کد رهگیری — میلیون تومان"
              value={trackCost}
              onChange={setTrackCost}
              keyboard="decimal-pad"
              placeholder="مثلاً ۰٫۵ یعنی ۵۰۰ هزار تومان"
            />
          )}

          <Field label="یادداشت" value={note} onChange={setNote} />

          <View style={s.previewBox}>
            <Line label="مجموع کمیسیون دو طرف" value={money(preview.total)} />
            <Line label="کسر کد رهگیری" value={money(preview.cost)} />
            <Line label="باقی‌مانده" value={money(preview.net)} />
            <Line
              label={`سهم مشاور (${faNum(percent)}٪)`}
              value={money(preview.share)}
              strong
            />
          </View>

          {!!formError && <Text style={s.error}>{formError}</Text>}

          <Btn
            label={busy ? 'در حال ذخیره...' : 'ذخیره قرارداد'}
            disabled={busy}
            onPress={() => void save()}
          />
        </View>
      )}

      <View style={s.card}>
        <Text style={s.section}>بازهٔ زمانی</Text>
        <Chips
          options={PERIODS}
          selected={[period]}
          onToggle={(k) => choosePeriod(k as PeriodKey)}
        />

        {period === 'custom' && (
          <>
            <Field
              label="از تاریخ (شمسی)"
              value={customFrom}
              onChange={setCustomFrom}
              placeholder="خالی = از ابتدا"
            />
            <Field
              label="تا تاریخ (شمسی)"
              value={customTo}
              onChange={setCustomTo}
              placeholder="خالی = تا امروز"
            />
            <Btn label="نمایش" onPress={applyCustom} />
          </>
        )}

        {isAdmin && consultants.size > 0 && (
          <>
            <Text style={s.label}>مشاور</Text>
            <Chips
              options={[
                { key: 'all', label: 'همه' },
                ...[...consultants.entries()].map(([key, label]) => ({ key, label })),
              ]}
              selected={[activeWho]}
              onToggle={(k) => setWho(k)}
            />
          </>
        )}
      </View>

      {loading && <ActivityIndicator color="#d4a518" />}

      <View style={s.card}>
        <Text style={s.section}>کارکرد</Text>
        <Text style={s.small}>{rangeText}</Text>

        <Line
          label="تعداد قرارداد"
          value={`${faNum(visible.length)} (فروش ${faNum(sum.sale)} · اجاره ${faNum(sum.rent)})`}
        />
        <Line label="مجموع کمیسیون دریافتی" value={money(sum.total)} />
        <Line label="کسر کد رهگیری" value={money(sum.cost)} />
        <Line label="باقی‌مانده" value={money(sum.net)} />
        <Line label="سهم مشاور" value={money(sum.share)} strong />
        {isAdmin && <Line label="سهم دفتر" value={money(sum.office)} />}

        {rows.length >= MAX_ROWS && (
          <Text style={s.warn}>
            فقط {faNum(MAX_ROWS)} قرارداد آخر این بازه حساب شده است. بازه را
            کوتاه‌تر کن.
          </Text>
        )}
      </View>

      {!loading && visible.length === 0 && !error && (
        <Text style={s.empty}>در این بازه قراردادی ثبت نشده است.</Text>
      )}

      {visible.map((d) => {
        const c = calc(d);
        const sale = d.deal_type === 'sale';
        const canEdit = isAdmin || d.created_by === uid;
        const aText = alarmText(d);

        return (
          <View key={d.id} style={s.card}>
            <Text style={s.itemTitle}>
              {sale ? 'فروش' : 'اجاره'} · {jalaliFromUtc(d.contract_date)}
            </Text>

            {isAdmin && (
              <Text style={s.text}>
                مشاور: {rel(d.office_users)?.full_name ?? '—'}
              </Text>
            )}

            <Text style={s.text}>
              {sale ? 'فروشنده' : 'موجر'}: {d.owner_name}
            </Text>
            <Text style={s.text}>
              {sale ? 'خریدار' : 'مستأجر'}: {d.client_name}
            </Text>
            <Text style={s.text}>آدرس: {d.property_address}</Text>

            <Text style={s.text}>
              کمیسیون از {sale ? 'فروشنده' : 'موجر'}:{' '}
              {money(Number(d.commission_owner_toman))}
            </Text>
            <Text style={s.text}>
              کمیسیون از {sale ? 'خریدار' : 'مستأجر'}:{' '}
              {money(Number(d.commission_client_toman))}
            </Text>
            <Text style={s.text}>
              کد رهگیری:{' '}
              {d.has_tracking_code
                ? `گرفته شده · هزینه ${money(c.cost)}`
                : 'گرفته نشده'}
            </Text>
            <Text style={s.text}>باقی‌مانده: {money(c.net)}</Text>
            <Text style={s.share}>
              سهم مشاور ({faNum(Number(d.consultant_share_percent))}٪):{' '}
              {money(c.share)}
            </Text>

            {!!aText && (
              <Text style={[s.text, isDue(d) && s.dueLine]}>{aText}</Text>
            )}

            {!!d.note && <Text style={s.small}>{d.note}</Text>}

            {alarmButtons(d)}

            {canEdit && (
              <View style={s.btns}>
                <Btn label="ویرایش" light onPress={() => startEdit(d)} />
              </View>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0b0b0d' },
  page: { padding: 16, paddingBottom: 48 },
  header: {
    flexDirection: 'row-reverse', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 12,
  },
  title: { fontSize: 20, fontWeight: '700', color: '#ffffff', textAlign: 'right' },
  section: {
    fontSize: 16, fontWeight: '700', color: '#f2f4f7',
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 8,
  },
  card: {
    backgroundColor: '#16171b', borderRadius: 14, borderWidth: 1,
    borderColor: '#2a2d35', padding: 16, marginBottom: 14,
  },
  alertCard: {
    backgroundColor: '#2b2210', borderRadius: 14, padding: 14, marginBottom: 14,
  },
  alertTitle: {
    fontSize: 15, fontWeight: '700', color: '#f4c430',
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 4,
  },
  dueItem: {
    borderTopWidth: 1, borderTopColor: '#f1d98a',
    paddingTop: 10, marginTop: 10,
  },
  dueStrong: {
    fontSize: 14, fontWeight: '700', color: '#78350f',
    textAlign: 'right', writingDirection: 'rtl', lineHeight: 24,
  },
  dueText: {
    fontSize: 13, color: '#f4c430', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 23,
  },
  dueLine: { color: '#ff5a36', fontWeight: '700' },
  block: { marginBottom: 8 },
  label: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'right',
    marginBottom: 6, marginTop: 6, writingDirection: 'rtl',
  },
  input: {
    borderWidth: 1, borderColor: '#383c47', backgroundColor: '#16171b',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 16, textAlign: 'right', writingDirection: 'rtl', color: '#f2f4f7',
  },
  previewBox: {
    backgroundColor: '#0b0b0d', borderRadius: 10, padding: 12, marginVertical: 10,
  },
  sumRow: {
    flexDirection: 'row-reverse', justifyContent: 'space-between',
    alignItems: 'center', paddingVertical: 5, gap: 10,
  },
  sumLabel: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'right', writingDirection: 'rtl',
  },
  sumValue: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'left', writingDirection: 'rtl',
  },
  strong: { fontWeight: '700', color: '#e5b822', fontSize: 15 },
  itemTitle: {
    fontSize: 16, fontWeight: '700', color: '#e5b822',
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 6,
  },
  text: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 24,
  },
  share: {
    fontSize: 15, fontWeight: '700', color: '#e5b822',
    textAlign: 'right', writingDirection: 'rtl', lineHeight: 26, marginTop: 4,
  },
  small: {
    fontSize: 12, color: '#8e95a2', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 21, marginVertical: 4,
  },
  info: {
    fontSize: 13, color: '#e5b822', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 23, marginBottom: 10,
  },
  warn: {
    fontSize: 12, color: '#f4c430', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 21, marginTop: 8,
  },
  error: {
    color: '#ff5a36', textAlign: 'right', writingDirection: 'rtl',
    lineHeight: 23, marginVertical: 8,
  },
  empty: {
    color: '#8e95a2', textAlign: 'center', marginVertical: 20, lineHeight: 26,
  },
  btns: {
    flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, marginTop: 10,
  },
  btn: {
    backgroundColor: '#d4a518', borderRadius: 9,
    paddingVertical: 10, paddingHorizontal: 14,
  },
  btnLight: { backgroundColor: '#24262d' },
  btnDanger: { backgroundColor: '#b42318' },
  btnOff: { opacity: 0.5 },
  btnTxt: { color: '#fff', fontWeight: '700', fontSize: 13, textAlign: 'center' },
  btnTxtLight: { color: '#e4e7ec' },
});