import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../lib/supabase';
import { jalaliFromUtc } from '../lib/jalali';
import { BrandBanner } from './About';

const APP_JSON = require('../app.json');
const SLUG = String(APP_JSON?.expo?.slug ?? '');
const APP_TITLE = String(APP_JSON?.expo?.name ?? 'املاک رامش');
const IS_PAS = SLUG.includes('pas') || APP_TITLE.includes('پاس');
const IS_PISHTAZ = SLUG.includes('pishtaz') || APP_TITLE.includes('پیشتاز');

const T = IS_PAS
  ? { bg: '#0d0d10', card: '#18191e', border: '#3a3f4b', primary: '#ff6b00', title: '#f2f4f7', text: '#c8cfd8', muted: '#949da8', light: '#262830', lightTxt: '#d4dae2' }
  : IS_PISHTAZ
  ? { bg: '#f3f6f7', card: '#fff', border: '#cfdbdf', primary: '#0e7fa6', title: '#0c3547', text: '#263c43', muted: '#647780', light: '#e0e9eb', lightTxt: '#1f4a60' }
  : { bg: '#f3f6f7', card: '#fff', border: '#cfdbdf', primary: '#0f766e', title: '#123a38', text: '#263c43', muted: '#647780', light: '#e0e9eb', lightTxt: '#244b49' };

export type Member = {
  user_id: string;
  full_name: string;
  email?: string | null;
  role: 'admin' | 'consultant';
  is_active: boolean;
  must_change_credentials?: boolean;
  created_at: string;
};

export type Account = {
  status: 'loading' | 'active' | 'pending' | 'error';
  member: Member | null;
  error: string;
  reload: () => void;
};

function errText(e: unknown): string {
  const m = e && typeof e === 'object' && 'message' in e ? String((e as any).message) : '';
  if (m === 'Invalid login credentials') return 'ایمیل یا رمز عبور درست نیست.';
  if (m.includes('already registered')) return 'این ایمیل قبلاً ثبت شده است؛ وارد شوید.';
  if (m.includes('at least 6')) return 'رمز عبور باید حداقل ۶ حرف باشد.';
  return m || 'خطایی رخ داد.';
}

export function useAccount(userId: string | null): Account {
  const [status, setStatus] = useState<Account['status']>('loading');
  const [member, setMember] = useState<Member | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setStatus('loading');
    setError('');
    if (!userId) {
      setMember(null);
      return;
    }
    let alive = true;
    void (async () => {
      const { data, error: e } = await supabase
        .from('office_users')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      if (!alive) return;
      if (e) {
        setMember(null);
        setError(e.message);
        setStatus('error');
        return;
      }
      const m = (data ?? null) as Member | null;
      setMember(m);
      setStatus(m && m.is_active ? 'active' : 'pending');
    })();
    return () => {
      alive = false;
    };
  }, [userId, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { status, member, error, reload };
}

function Btn({ label, onPress, disabled, light }: { label: string; onPress: () => void; disabled?: boolean; light?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[s.btn, light && s.btnLight, disabled && s.btnOff]}>
      <Text style={[s.btnTxt, light && s.btnTxtLight]}>{label}</Text>
    </Pressable>
  );
}

// کادر رمز عبور به همراه آیکون چشم
export function PasswordInput({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <View style={s.passWrap}>
      <TextInput
        style={[s.passInput, s.ltr]}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!show}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={placeholder}
        placeholderTextColor={T.muted}
      />
      <Pressable onPress={() => setShow((v) => !v)} style={s.eyeBtn}>
        <Text style={{ fontSize: 18 }}>{show ? '🙈' : '👁'}</Text>
      </Pressable>
    </View>
  );
}

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  async function submit() {
    setError('');
    setInfo('');
    const mail = email.trim().toLowerCase();
    if (!mail || !password) return setError('ایمیل و رمز عبور را وارد کنید.');
    if (mode === 'signup') {
      if (name.trim().length < 3) return setError('نام و نام خانوادگی را وارد کنید.');
      if (password.length < 6) return setError('رمز عبور باید حداقل ۶ حرف باشد.');
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error: e } = await supabase.auth.signInWithPassword({ email: mail, password });
        if (e) throw e;
      } else {
        const { data, error: e } = await supabase.auth.signUp({
          email: mail,
          password,
          options: { data: { full_name: name.trim() } },
        });
        if (e) throw e;
        if (!data.session) {
          setInfo('ثبت‌نام انجام شد. پس از تأیید مدیر فعال می‌شود.');
          setMode('login');
        }
      }
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendRecovery() {
    setError('');
    setInfo('');
    const mail = email.trim().toLowerCase();
    if (!mail) return setError('ابتدا ایمیل خود را وارد کنید.');
    setBusy(true);
    try {
      const { error: e } = await supabase.auth.resetPasswordForEmail(mail);
      if (e) throw e;
      setCodeSent(true);
      setInfo('کد بازیابی به ایمیل شما ارسال شد.');
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function verifyReset() {
    setError('');
    const mail = email.trim().toLowerCase();
    if (!mail || !resetCode.trim()) return setError('ایمیل و کد بازیابی را وارد کنید.');
    if (password.length < 6) return setError('رمز جدید باید حداقل ۶ حرف باشد.');
    if (password !== confirmPass) return setError('رمز عبور و تکرار آن یکسان نیستند.');
    setBusy(true);
    try {
      const { error: e1 } = await supabase.auth.verifyOtp({ email: mail, token: resetCode.trim(), type: 'recovery' });
      if (e1) throw e1;
      const { error: e2 } = await supabase.auth.updateUser({ password });
      if (e2) throw e2;
      setInfo('رمز عبور با موفقیت تغییر کرد.');
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.authPage} keyboardShouldPersistTaps="handled">
        <BrandBanner />
        <Text style={s.title}>{APP_TITLE}</Text>

        {mode === 'forgot' ? (
          <>
            <Text style={s.text}>ایمیل خود را وارد کنید تا کد بازیابی ارسال شود.</Text>
            <Text style={s.label}>ایمیل</Text>
            <TextInput style={[s.input, s.ltr]} value={email} onChangeText={setEmail} autoCapitalize="none" />
            <Btn label="ارسال کد بازیابی به ایمیل" onPress={() => void sendRecovery()} disabled={busy} />

            {codeSent && (
              <>
                <Text style={s.label}>کد دریافت‌شده در ایمیل</Text>
                <TextInput style={[s.input, s.ltr]} value={resetCode} onChangeText={setResetCode} keyboardType="number-pad" />
                <Text style={s.label}>رمز عبور جدید</Text>
                <PasswordInput value={password} onChangeText={setPassword} />
                <Text style={s.label}>تکرار رمز عبور جدید</Text>
                <PasswordInput value={confirmPass} onChangeText={setConfirmPass} />
                <Btn label="ثبت رمز عبور جدید" onPress={() => void verifyReset()} disabled={busy} />
              </>
            )}

            {!!error && <Text style={s.error}>{error}</Text>}
            {!!info && <Text style={s.info}>{info}</Text>}

            <Pressable onPress={() => { setMode('login'); setError(''); setInfo(''); }}>
              <Text style={s.link}>بازگشت به صفحهٔ ورود</Text>
            </Pressable>
          </>
        ) : (
          <>
            {mode === 'signup' && (
              <>
                <Text style={s.label}>نام و نام خانوادگی</Text>
                <TextInput style={s.input} value={name} onChangeText={setName} />
              </>
            )}

            <Text style={s.label}>ایمیل</Text>
            <TextInput style={[s.input, s.ltr]} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />

            <Text style={s.label}>رمز عبور</Text>
            <PasswordInput value={password} onChangeText={setPassword} />

            {mode === 'login' && (
              <Pressable onPress={() => { setMode('forgot'); setError(''); setInfo(''); }}>
                <Text style={s.forgot}>رمز عبور خود را فراموش کرده‌اید؟</Text>
              </Pressable>
            )}

            {!!error && <Text style={s.error}>{error}</Text>}
            {!!info && <Text style={s.info}>{info}</Text>}

            <Btn label={busy ? 'لطفاً صبر کنید...' : mode === 'login' ? 'ورود' : 'ثبت‌نام'} onPress={() => void submit()} disabled={busy} />

            <Pressable onPress={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); setInfo(''); }}>
              <Text style={s.link}>{mode === 'login' ? 'مشاور جدید هستی؟ ثبت‌نام کن' : 'حساب داری؟ وارد شو'}</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function AccountGate({ account }: { account: Account }) {
  if (account.status === 'loading') {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={T.primary} />
      </View>
    );
  }
  return (
    <View style={s.center}>
      <Text style={s.title}>{account.status === 'error' ? 'خطا در بررسی حساب' : 'در انتظار تأیید مدیر'}</Text>
      <Text style={s.text}>
        {account.status === 'error' ? account.error : 'حساب شما ساخته شد و پس از تأیید مدیر دفتر فعال می‌شود.'}
      </Text>
      <Btn label="بررسی دوباره" onPress={account.reload} />
      <Btn label="خروج" light onPress={() => void supabase.auth.signOut({ scope: 'local' })} />
    </View>
  );
}

export function ChangeCredentialsScreen({
  currentEmail,
  onDone,
  onCancel,
}: {
  currentEmail?: string | null;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [newEmail, setNewEmail] = useState(currentEmail ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setError('');
    const mail = newEmail.trim().toLowerCase();
    if (!mail) return setError('ایمیل جدید را وارد کنید.');
    if (newPassword.length < 6) return setError('رمز عبور باید حداقل ۶ کاراکتر باشد.');
    if (newPassword !== confirmPassword) return setError('رمز عبور و تکرار آن یکسان نیستند.');
    setBusy(true);
    try {
      const { error: e1 } = await supabase.rpc('change_my_credentials', { p_new_email: mail, p_new_password: newPassword });
      if (e1) throw e1;
      await supabase.auth.signInWithPassword({ email: mail, password: newPassword });
      onDone();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={s.root} contentContainerStyle={s.authPage} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>تنظیم ایمیل و رمز عبور مدیریت</Text>
      <Text style={s.label}>ایمیل جدید</Text>
      <TextInput style={[s.input, s.ltr]} value={newEmail} onChangeText={setNewEmail} autoCapitalize="none" />
      <Text style={s.label}>رمز عبور جدید</Text>
      <PasswordInput value={newPassword} onChangeText={setNewPassword} />
      <Text style={s.label}>تکرار رمز عبور جدید</Text>
      <PasswordInput value={confirmPassword} onChangeText={setConfirmPassword} />
      {!!error && <Text style={s.error}>{error}</Text>}
      <Btn label={busy ? 'در حال ثبت...' : 'ثبت ایمیل و رمز جدید'} onPress={() => void save()} disabled={busy} />
      {onCancel && <Btn label="انصراف" light onPress={onCancel} />}
    </ScrollView>
  );
}

export function MembersScreen() {
  const [rows, setRows] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [changingCreds, setChangingCreds] = useState(false);
  const [resetTarget, setResetTarget] = useState<Member | null>(null);
  const [memberPass, setMemberPass] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: e } = await supabase.from('office_users').select('*').order('created_at', { ascending: false }).limit(500);
    if (e) setError(e.message);
    else setRows((data ?? []) as Member[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (changingCreds) {
    const adminRow = rows.find((r) => r.role === 'admin');
    return (
      <ChangeCredentialsScreen
        currentEmail={adminRow?.email}
        onDone={() => {
          setChangingCreds(false);
          void load();
        }}
        onCancel={() => setChangingCreds(false)}
      />
    );
  }

  return (
    <ScrollView style={s.root} contentContainerStyle={s.page}>
      <Text style={s.title}>مشاورها</Text>
      <Btn label="تازه‌سازی" light onPress={() => void load()} />
      <Btn label="تغییر ایمیل و رمز عبور مدیریت" onPress={() => setChangingCreds(true)} />
      {loading && <ActivityIndicator color={T.primary} />}
      {!!error && <Text style={s.error}>{error}</Text>}
      {!!info && <Text style={s.info}>{info}</Text>}

      {rows.map((m) => (
        <View key={m.user_id} style={s.card}>
          <Text style={s.name}>{m.full_name} {m.role === 'admin' ? '· مدیر' : ''}</Text>
          <Text style={[s.small, s.ltr]}>{m.email || '—'}</Text>
          <Text style={s.small}>ثبت‌نام: {jalaliFromUtc(m.created_at)}</Text>
          {m.role !== 'admin' && (
            <>
              <Btn
                label={m.is_active ? 'غیرفعال کردن' : 'تأیید و فعال‌سازی'}
                light={m.is_active}
                disabled={busyId === m.user_id}
                onPress={async () => {
                  setBusyId(m.user_id);
                  await supabase.rpc('admin_set_member_active', { p_user: m.user_id, p_active: !m.is_active });
                  await load();
                  setBusyId(null);
                }}
              />
              <Btn
                label="تغییر رمز این مشاور"
                light
                onPress={() => {
                  setResetTarget(resetTarget?.user_id === m.user_id ? null : m);
                  setMemberPass('');
                }}
              />
              {resetTarget?.user_id === m.user_id && (
                <View style={{ marginTop: 8 }}>
                  <PasswordInput value={memberPass} onChangeText={setMemberPass} placeholder="رمز جدید مشاور" />
                  <Btn
                    label="ثبت رمز جدید مشاور"
                    onPress={async () => {
                      const { error: e } = await supabase.rpc('admin_reset_member_password', {
                        p_user: m.user_id,
                        p_new_password: memberPass,
                      });
                      if (e) setError(e.message);
                      else {
                        setInfo('رمز مشاور تغییر کرد.');
                        setResetTarget(null);
                      }
                    }}
                  />
                </View>
              )}
            </>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: T.bg },
  page: { padding: 16, paddingBottom: 48 },
  authPage: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  center: { flex: 1, justifyContent: 'center', padding: 24 },
  title: { fontSize: 22, fontWeight: '700', color: T.title, textAlign: 'right', marginBottom: 8 },
  text: { fontSize: 14, color: T.text, textAlign: 'right', lineHeight: 24, marginBottom: 14 },
  label: { fontSize: 14, color: T.text, textAlign: 'right', marginBottom: 6, marginTop: 6 },
  input: { borderWidth: 1, borderColor: T.border, backgroundColor: T.card, borderRadius: 10, padding: 12, marginBottom: 10, fontSize: 16, textAlign: 'right', color: T.title },
  passWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: T.border, backgroundColor: T.card, borderRadius: 10, marginBottom: 10, paddingHorizontal: 8 },
  passInput: { flex: 1, paddingVertical: 12, paddingHorizontal: 6, fontSize: 16, color: T.title },
  eyeBtn: { padding: 8 },
  ltr: { textAlign: 'left', writingDirection: 'ltr' },
  error: { color: '#ff6b6b', textAlign: 'right', marginVertical: 8 },
  info: { color: T.primary, textAlign: 'right', marginVertical: 8 },
  link: { color: T.primary, fontWeight: '700', textAlign: 'center', marginTop: 18, fontSize: 14 },
  forgot: { color: T.primary, fontWeight: '700', textAlign: 'right', marginBottom: 10, fontSize: 13 },
  btn: { backgroundColor: T.primary, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, marginTop: 8 },
  btnLight: { backgroundColor: T.light },
  btnOff: { opacity: 0.5 },
  btnTxt: { color: '#fff', fontWeight: '700', textAlign: 'center', fontSize: 14 },
  btnTxtLight: { color: T.lightTxt },
  card: { backgroundColor: T.card, borderRadius: 14, borderWidth: 1, borderColor: T.border, padding: 14, marginBottom: 12 },
  name: { fontSize: 16, fontWeight: '700', color: T.primary, textAlign: 'right', marginBottom: 4 },
  small: { fontSize: 13, color: T.muted, textAlign: 'right', lineHeight: 22 },
});