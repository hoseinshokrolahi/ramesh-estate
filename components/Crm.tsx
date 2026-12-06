import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Button,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../lib/supabase';
import {
  normalizeDigits,
  parseClock,
  parseJalali,
  remindAtIso,
  tehranDateTime,
  tehranToUtcIso,
  todayJalali,
} from '../lib/jalali';
import {
  cancelReminder,
  initNotifications,
  scheduleVisitReminder,
  syncReminders,
} from '../lib/reminders';

type Deal = 'sale' | 'rent';
type VisitStatus = 'scheduled' | 'done' | 'cancelled';

type Customer = {
  id: string;
  full_name: string;
  phone: string | null;
  desired_deal: Deal;
  budget_sale_toman: number | null;
  deposit_cap_toman: number | null;
  rent_cap_toman: number | null;
  min_area_m2: number | null;
  bedrooms: number | null;
  single_unit: boolean | null;
  neighborhood: string;
  notes: string | null;
  visibility: 'private' | 'office';
};

type Prop = {
  id: string;
  title: string;
  deal_type: Deal;
  neighborhood: string;
};

type Visit = {
  id: string;
  customer_id: string;
  property_id: string;
  visit_at: string;
  remind_at: string;
  remind_minutes_before: number;
  status: VisitStatus;
  result: string | null;
  notification_id: string | null;
  customers?: any;
  properties?: any;
};

function rel(v: any): any {
  if (!v) return null;
  return Array.isArray(v) ? v[0] : v;
}

function err(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) {
    return String(e.message);
  }
  return 'خطای پیشبینینشده‌ای رخ داد.';
}

function toToman(input: string, multiplier: number): number | null {
  const n = normalizeDigits(input)
    .replace(/[,\u066C\s]/g, '')
    .replace(/\u066B/g, '.');
  if (!n) return null;
  if (!/^\d+(\.\d+)?$/.test(n)) {
    throw new Error('مبلغ رو عددی وارد کن؛ مثلاً ۲۵ یا ۲۵٫۵.');
  }
  const v = Math.round(Number(n) * multiplier);
  if (!Number.isSafeInteger(v)) throw new Error('مبلغ خیلی بزرگه.');
  return v;
}

function numOrNull(input: string, label: string): number | null {
  const n = normalizeDigits(input)
    .replace(/[,\u066C\s]/g, '')
    .replace(/\u066B/g, '.');
  if (!n) return null;
  if (!/^\d+(\.\d+)?$/.test(n)) {
    throw new Error(`${label} رو عددی وارد کن.`);
  }
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) {
    throw new Error(`${label} باید بزرگتر از صفر باشه.`);
  }
  return v;
}

function faNum(v: number | null | undefined): string {
  return v === null || v === undefined
    ? '—'
    : Number(v).toLocaleString('fa-IR');
}

function Field({
  label, value, onChange, placeholder,
  keyboard = 'default', multiline = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  keyboard?: 'default' | 'numeric' | 'decimal-pad' | 'phone-pad';
  multiline?: boolean;
}) {
  return (
    <View style={s.block}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        style={[s.input, multiline && s.multiline]}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor="#6e7685"
        keyboardType={keyboard}
        multiline={multiline}
      />
    </View>
  );
}

function Chip({
  label, active, onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[s.chip, active && s.chipOn]}
    >
      <Text style={[s.chipTxt, active && s.chipTxtOn]}>{label}</Text>
    </Pressable>
  );
}

export function CrmScreen() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [props, setProps] = useState<Prop[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notifyOk, setNotifyOk] = useState<boolean | null>(null);

  const [showCustomer, setShowCustomer] = useState(false);
  const [showVisit, setShowVisit] = useState(false);
  const [busy, setBusy] = useState(false);

  // --- فرم مشتری
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cDeal, setCDeal] = useState<Deal>('sale');
  const [cBudget, setCBudget] = useState('');
  const [cDeposit, setCDeposit] = useState('');
  const [cRent, setCRent] = useState('');
  const [cArea, setCArea] = useState('');
  const [cBedrooms, setCBedrooms] = useState('');
  const [cSingle, setCSingle] = useState(false);
  const [cNotes, setCNotes] = useState('');
  const [cOffice, setCOffice] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  // --- فرم بازدید
  const [vCustomer, setVCustomer] = useState<string | null>(null);
  const [vProperty, setVProperty] = useState<string | null>(null);
  const [vDate, setVDate] = useState(todayJalali());
  const [vTime, setVTime] = useState('16:00');
  const [vRemind, setVRemind] = useState(120);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [cRes, pRes, vRes] = await Promise.all([
        supabase
          .from('customers')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1000),

        supabase
          .from('properties')
          .select('id, title, deal_type, neighborhood')
          .eq('status', 'active')
          .limit(200),

        supabase
          .from('visits')
          .select(
            `id, customer_id, property_id, visit_at, remind_at,
             remind_minutes_before, status, result, notification_id,
             customers(full_name, phone), properties(title, neighborhood)`
          )
          .order('visit_at', { ascending: true })
          .limit(1000),
      ]);

      if (cRes.error) throw cRes.error;
      if (pRes.error) throw pRes.error;
      if (vRes.error) throw vRes.error;

      setCustomers((cRes.data ?? []) as Customer[]);
      setProps((pRes.data ?? []) as Prop[]);
      setVisits((vRes.data ?? []) as Visit[]);
    } catch (e) {
      setError(err(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void initNotifications().then(setNotifyOk).catch(() => setNotifyOk(false));
  }, [load]);

  function resetCustomerForm() {
    setCName(''); setCPhone(''); setCDeal('sale');
    setCBudget(''); setCDeposit(''); setCRent('');
    setCArea(''); setCBedrooms(''); setCSingle(false);
    setCNotes(''); setCOffice(false);
    setEditingCustomer(null);
  }

  function startEditCustomer(c: Customer) {
    const inUnit = (v: number | null, unit: number) =>
      v === null || v === undefined ? '' : String(Number(v) / unit);
    const txt = (v: number | null) =>
      v === null || v === undefined ? '' : String(v);

    setEditingCustomer(c);
    setCName(c.full_name);
    setCPhone(c.phone ?? '');
    setCDeal(c.desired_deal);
    setCBudget(inUnit(c.budget_sale_toman, 1_000_000_000));
    setCDeposit(inUnit(c.deposit_cap_toman, 1_000_000));
    setCRent(inUnit(c.rent_cap_toman, 1_000_000));
    setCArea(txt(c.min_area_m2));
    setCBedrooms(txt(c.bedrooms));
    setCSingle(c.single_unit === true);
    setCNotes(c.notes ?? '');
    setCOffice(c.visibility === 'office');
    setError('');
    setShowCustomer(true);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  async function saveCustomer() {
    setError('');
    if (!cName.trim()) {
      setError('نام مشتری الزامیه.');
      return;
    }
    try {
      const payload = {
        full_name: cName.trim(),
        phone: cPhone.trim() || null,
        desired_deal: cDeal,
        neighborhood: 'حکیمیه',
        budget_sale_toman:
          cDeal === 'sale' ? toToman(cBudget, 1_000_000_000) : null,
        deposit_cap_toman:
          cDeal === 'rent' ? toToman(cDeposit, 1_000_000) : null,
        rent_cap_toman:
          cDeal === 'rent' ? toToman(cRent, 1_000_000) : null,
        min_area_m2: numOrNull(cArea, 'حداقل متراژ'),
        bedrooms: numOrNull(cBedrooms, 'تعداد اتاق'),
        single_unit: cSingle ? true : null,
        notes: cNotes.trim() || null,
        visibility: cOffice ? 'office' : 'private',
      };

      setBusy(true);
      if (editingCustomer) {
        const { data: upd, error: upErr } = await supabase
          .from('customers')
          .update(payload)
          .eq('id', editingCustomer.id)
          .select('id');
        if (upErr) throw upErr;
        if (!upd || upd.length === 0) {
          throw new Error(
            'ذخیره انجام نشد. فقط ثبت‌کنندهٔ مشتری یا مدیر می‌تواند ویرایش کند.'
          );
        }
      } else {
        const { error: insErr } = await supabase
          .from('customers')
          .insert(payload);
        if (insErr) throw insErr;
      }

      resetCustomerForm();
      setShowCustomer(false);
      await load();
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy(false);
    }
  }

  function openVisitFor(customerId: string) {
    setVCustomer(customerId);
    setVProperty(null);
    setVDate(todayJalali());
    setVTime('16:00');
    setVRemind(120);
    setShowVisit(true);
    setError('');
  }

  async function saveVisit() {
    setError('');
    if (!vCustomer || !vProperty) {
      setError('هم مشتری و هم فایل رو انتخاب کن.');
      return;
    }

    try {
      const [jy, jm, jd] = parseJalali(vDate);
      const [hh, mm] = parseClock(vTime);

      const visitIso = tehranToUtcIso(jy, jm, jd, hh, mm);
      if (new Date(visitIso).getTime() <= Date.now()) {
        throw new Error('زمان بازدید باید در آینده باشه.');
      }
      const remindIso = remindAtIso(visitIso, vRemind);

      const { data: inserted, error: insErr } = await supabase
        .from('visits')
        .insert({
          customer_id: vCustomer,
          property_id: vProperty,
          visit_at: visitIso,
          remind_minutes_before: vRemind,
          remind_at: remindIso,
          status: 'scheduled',
        })
        .select('id')
        .single();

      if (insErr) throw insErr;

      const cust = customers.find((c) => c.id === vCustomer);
      const prop = props.find((p) => p.id === vProperty);

      if (notifyOk && new Date(remindIso).getTime() > Date.now()) {
        const nid = await scheduleVisitReminder({
          visitId: inserted.id,
          remindAt: remindIso,
          visitAt: visitIso,
          minutesBefore: vRemind,
          customerName: cust?.full_name ?? 'مشتری',
          propertyTitle: prop?.title ?? 'فایل',
        });

        if (nid) {
          await supabase
            .from('visits')
            .update({ notification_id: nid })
            .eq('id', inserted.id);
        }
      }

      setShowVisit(false);
      await load();

      Alert.alert(
        'بازدید ثبت شد ✅',
        `${tehranDateTime(visitIso)}\nیادآوری: ${vRemind} دقیقه قبل` +
          (notifyOk ? '' : '\n⚠️ دسترسی اعلان داده نشده؛ فقط تو دیتابیس ذخیره شد.')
      );
    } catch (e) {
      setError(err(e));
    }
  }

  async function changeStatus(v: Visit, status: VisitStatus) {
    setError('');
    try {
      if (status !== 'scheduled') {
        await cancelReminder(v.notification_id);
      }
      const { error: upErr } = await supabase
        .from('visits')
        .update({ status, notification_id: null })
        .eq('id', v.id);
      if (upErr) throw upErr;
      await load();
    } catch (e) {
      setError(err(e));
    }
  }

  async function resync() {
    setBusy(true);
    setError('');
    try {
      const ok = await initNotifications();
      setNotifyOk(ok);
      if (!ok) {
        Alert.alert(
          'اعلان',
          'دسترسی اعلان داده نشده. از تنظیمات گوشی اجازه بده و دوباره بزن.'
        );
        return;
      }
      const n = await syncReminders();
      await load();
      Alert.alert('یادآوریها', `${faNum(n)} یادآوری روی این گوشی تنظیم شد.`);
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive(c: Customer) {
    setError('');
    const next = (c as any).status === 'archived' ? 'active' : 'archived';
    const { error: upErr } = await supabase
      .from('customers')
      .update({ status: next })
      .eq('id', c.id);
    if (upErr) {
      setError(err(upErr));
      return;
    }
    await load();
  }

  const upcoming = visits.filter((v) => v.status === 'scheduled');
  const history = visits.filter((v) => v.status !== 'scheduled');

  return (
    <ScrollView
      ref={scrollRef}
      style={s.root}
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
    >
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>مشتریان و بازدیدها</Text>
          <Text style={s.hint}>حکیمیه · وقت تهران · تاریخ شمسی</Text>
        </View>
        <Button
          title="🔔 همگامسازی"
          color="#d4a518"
          disabled={busy || loading}
          onPress={() => void resync()}
        />
      </View>

      {notifyOk === false && (
        <Text style={s.warn}>
          دسترسی اعلان داده نشده. بازدیدها ذخیره میشن ولی زنگ نمیخورن.
        </Text>
      )}

      {!!error && <Text style={s.error}>{error}</Text>}
      {loading && <ActivityIndicator color="#d4a518" />}

      {/* ------------------------------------------------ مشتری جدید */}
      <View style={s.card}>
        <View style={s.row}>
          <Text style={s.subtitle}>
            {editingCustomer ? 'ویرایش مشتری' : 'مشتری جدید'}
          </Text>
          <Button
            title={showCustomer ? 'بستن' : '+ افزودن'}
            onPress={() => {
              if (showCustomer) resetCustomerForm();
              setShowCustomer(!showCustomer);
            }}
          />
        </View>

        {showCustomer && (
          <>
            <Field label="نام مشتری *" value={cName} onChange={setCName} />
            <Field label="شماره تماس" value={cPhone} onChange={setCPhone}
              keyboard="phone-pad" />

            <Text style={s.label}>نوع درخواست</Text>
            <View style={s.chips}>
              <Chip label="خرید" active={cDeal === 'sale'}
                onPress={() => setCDeal('sale')} />
              <Chip label="رهن و اجاره" active={cDeal === 'rent'}
                onPress={() => setCDeal('rent')} />
            </View>

            {cDeal === 'sale' ? (
              <>
                <Field label="سقف بودجه — میلیارد تومان" value={cBudget}
                  onChange={setCBudget} keyboard="decimal-pad"
                  placeholder="مثلاً ۲۵" />
                <Text style={s.hint}>۲۵ یعنی ۲۵ میلیارد تومان.</Text>
              </>
            ) : (
              <>
                <Field label="سقف رهن — میلیون تومان" value={cDeposit}
                  onChange={setCDeposit} keyboard="decimal-pad" />
                <Field label="سقف اجارهٔ ماهانه — میلیون تومان" value={cRent}
                  onChange={setCRent} keyboard="decimal-pad" />
              </>
            )}

            <Field label="حداقل متراژ" value={cArea} onChange={setCArea}
              keyboard="decimal-pad" placeholder="خالی = مهم نیست" />
            <Field label="تعداد اتاق" value={cBedrooms}
              onChange={setCBedrooms} keyboard="numeric" />

            <View style={s.row}>
              <Text style={s.rowText}>فقط تکواحدی</Text>
              <Switch value={cSingle} onValueChange={setCSingle} />
            </View>
            <View style={s.row}>
              <Text style={s.rowText}>قابل مشاهده برای کل دفتر</Text>
              <Switch value={cOffice} onValueChange={setCOffice} />
            </View>

            <Field label="یادداشت" value={cNotes} onChange={setCNotes}
              multiline />

            <Button title={busy ? 'در حال ذخیره...' : 'ذخیره مشتری'}
              color="#d4a518" disabled={busy}
              onPress={() => void saveCustomer()} />
          </>
        )}
      </View>

      {/* ------------------------------------------------ بازدید جدید */}
      <View style={s.card}>
        <View style={s.row}>
          <Text style={s.subtitle}>بازدید جدید</Text>
          <Button title={showVisit ? 'بستن' : '+ ثبت بازدید'}
            onPress={() => setShowVisit(!showVisit)} />
        </View>

        {showVisit && (
          <>
            <Text style={s.label}>مشتری</Text>
            <View style={s.chips}>
              {customers.length === 0 && (
                <Text style={s.hint}>اول یه مشتری اضافه کن.</Text>
              )}
              {customers.map((c) => (
                <Chip key={c.id} label={c.full_name}
                  active={vCustomer === c.id}
                  onPress={() => setVCustomer(c.id)} />
              ))}
            </View>

            <Text style={s.label}>فایل</Text>
            <View style={s.chips}>
              {props.length === 0 && (
                <Text style={s.hint}>فایل فعالی ثبت نشده.</Text>
              )}
              {props.map((p) => (
                <Chip key={p.id} label={p.title}
                  active={vProperty === p.id}
                  onPress={() => setVProperty(p.id)} />
              ))}
            </View>

            <Field label="تاریخ شمسی" value={vDate} onChange={setVDate}
              placeholder="۱۴۰۴/۰۶/۲۹" />
            <Field label="ساعت (تهران)" value={vTime} onChange={setVTime}
              placeholder="۱۶:۳۰" />

            <Text style={s.label}>یادآوری</Text>
            <View style={s.chips}>
              {[60, 120, 1440].map((m) => (
                <Chip key={m}
                  label={m === 1440 ? '۱ روز قبل' : `${m === 60 ? '۱' : '۲'} ساعت قبل`}
                  active={vRemind === m}
                  onPress={() => setVRemind(m)} />
              ))}
            </View>

            <Button title="ذخیره بازدید" color="#d4a518"
              disabled={busy} onPress={() => void saveVisit()} />
            <Text style={s.hint}>
              زنگ روی همین گوشی تنظیم میشه. با «🔔 همگامسازی» دوباره چک میشه.
            </Text>
          </>
        )}
      </View>

      {/* ------------------------------------------------ بازدیدهای آینده */}
      <View style={s.card}>
        <Text style={s.subtitle}>بازدیدهای پیشرو ({faNum(upcoming.length)})</Text>

        {upcoming.length === 0 && (
          <Text style={s.hint}>فعلاً بازدیدی برنامهریزی نشده.</Text>
        )}

        {upcoming.map((v) => (
          <View key={v.id} style={s.item}>
            <Text style={s.itemTitle}>
              {tehranDateTime(v.visit_at)}
            </Text>
            <Text style={s.line}>
              مشتری: {rel(v.customers)?.full_name ?? '—'}
              {'  ·  '}
              {rel(v.customers)?.phone ?? ''}
            </Text>
            <Text style={s.line}>
              فایل: {rel(v.properties)?.title ?? '—'}
            </Text>
            <Text style={s.hint}>
              یادآوری {faNum(v.remind_minutes_before)} دقیقه قبل
              {' · '}{tehranDateTime(v.remind_at)}
            </Text>

            <View style={s.chips}>
              <Chip label="انجام شد" active={false}
                onPress={() => void changeStatus(v, 'done')} />
              <Chip label="لغو" active={false}
                onPress={() => void changeStatus(v, 'cancelled')} />
            </View>
          </View>
        ))}
      </View>

      {/* ------------------------------------------------ سابقه */}
      {history.length > 0 && (
        <View style={s.card}>
          <Text style={s.subtitle}>سابقهٔ بازدیدها</Text>
          {history.map((v) => (
            <View key={v.id} style={s.item}>
              <Text style={s.itemTitle}>{tehranDateTime(v.visit_at)}</Text>
              <Text style={s.line}>
                {rel(v.customers)?.full_name ?? '—'} →{' '}
                {rel(v.properties)?.title ?? '—'}
              </Text>
              <Text style={s.hint}>
                وضعیت: {v.status === 'done' ? 'انجام شد' : 'لغو شد'}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* ------------------------------------------------ لیست مشتریها */}
      <View style={s.card}>
        <Text style={s.subtitle}>مشتریها ({faNum(customers.length)})</Text>

        {customers.length === 0 && (
          <Text style={s.hint}>هنوز مشتری ثبت نشده.</Text>
        )}

        {customers.map((c) => (
          <View key={c.id} style={s.item}>
            <Text style={s.itemTitle}>{c.full_name}</Text>
            <Text style={s.line}>📞 {c.phone || '—'}</Text>
            <Text style={s.line}>
              {c.desired_deal === 'sale'
                ? `بودجه: ${faNum(c.budget_sale_toman)} تومان`
                : `رهن تا ${faNum(c.deposit_cap_toman)} · اجاره تا ${faNum(c.rent_cap_toman)}`}
            </Text>
            <Text style={s.line}>
              متراژ از {faNum(c.min_area_m2)} · اتاق {faNum(c.bedrooms)}
              {' · '}{c.single_unit ? 'فقط تکواحدی' : 'فرقی نمیکند'}
            </Text>
            {!!c.notes && <Text style={s.hint}>{c.notes}</Text>}
            <Text style={s.hint}>
              {c.visibility === 'office' ? 'کل دفتر' : 'خصوصی + مدیر'}
            </Text>

            <Text style={s.hint}>
              بازدیدها: {faNum(visits.filter((v) => v.customer_id === c.id).length)}
              {(c as any).status === 'archived' ? '  ·  بایگانی‌شده' : ''}
            </Text>

            <Pressable onPress={() => startEditCustomer(c)}>
              <Text style={s.link}>ویرایش مشتری</Text>
            </Pressable>

            <Pressable onPress={() => openVisitFor(c.id)}>
              <Text style={s.link}>ثبت بازدید برای این مشتری ←</Text>
            </Pressable>

            <Pressable onPress={() => void toggleArchive(c)}>
              <Text style={s.link}>
                {(c as any).status === 'archived' ? 'فعال‌سازی مجدد' : 'بایگانی مشتری'}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0b0b0d' },
  page: { padding: 16, paddingBottom: 48 },
  header: {
    flexDirection: 'row-reverse', alignItems: 'center',
    gap: 10, marginBottom: 12,
  },
  title: {
    fontSize: 21, fontWeight: '700', color: '#ffffff', textAlign: 'right',
  },
  subtitle: {
    fontSize: 16, fontWeight: '700', color: '#f2f4f7',
    textAlign: 'right', marginBottom: 8,
  },
  card: {
    backgroundColor: '#16171b', borderRadius: 14, borderWidth: 1,
    borderColor: '#2a2d35', padding: 16, marginBottom: 14,
  },
  row: {
    flexDirection: 'row-reverse', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 8,
  },
  rowText: { flex: 1, textAlign: 'right', color: '#d0d5dd', fontSize: 15 },
  block: { marginBottom: 10 },
  label: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'right', marginBottom: 6,
  },
  input: {
    borderWidth: 1, borderColor: '#383c47', backgroundColor: '#16171b',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11,
    fontSize: 16, textAlign: 'right', writingDirection: 'rtl',
    color: '#f2f4f7',
  },
  multiline: { minHeight: 70, textAlignVertical: 'top' },
  hint: {
    fontSize: 12, color: '#8e95a2', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 21, marginVertical: 4,
  },
  warn: {
    fontSize: 13, color: '#f4c430', backgroundColor: '#2b2210',
    textAlign: 'right', writingDirection: 'rtl',
    padding: 12, borderRadius: 10, marginBottom: 12, lineHeight: 22,
  },
  error: {
    color: '#ff5a36', textAlign: 'right', writingDirection: 'rtl',
    lineHeight: 23, marginVertical: 10,
  },
  chips: {
    flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, marginBottom: 10,
  },
  chip: {
    backgroundColor: '#24262d', borderRadius: 9,
    paddingVertical: 8, paddingHorizontal: 12,
  },
  chipOn: { backgroundColor: '#d4a518' },
  chipTxt: { color: '#e4e7ec', fontWeight: '700', fontSize: 13 },
  chipTxtOn: { color: '#fff' },
  item: {
    borderTopWidth: 1, borderTopColor: '#24262d',
    paddingVertical: 12,
  },
  itemTitle: {
    fontSize: 15, fontWeight: '700', color: '#e5b822',
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 5,
  },
  line: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 22,
  },
  link: {
    fontSize: 13, color: '#e5b822', fontWeight: '700',
    textAlign: 'right', writingDirection: 'rtl', marginTop: 6,
  },
});