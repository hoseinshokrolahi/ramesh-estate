// components/Inbox.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { supabase } from '../lib/supabase';
import { tehranDateTime } from '../lib/jalali';
import { NewPropertyForm } from './PropertyForm';

// نام تابع سرور در Supabase
const FETCH_FUNCTION = 'dynamic-service';

type Deal = 'sale' | 'rent';
type Kind = 'owner' | 'unchecked' | 'agent';

type Listing = {
  id: string;
  source: string;
  deal_type: Deal;
  title: string;
  details: string | null;
  description: string | null;
  image_url: string | null;
  url: string;
  advertiser: 'owner' | 'agent' | null;
  agent_reason: string | null;
  first_seen: string;
};

type LastRun = { ran_at: string; note: string | null };

const COLS =
  'id, source, deal_type, title, details, description, image_url, url, ' +
  'advertiser, agent_reason, first_seen';

const KINDS: { key: Kind; label: string; hint: string }[] = [
  {
    key: 'owner',
    label: 'مالک',
    hint: 'آگهی‌هایی که در متنشان نشانه‌ای از مشاور املاک نبود.',
  },
  {
    key: 'unchecked',
    label: 'بررسی‌نشده',
    hint: 'متن این آگهی‌ها هنوز خوانده نشده است.',
  },
  {
    key: 'agent',
    label: 'املاک',
    hint: 'آگهی‌های کنار گذاشته‌شده. دلیل زیر هر آگهی نوشته شده است.',
  },
];

const SOURCE_NAMES: Record<string, string> = {
  divar: 'دیوار',
  sheypoor: 'شیپور',
};

function sourceName(l: Listing): string {
  return SOURCE_NAMES[l.source] ?? l.source;
}

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

function toLatin(s: string): string {
  return s
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));
}

function tomanIn(segment: string): number | null {
  const digits = toLatin(segment).replace(/[^\d]/g, '');
  if (!digits) return null;
  const v = Number(digits);
  return Number.isSafeInteger(v) && v > 0 ? v : null;
}

// قیمت و متراژ را از متن فهرست آگهی جدا می‌کند
function parseListing(l: Listing) {
  let sale: number | null = null;
  let deposit: number | null = null;
  let rent: number | null = null;
  const priceParts: string[] = [];

  for (const raw of (l.details ?? '').split('|')) {
    const seg = raw.trim();
    if (!seg) continue;

    const hasToman = seg.includes('تومان');
    if (hasToman || seg.includes('توافقی') || seg.includes('مجانی')) {
      priceParts.push(seg);
    }
    if (!hasToman) continue;

    const v = tomanIn(seg);
    if (v === null) continue;

    if (seg.includes('اجاره')) rent = v;
    else if (seg.includes('ودیعه') || seg.includes('رهن')) deposit = v;
    else if (l.deal_type === 'sale') sale = v;
  }

  const m = /(\d{2,4})\s*متر/.exec(toLatin(l.title));

  return {
    sale,
    deposit,
    rent,
    area: m ? m[1] : '',
    priceText: priceParts.join(' · '),
  };
}

function unitStr(v: number | null, unit: number): string {
  return v === null ? '' : String(v / unit);
}

// مقدارهای اولیهٔ فرم ثبت فایل (فروش به میلیارد، رهن و اجاره به میلیون)
function initialOf(l: Listing) {
  const p = parseListing(l);
  const text = (l.description ?? '').trim().slice(0, 1500);
  const link = `آگهی ${sourceName(l)}: ${l.url}`;

  return {
    title: l.title,
    area: p.area,
    sale: unitStr(p.sale, 1_000_000_000),
    deposit: unitStr(p.deposit, 1_000_000),
    rent: unitStr(p.rent, 1_000_000),
    description: text ? `${text}\n\n${link}` : link,
    sourceUrl: l.url,
  };
}

function errText(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) {
    return String((e as any).message);
  }
  return 'خطای پیش‌بینی‌نشده‌ای رخ داد.';
}

function fa(n: number): string {
  return Number(n).toLocaleString('fa-IR');
}

function Btn({
  label, onPress, light, disabled,
}: {
  label: string;
  onPress: () => void;
  light?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[s.btn, light && s.btnLight, disabled && s.btnOff]}
    >
      <Text style={[s.btnTxt, light && s.btnTxtLight]}>{label}</Text>
    </Pressable>
  );
}

export function InboxScreen() {
  const [deal, setDeal] = useState<Deal>('sale');
  const [kind, setKind] = useState<Kind>('owner');
  const [rows, setRows] = useState<Listing[]>([]);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [adding, setAdding] = useState<Listing | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);

  const requestNumber = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestNumber.current;
    setLoading(true);
    setError('');

    try {
      let q: any = supabase
        .from('inbox_listings')
        .select(COLS)
        .eq('deal_type', deal);

      if (kind === 'owner') q = q.eq('advertiser', 'owner');
      else if (kind === 'agent') q = q.eq('advertiser', 'agent');
      else q = q.is('advertiser', null);

      const [lRes, rRes, pRes] = await Promise.all([
        q
          .order('first_seen', { ascending: false })
          .order('id', { ascending: false })
          .limit(200),
        supabase
          .from('inbox_runs')
          .select('ran_at, note')
          .order('ran_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('properties')
          .select('source_url')
          .not('source_url', 'is', null)
          .limit(2000),
      ]);

      if (request !== requestNumber.current) return;
      if (lRes.error) throw lRes.error;

      setRows((lRes.data ?? []) as Listing[]);
      setLastRun((rRes.data ?? null) as LastRun | null);

      if (!pRes.error) {
        setAdded(
          new Set((pRes.data ?? []).map((p: any) => String(p.source_url)))
        );
      }
    } catch (e) {
      if (request === requestNumber.current) setError(errText(e));
    } finally {
      if (request === requestNumber.current) setLoading(false);
    }
  }, [deal, kind]);

  useEffect(() => {
    void load();
  }, [load]);

  async function fetchNow() {
    setBusy(true);
    setError('');
    setInfo('');

    try {
      const { data, error: e } = await supabase.functions.invoke(
        FETCH_FUNCTION,
        { body: {} }
      );
      if (e) throw e;

      if (data?.skipped) {
        setInfo(data.message ?? 'چند دقیقه پیش دریافت انجام شده است.');
      } else {
        const results = (data?.results ?? []) as any[];
        const fresh = results.reduce(
          (sum, r) => sum + Number(r?.new ?? 0),
          0
        );
        const c = data?.checked ?? {};

        let msg =
          `${fa(fresh)} آگهی تازه دریافت شد. ` +
          `بررسی متن: ${fa(Number(c.owner ?? 0))} مالک، ` +
          `${fa(Number(c.agent ?? 0))} املاک.`;

        if (Number(c.remaining ?? 0) > 0) {
          msg += ` ${fa(Number(c.remaining))} آگهی هنوز بررسی نشده است.`;
        }
        setInfo(msg);

        if (results.some((r) => !r.found)) {
          setError(
            'دیوار برای یکی از بخش‌ها آگهی برنگرداند. چند دقیقه بعد دوباره امتحان کن.'
          );
        }
      }
      await load();
    } catch {
      setError('دریافت انجام نشد. چند دقیقه بعد دوباره امتحان کن.');
    } finally {
      setBusy(false);
    }
  }

  // اولین مشاوری که تشخیص بدهد، آگهی را برای همه به بخش «املاک» می‌فرستد
  async function markAgent(item: Listing) {
    // لمس اول فقط تأیید می‌خواهد
    if (confirmId !== item.id) {
      setConfirmId(item.id);
      return;
    }

    setMarking(true);
    setError('');
    setInfo('');
    try {
      const { error: rpcError } = await supabase.rpc('mark_listing_agent', {
        p_id: item.id,
      });
      if (rpcError) throw rpcError;

      setRows((prev) => prev.filter((r) => r.id !== item.id));
      setInfo('آگهی برای همهٔ مشاورها به بخش «املاک» رفت.');
    } catch (e) {
      setError(errText(e));
    } finally {
      setConfirmId(null);
      setMarking(false);
    }
  }

  const kindInfo = KINDS.find((k) => k.key === kind);

  return (
    <>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={s.page}
        refreshing={loading && rows.length > 0}
        onRefresh={() => void load()}
        ListHeaderComponent={
          <View>
            <Text style={s.title}>آگهی‌های مالکی حکیمیه</Text>

            <View style={s.tabs}>
              {(['sale', 'rent'] as Deal[]).map((d) => (
                <Pressable
                  key={d}
                  onPress={() => {
                    if (d === deal) return;
                    setRows([]);
                    setDeal(d);
                  }}
                  style={[s.tab, deal === d && s.tabOn]}
                >
                  <Text style={[s.tabTxt, deal === d && s.tabTxtOn]}>
                    {d === 'sale' ? 'فروش' : 'اجاره'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={s.kinds}>
              {KINDS.map((k) => (
                <Pressable
                  key={k.key}
                  onPress={() => {
                    if (k.key === kind) return;
                    setRows([]);
                    setKind(k.key);
                  }}
                  style={[s.kind, kind === k.key && s.kindOn]}
                >
                  <Text style={[s.kindTxt, kind === k.key && s.kindTxtOn]}>
                    {k.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Btn
              label={
                busy
                  ? 'در حال دریافت و بررسی (تا یک دقیقه)...'
                  : 'دریافت آگهی‌های جدید'
              }
              disabled={busy}
              onPress={() => void fetchNow()}
            />

            <Text style={s.small}>
              {lastRun
                ? `آخرین دریافت: ${tehranDateTime(lastRun.ran_at)}`
                : 'هنوز دریافتی انجام نشده است.'}
            </Text>
            {!!lastRun?.note && (
              <Text style={s.warn}>آخرین دریافت کامل انجام نشد.</Text>
            )}

            {!!info && <Text style={s.info}>{info}</Text>}
            {!!error && <Text style={s.error}>{error}</Text>}

            <Text style={s.small}>
              {fa(rows.length)} آگهی · {kindInfo?.hint}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const p = parseListing(item);
          const isAdded = added.has(item.url);

          return (
            <View style={s.card}>
              <View style={s.cardRow}>
                {!!item.image_url && (
                  <Image source={{ uri: item.image_url }} style={s.thumb} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={s.itemTitle}>{item.title}</Text>
                  {!!p.priceText && <Text style={s.price}>{p.priceText}</Text>}
                  <Text style={s.small}>
                    {sourceName(item)} · دریافت: {tehranDateTime(item.first_seen)}
                  </Text>
                </View>
              </View>

              {!!item.description && (
                <Text style={s.desc} numberOfLines={4}>
                  {item.description}
                </Text>
              )}

              {item.advertiser === 'agent' && !!item.agent_reason && (
                <Text style={s.warn}>دلیل: {item.agent_reason}</Text>
              )}
              {isAdded && <Text style={s.added}>در فایل‌ها ثبت شده است</Text>}

              <View style={s.btns}>
                {!isAdded && (
                  <Btn
                    label="افزودن به فایل‌های من"
                    onPress={() => setAdding(item)}
                  />
                )}
                <Btn
                  label={`دیدن در ${sourceName(item)}`}
                  light
                  onPress={() =>
                    void Linking.openURL(item.url).catch(() =>
                      setError('لینک آگهی باز نشد.')
                    )
                  }
                />
                {item.advertiser !== 'agent' && (
                  <Btn
                    label={
                      confirmId === item.id
                        ? 'مطمئنی؟ دوباره بزن'
                        : 'این آگهی املاک است'
                    }
                    light={confirmId !== item.id}
                    disabled={marking}
                    onPress={() => void markAgent(item)}
                  />
                )}
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator
              size="large"
              color="#d4a518"
              style={{ marginTop: 24 }}
            />
          ) : (
            <Text style={s.empty}>آگهی‌ای در این بخش نیست.</Text>
          )
        }
      />

      <Modal
        visible={adding !== null}
        animationType="slide"
        onRequestClose={() => setAdding(null)}
      >
        <SafeAreaView style={s.root}>
          {adding && (
            <NewPropertyForm
              key={adding.id}
              defaultDeal={adding.deal_type}
              initial={initialOf(adding)}
              onClose={() => setAdding(null)}
              onSaved={() => {
                const url = adding.url;
                setAdded((prev) => new Set(prev).add(url));
                setAdding(null);
              }}
            />
          )}
        </SafeAreaView>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0b0b0d' },
  page: { padding: 16, paddingBottom: 48 },
  title: {
    fontSize: 20, fontWeight: '700', color: '#ffffff',
    textAlign: 'right', marginBottom: 10,
  },
  tabs: { flexDirection: 'row-reverse', gap: 10, marginBottom: 8 },
  tab: {
    flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: '#24262d',
  },
  tabOn: { backgroundColor: '#d4a518' },
  tabTxt: { textAlign: 'center', color: '#e4e7ec', fontWeight: '700' },
  tabTxtOn: { color: '#fff' },
  kinds: { flexDirection: 'row-reverse', gap: 8, marginBottom: 10 },
  kind: {
    flex: 1, paddingVertical: 8, borderRadius: 9,
    borderWidth: 1, borderColor: '#383c47', backgroundColor: '#16171b',
  },
  kindOn: { backgroundColor: '#e03418', borderColor: '#e5b822' },
  kindTxt: {
    textAlign: 'center', color: '#e4e7ec', fontWeight: '700', fontSize: 13,
  },
  kindTxtOn: { color: '#fff' },
  card: {
    backgroundColor: '#16171b', borderRadius: 14, borderWidth: 1,
    borderColor: '#2a2d35', padding: 14, marginBottom: 12,
  },
  cardRow: { flexDirection: 'row-reverse', gap: 12 },
  thumb: {
    width: 84, height: 84, borderRadius: 10, backgroundColor: '#24262d',
  },
  itemTitle: {
    fontSize: 15, fontWeight: '700', color: '#f2f4f7',
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 4,
  },
  price: {
    fontSize: 14, fontWeight: '700', color: '#e5b822',
    textAlign: 'right', writingDirection: 'rtl', lineHeight: 23,
  },
  desc: {
    fontSize: 13, color: '#d0d5dd', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 23, marginTop: 8,
  },
  small: {
    fontSize: 12, color: '#8e95a2', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 21, marginTop: 4,
  },
  warn: {
    fontSize: 12, color: '#f4c430', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 21, marginTop: 4,
  },
  added: {
    fontSize: 12, color: '#e5b822', fontWeight: '700',
    textAlign: 'right', writingDirection: 'rtl', marginTop: 4,
  },
  info: {
    fontSize: 13, color: '#e5b822', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 23, marginTop: 6,
  },
  error: {
    fontSize: 13, color: '#ff5a36', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 23, marginTop: 6,
  },
  empty: {
    color: '#8e95a2', textAlign: 'center', marginTop: 28, lineHeight: 26,
  },
  btns: {
    flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, marginTop: 10,
  },
  btn: {
    backgroundColor: '#d4a518', borderRadius: 9,
    paddingVertical: 10, paddingHorizontal: 12,
  },
  btnLight: { backgroundColor: '#24262d' },
  btnOff: { opacity: 0.5 },
  btnTxt: { color: '#fff', fontWeight: '700', fontSize: 13, textAlign: 'center' },
  btnTxtLight: { color: '#e4e7ec' },
});