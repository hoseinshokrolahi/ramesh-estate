import './lib/webAlert';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Button,
  Dimensions,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import { VideoView, useVideoPlayer } from 'expo-video';

import { supabase } from './lib/supabase';
import { syncAllAlarms } from './lib/alarms';
import { NewPropertyForm, PropertyDetail } from './components/PropertyForm';
import { CrmScreen } from './components/Crm';
import { DealsScreen } from './components/Deals';
import { BrandHeader } from './components/About';
import { InboxScreen } from './components/Inbox';
import {
  AccountGate,
  AuthScreen,
  MembersScreen,
  useAccount,
} from './components/Auth';
import { SearchPanel, buildFileQuery, emptyFilters } from './components/Search';
import type { Deal, FileFilters } from './components/Search';
import {
  ORIENT_OPTIONS,
  PTYPE_OPTIONS,
  VACANCY_OPTIONS,
  labelOf,
  labelsOf,
} from './components/PropertyExtras';

type Member = {
  full_name: string;
  role: 'admin' | 'consultant';
  is_active: boolean;
};

type Property = {
  id: string;
  title: string;
  deal_type: Deal;
  property_type: string;
  neighborhood: string;
  zone: string | null;
  area_m2: number | null;
  land_area_m2: number | null;
  units_per_floor: number | null;
  sale_price_toman: number | null;
  deposit_toman: number | null;
  monthly_rent_toman: number | null;
  orientations: string[] | null;
  vacancy_status: string | null;
  exchange_allowed: boolean | null;
  shared_with: string[] | null;
};

type Viewer = {
  uri: string;
  kind: 'image' | 'video';
  mimeType: string;
};

type Tab = 'files' | 'inbox' | 'deals' | 'crm' | 'members';

const TABS: { key: Tab; label: string }[] = [
  { key: 'files', label: 'فایل‌ها' },
  { key: 'inbox', label: 'آگهی جدید' },
  { key: 'deals', label: 'قرارداد و کارکرد' },
  { key: 'crm', label: 'مشتری و بازدید' },
];

const PAGE_SIZE = 50;

const SELECT_COLS = `
  id, title, deal_type, property_type, neighborhood, zone,
  area_m2, land_area_m2, units_per_floor,
  sale_price_toman, deposit_toman, monthly_rent_toman,
  orientations, vacancy_status, exchange_allowed, shared_with
`;

function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as any).message);
  }
  return 'خطای پیش‌بینی‌نشده‌ای رخ داد.';
}

function faNum(v: number | null | undefined): string {
  return v === null || v === undefined
    ? 'نامشخص'
    : Number(v).toLocaleString('fa-IR');
}

function money(v: number | null): string {
  return v === null ? 'نامشخص' : `${faNum(v)} تومان`;
}

async function signOut() {
  try {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
  } catch (error) {
    Alert.alert('خطا در خروج', errorMessage(error));
  }
}

function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function login() {
    if (!email.trim() || !password) {
      setError('ایمیل و رمز عبور را وارد کن.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { error: loginError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (loginError) throw loginError;
    } catch (e) {
      const m = errorMessage(e);
      setError(m === 'Invalid login credentials' ? 'ایمیل یا رمز عبور درست نیست.' : m);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.login}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Text style={styles.title}>املاک رامش</Text>
      <Text style={styles.hint}>با ایمیل و رمز حساب دفتر وارد شو.</Text>

      <Text style={styles.label}>ایمیل</Text>
      <TextInput
        style={[styles.input, styles.ltr]}
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
      />

      <Text style={styles.label}>رمز عبور</Text>
      <TextInput
        style={[styles.input, styles.ltr]}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
      />

      {!!error && <Text style={styles.error}>{error}</Text>}

      <Button
        title={busy ? 'در حال ورود...' : 'ورود'}
        color="#d4a518"
        onPress={() => void login()}
        disabled={busy}
      />
    </KeyboardAvoidingView>
  );
}

function VideoViewer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
  });

  return (
    <VideoView
      player={player}
      style={styles.fullImage}
      nativeControls
      contentFit="contain"
    />
  );
}

function FilesScreen({ userId }: { userId: string }) {
  const [member, setMember] = useState<Member | null>(null);
  const [deal, setDeal] = useState<Deal>('sale');
  const [filters, setFilters] = useState<FileFilters>(emptyFilters('sale'));
  const [rows, setRows] = useState<Property[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [showSearch, setShowSearch] = useState(true);
  const [selected, setSelected] = useState<Property | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  const offset = useRef(0);
  const requestNumber = useRef(0);

  useEffect(() => {
    return () => {
      requestNumber.current += 1;
    };
  }, []);

  const loadFiles = useCallback(
    async (reset: boolean, f: FileFilters) => {
      const request = ++requestNumber.current;
      const from = reset ? 0 : offset.current;

      setLoading(true);
      setError('');

      if (reset) {
        offset.current = 0;
        setRows([]);
        setTotal(0);
      }

      try {
        const { data: memberData, error: memberError } = await supabase
          .from('office_users')
          .select('full_name, role, is_active')
          .eq('user_id', userId)
          .maybeSingle();

        if (request !== requestNumber.current) return;
        if (memberError) throw memberError;

        if (!memberData || !memberData.is_active) {
          throw new Error('برای این حساب، عضویت فعال دفتر ثبت نشده است.');
        }
        setMember(memberData as Member);

        const { data, count, error: queryError } = await buildFileQuery(f, SELECT_COLS)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, from + PAGE_SIZE - 1);

        if (request !== requestNumber.current) return;
        if (queryError) throw queryError;

        const batch = (data ?? []) as Property[];
        offset.current = from + batch.length;
        setTotal(count ?? 0);

        setRows((prev) => {
          if (reset) return batch;
          return [...prev, ...batch.filter((b) => !prev.some((p) => p.id === b.id))];
        });
      } catch (e) {
        if (request !== requestNumber.current) return;
        setError(errorMessage(e));
        setRows([]);
        setTotal(0);
        offset.current = 0;
      } finally {
        if (request === requestNumber.current) setLoading(false);
      }
    },
    [userId]
  );

  useEffect(() => {
    void loadFiles(true, filters);
  }, [filters, loadFiles]);

  function changeDeal(d: Deal) {
    if (d === deal) return;
    setDeal(d);
    setFilters(emptyFilters(d));
  }

  const hasMore = rows.length < total;

  return (
    <>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={loading && rows.length > 0}
        onRefresh={() => void loadFiles(true, filters)}
        ListHeaderComponent={
          <View>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>فایلینگ حکیمیه</Text>
                {member && (
                  <Text style={styles.hint}>
                    {member.full_name} — {member.role === 'admin' ? 'مدیر دفتر' : 'مشاور'}
                  </Text>
                )}
              </View>
              <Button title="خروج" onPress={() => void signOut()} />
            </View>

            <View style={styles.row}>
              {(['sale', 'rent'] as Deal[]).map((d) => (
                <Pressable
                  key={d}
                  onPress={() => changeDeal(d)}
                  style={[styles.tab, deal === d && styles.activeTab]}
                >
                  <Text style={[styles.tabText, deal === d && styles.activeTabText]}>
                    {d === 'sale' ? 'خرید و فروش' : 'رهن و اجاره'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={{ marginBottom: 12 }}>
              <Button
                title="ثبت فایل جدید"
                color="#d4a518"
                disabled={loading}
                onPress={() => setShowForm(true)}
              />
            </View>

            <View style={styles.card}>
              <View style={styles.row}>
                <Text style={[styles.subtitle, { flex: 1 }]}>جستجو</Text>
                <Button
                  title={showSearch ? 'بستن' : 'باز کردن'}
                  onPress={() => setShowSearch((v) => !v)}
                />
              </View>

              {showSearch && (
                <SearchPanel
                  key={deal}
                  deal={deal}
                  onApply={(f) => setFilters({ ...f })}
                />
              )}
            </View>

            {!!error && <Text style={styles.error}>{error}</Text>}
            {!error && (
              <Text style={styles.hint}>
                نمایش {faNum(rows.length)} از {faNum(total)} فایل
              </Text>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setSelected(item)}
            style={[
              styles.card,
              (item.shared_with ?? []).includes(userId) && {
                borderColor: '#e5b822',
                borderWidth: 2,
              },
            ]}
          >
            {(item.shared_with ?? []).includes(userId) && (
              <Text
                style={{
                  color: '#e5b822',
                  fontWeight: '700',
                  fontSize: 13,
                  textAlign: 'right',
                  writingDirection: 'rtl',
                  marginBottom: 6,
                }}
              >
                ★ مدیر این فایل را برای شما گذاشته است
              </Text>
            )}
            {member?.role === 'admin' &&
              (item.shared_with ?? []).length > 0 && (
                <Text style={styles.hint}>
                  ویژهٔ {faNum((item.shared_with ?? []).length)} مشاور انتخابی
                </Text>
              )}
            <Text style={styles.subtitle}>{item.title}</Text>

            <Text style={styles.text}>
              نوع: {labelOf(PTYPE_OPTIONS, item.property_type)}
              {item.zone ? `  ·  ${item.zone}` : ''}
            </Text>

            {item.area_m2 !== null && (
              <Text style={styles.text}>
                متراژ بنا: {faNum(item.area_m2)} متر · واحد در طبقه: {faNum(item.units_per_floor)}
              </Text>
            )}

            {item.land_area_m2 !== null && (
              <Text style={styles.text}>مساحت زمین: {faNum(item.land_area_m2)} متر</Text>
            )}

            {!!item.orientations && item.orientations.length > 0 && (
              <Text style={styles.text}>
                جهت: {labelsOf(ORIENT_OPTIONS, item.orientations)}
              </Text>
            )}

            {item.deal_type === 'sale' ? (
              <Text style={styles.price}>قیمت: {money(item.sale_price_toman)}</Text>
            ) : (
              <>
                <Text style={styles.price}>رهن: {money(item.deposit_toman)}</Text>
                <Text style={styles.price}>اجاره: {money(item.monthly_rent_toman)}</Text>
              </>
            )}

            <Text style={styles.hint}>
              تخلیه: {labelOf(VACANCY_OPTIONS, item.vacancy_status)} · معاوضه:{' '}
              {item.exchange_allowed === null
                ? 'نامشخص'
                : item.exchange_allowed
                ? 'دارد'
                : 'ندارد'}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="large" color="#d4a518" style={{ marginTop: 24 }} />
          ) : !error ? (
            <Text style={styles.empty}>برای این جستجو فایل فعالی پیدا نشد.</Text>
          ) : null
        }
        ListFooterComponent={
          hasMore ? (
            <Button
              title={loading ? 'در حال دریافت...' : 'نمایش بیشتر'}
              disabled={loading}
              onPress={() => void loadFiles(false, filters)}
            />
          ) : null
        }
      />

      <Modal
        visible={showForm}
        animationType="slide"
        onRequestClose={() => setShowForm(false)}
      >
        <SafeAreaView style={styles.safe}>
          <NewPropertyForm
            defaultDeal={deal}
            onClose={() => setShowForm(false)}
            onSaved={() => {
              setShowForm(false);
              void loadFiles(true, filters);
            }}
          />
        </SafeAreaView>
      </Modal>

      <Modal
        visible={selected !== null && viewer === null}
        animationType="slide"
        onRequestClose={() => setSelected(null)}
      >
        <SafeAreaView style={styles.safe}>
          <PropertyDetail
            propertyId={selected?.id ?? null}
            onClose={() => setSelected(null)}
            onChanged={() => {
              setSelected(null);
              void loadFiles(true, filters);
            }}
            onOpenMedia={(uri, kind, mimeType) => {
              setError('');
              setViewer({ uri, kind, mimeType });
            }}
          />
        </SafeAreaView>
      </Modal>

      <Modal
        visible={viewer !== null}
        animationType="fade"
        onRequestClose={() => setViewer(null)}
      >
        <SafeAreaView style={styles.viewerSafe}>
          <View style={styles.viewerBar}>
            <Pressable onPress={() => setViewer(null)} style={styles.viewerClose}>
              <Text style={styles.viewerCloseTxt}>✕ بستن</Text>
            </Pressable>
            <Text style={styles.viewerMime}>{viewer?.mimeType || 'نوع نامشخص'}</Text>
          </View>

          {viewer?.kind === 'image' ? (
            <Image
              source={{ uri: viewer.uri }}
              style={styles.fullImage}
              resizeMode="contain"
              onError={(e) =>
                Alert.alert(
                  'عکس بارگذاری نشد',
                  String(e?.nativeEvent?.error ?? 'لینک منقضی یا نامعتبر')
                )
              }
            />
          ) : viewer ? (
            <VideoViewer uri={viewer.uri} />
          ) : null}

          {viewer?.kind === 'video' && (
            <Pressable
              onPress={() =>
                void Linking.openURL(viewer.uri).catch((e) =>
                  Alert.alert('پخش‌کنندهٔ گوشی', errorMessage(e))
                )
              }
            >
              <Text style={styles.viewerCaption}>
                اگر بالا نیامد: پخش با پخش‌کنندهٔ گوشی ↗
              </Text>
            </Pressable>
          )}

          <Text style={styles.viewerCaption}>
            {viewer?.kind === 'image' ? 'عکس واحد' : 'فیلم واحد'}
            {' · '}«بستن» برمی‌گرداند به جزئیات
          </Text>
        </SafeAreaView>
      </Modal>
    </>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>('files');
  const account = useAccount(session?.user.id ?? null);

  useEffect(() => {
    setTab('files');
  }, [session?.user.id]);

  useEffect(() => {
    let alive = true;

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!alive) return;
        setSession(data.session);
        setReady(true);
      })
      .catch(() => {
        if (alive) setReady(true);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, current) => {
      if (!alive) return;
      setSession(current);
      setReady(true);
    });

    function handleAppState(state: string) {
      if (Platform.OS === 'web') return;
      if (state === 'active') supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    }

    handleAppState(AppState.currentState);
    const listener = AppState.addEventListener('change', handleAppState);

    return () => {
      alive = false;
      subscription.unsubscribe();
      listener.remove();
      if (Platform.OS !== 'web') supabase.auth.stopAutoRefresh();
    };
  }, []);

  // با هر ورود، یادآوری بازدیدها و هشدار قراردادها دوباره تنظیم می‌شوند
  useEffect(() => {
    if (!session?.user.id) return;
    void syncAllAlarms().catch((e) => console.warn('alarm sync:', e));
  }, [session?.user.id]);

  if (!ready) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.safe}>
          <ActivityIndicator size="large" color="#d4a518" />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safe}>
        {session && account.status !== 'active' ? (
          <AccountGate account={account} />
        ) : session ? (
          <View style={{ flex: 1 }}>
            <BrandHeader />
            <View style={styles.topTabs}>
              {(account.member?.role === 'admin'
                ? [...TABS, { key: 'members' as Tab, label: 'مشاورها' }]
                : TABS
              ).map((t) => (
                <Pressable
                  key={t.key}
                  onPress={() => setTab(t.key)}
                  style={[styles.topTab, tab === t.key && styles.topTabOn]}
                >
                  <Text style={[styles.topTabTxt, tab === t.key && styles.topTabTxtOn]}>
                    {t.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {tab === 'files' && (
              <FilesScreen key={session.user.id} userId={session.user.id} />
            )}
            {tab === 'inbox' && <InboxScreen />}
            {tab === 'deals' && <DealsScreen />}
            {tab === 'crm' && <CrmScreen />}
            {tab === 'members' && account.member?.role === 'admin' && (
              <MembersScreen />
            )}
          </View>
        ) : (
          <AuthScreen />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0b0b0d' },
  page: { padding: 16, paddingBottom: 40 },
  login: { flex: 1, justifyContent: 'center', padding: 24 },
  title: {
    fontSize: 22, fontWeight: '700', color: '#ffffff',
    textAlign: 'right', marginBottom: 8,
  },
  subtitle: {
    fontSize: 16, fontWeight: '700', color: '#f2f4f7',
    textAlign: 'right', marginBottom: 8,
  },
  text: {
    fontSize: 15, color: '#d0d5dd', textAlign: 'right',
    writingDirection: 'rtl', marginBottom: 6,
  },
  label: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'right', marginBottom: 6, marginTop: 8,
  },
  hint: {
    fontSize: 13, color: '#8e95a2', textAlign: 'right',
    writingDirection: 'rtl', marginBottom: 12, lineHeight: 22,
  },
  input: {
    borderWidth: 1, borderColor: '#383c47', backgroundColor: '#16171b',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12,
    marginBottom: 12, fontSize: 16, textAlign: 'right',
    writingDirection: 'rtl', color: '#f2f4f7',
  },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
  row: {
    flexDirection: 'row-reverse', alignItems: 'center', gap: 10, marginBottom: 12,
  },
  tab: {
    flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: '#24262d',
  },
  activeTab: { backgroundColor: '#d4a518' },
  tabText: { textAlign: 'center', color: '#e4e7ec', fontWeight: '700' },
  activeTabText: { color: '#fff' },
  card: {
    padding: 16, backgroundColor: '#16171b', borderRadius: 14,
    borderWidth: 1, borderColor: '#2a2d35', marginBottom: 14,
  },
  price: {
    color: '#e5b822', fontSize: 16, fontWeight: '700',
    textAlign: 'right', writingDirection: 'rtl', marginTop: 6,
  },
  error: {
    color: '#ff5a36', textAlign: 'right', writingDirection: 'rtl',
    marginVertical: 12, lineHeight: 24,
  },
  empty: {
    color: '#8e95a2', textAlign: 'center', marginTop: 28, lineHeight: 26,
  },
  topTabs: {
    flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingVertical: 8,
    backgroundColor: '#16171b', borderBottomWidth: 1, borderBottomColor: '#2a2d35',
  },
  topTab: {
    flexGrow: 1, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#24262d',
  },
  topTabOn: { backgroundColor: '#d4a518' },
  topTabTxt: {
    textAlign: 'center', color: '#e4e7ec', fontWeight: '700', fontSize: 12,
  },
  topTabTxtOn: { color: '#fff' },
  viewerSafe: { flex: 1, backgroundColor: '#0b0f10' },
  viewerBar: {
    flexDirection: 'row-reverse', alignItems: 'center',
    justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8,
  },
  viewerClose: {
    backgroundColor: '#1f2d2f', borderRadius: 9,
    paddingVertical: 10, paddingHorizontal: 16,
  },
  viewerCloseTxt: { color: '#fff', fontWeight: '700', fontSize: 15 },
  viewerMime: { color: '#9fb3b6', fontSize: 11 },
  fullImage: {
    width: Dimensions.get('window').width,
    height: Dimensions.get('window').height - 130,
    alignSelf: 'center',
  },
  viewerCaption: {
    color: '#9fb3b6', textAlign: 'center', fontSize: 12,
    paddingVertical: 8, writingDirection: 'rtl',
  },
});