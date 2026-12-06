import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Button,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { supabase } from '../lib/supabase';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import {
  Chips,
  DOC_OPTIONS,
  ORIENT_OPTIONS,
  PTYPE_OPTIONS,
  VACANCY_OPTIONS,
  ZONE_OPTIONS,
  isLandType,
  labelOf,
  labelsOf,
  toggleIn,
} from './PropertyExtras';

type Deal = 'sale' | 'rent';
type Tri = boolean | null;
type Status = 'active' | 'sold' | 'rented' | 'archived';
type TriKey = 'yes' | 'no' | 'unknown';

type PropertyRow = {
  id: string;
  title: string;
  deal_type: Deal;
  property_type: string;
  neighborhood: string;
  address: string | null;
  area_m2: number | null;
  bedrooms: number | null;
  floor_number: number | null;
  units_per_floor: number | null;
  total_units: number | null;
  sale_price_toman: number | null;
  deposit_toman: number | null;
  monthly_rent_toman: number | null;
  has_elevator: Tri;
  has_parking: Tri;
  has_storage: Tri;
  owner_name: string | null;
  owner_phone: string | null;
  description: string | null;
  visibility: 'private' | 'office';
  status: Status;
  created_by: string;
  shared_with?: string[] | null;
  zone: string | null;
  orientations: string[] | null;
  land_area_m2: number | null;
  frontage_m: number | null;
  building_age_years: number | null;
  document_type: string | null;
  exchange_allowed: boolean | null;
  vacancy_status: string | null;
  created_at: string;
};

// ---------------------------------------------------------------- عدد و تاریخ
const PERSIAN = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC = '٠١٢٣٤٥٦٧٨٩';

function digits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(PERSIAN.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ARABIC.indexOf(d)))
    .replace(/[,\u066C\s]/g, '')
    .replace(/\u066B/g, '.');
}

function amount(input: string, multiplier: number): number | null {
  const n = digits(input);
  if (!n) return null;
  if (!/^\d+(\.\d+)?$/.test(n)) {
    throw new Error('مبلغ را عددی وارد کن؛ مثلاً ۲۵ یا ۲۵٫۵.');
  }
  const v = Math.round(Number(n) * multiplier);
  if (!Number.isSafeInteger(v)) throw new Error('مبلغ خیلی بزرگ است.');
  return v;
}

function numOrNull(input: string, label: string): number | null {
  const n = digits(input);
  if (!n) return null;
  if (!/^\d+(\.\d+)?$/.test(n)) {
    throw new Error(`${label} را عددی وارد کن.`);
  }
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) {
    throw new Error(`${label} باید بزرگتر از صفر باشد.`);
  }
  return Math.round(v * 100) / 100;
}

function intOrNull(
  input: string,
  label: string,
  opts: { min?: number; allowNegative?: boolean } = {}
): number | null {
  const n = digits(input);
  if (!n) return null;
  const re = opts.allowNegative ? /^-?\d+$/ : /^\d+$/;
  if (!re.test(n)) throw new Error(`${label} باید عدد صحیح باشد.`);
  const v = Number(n);
  const min = opts.min ?? (opts.allowNegative ? -Infinity : 0);
  if (!Number.isSafeInteger(v) || v < min) {
    throw new Error(`${label} نامعتبر است.`);
  }
  return v;
}

function err(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) {
    return String(e.message);
  }
  return 'خطای پیشبینینشده‌ای رخ داد.';
}

function faNum(v: number | null): string {
  return v === null ? 'نامشخص' : Number(v).toLocaleString('fa-IR');
}

function money(v: number | null): string {
  return v === null ? 'نامشخص' : `${faNum(v)} تومان`;
}

function triText(v: Tri): string {
  return v === null ? 'نامشخص' : v ? 'دارد' : 'ندارد';
}

// همان تبدیل کد پایتونی قدیمیات،移植 شده به TS (وقت تهران +۳:۳۰، بدون DST)
const G_DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const J_DIM = [31, 31, 31, 31, 31, 31, 30, 30, 30, 30, 30, 29];

function g2j(gy: number, gm: number, gd: number): [number, number, number] {
  const gy2 = gy - 1600, gm2 = gm - 1, gd2 = gd - 1;
  let g = 365 * gy2
    + Math.floor((gy2 + 3) / 4)
    - Math.floor((gy2 + 99) / 100)
    + Math.floor((gy2 + 399) / 400);
  for (let i = 0; i < gm2; i++) g += G_DIM[i];
  if (gm2 > 1 && ((gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0)) g += 1;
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
  while (i < 11 && j >= J_DIM[i]) { j -= J_DIM[i]; i++; }
  return [jy, i + 1, j + 1];
}

function jalali(iso: string): string {
  const t = new Date(new Date(iso).getTime() + 3.5 * 60 * 60 * 1000);
  const [y, m, d] = g2j(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  return `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- قطعات کوچک UI
function Choice<T extends string>({
  options, value, onChange,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={s.seg}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          onPress={() => onChange(o.value)}
          style={[s.segBtn, value === o.value && s.segOn]}
        >
          <Text style={[s.segTxt, value === o.value && s.segTxtOn]}>
            {o.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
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

const TRI_MAP: Record<TriKey, Tri> = {
  yes: true, no: false, unknown: null,
};
const TRI_OPTIONS: { label: string; value: TriKey }[] = [
  { label: 'دارد', value: 'yes' },
  { label: 'ندارد', value: 'no' },
  { label: 'نامشخص', value: 'unknown' },
];
const triKey = (v: Tri): TriKey =>
  v === null ? 'unknown' : v ? 'yes' : 'no';

function TriField({
  label, value, onChange,
}: {
  label: string;
  value: Tri;
  onChange: (v: Tri) => void;
}) {
  return (
    <View style={s.block}>
      <Text style={s.label}>{label}</Text>
      <Choice
        options={TRI_OPTIONS}
        value={triKey(value)}
        onChange={(k) => onChange(TRI_MAP[k])}
      />
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <Text style={s.line}>
      <Text style={s.lineLabel}>{label}: </Text>
      {value}
    </Text>
  );
}

const DEALS: { label: string; value: Deal }[] = [
  { label: 'خرید و فروش', value: 'sale' },
  { label: 'رهن و اجاره', value: 'rent' },
];

const PTYPES: { label: string; value: string }[] = [
  { label: 'آپارتمان', value: 'apartment' },
  { label: 'ویلایی', value: 'villa' },
  { label: 'ویلایی کلنگی', value: 'kolangi' },
  { label: 'زمین', value: 'land' },
  { label: 'مغازه', value: 'shop' },
  { label: 'دفتر / اداری', value: 'office' },
];

// ---------------------------------------------------------------- فرم ثبت فایل
export type FormInitial = {
  title?: string;
  area?: string;
  sale?: string;
  deposit?: string;
  rent?: string;
  description?: string;
  sourceUrl?: string;
};

export function NewPropertyForm({
  defaultDeal, onClose, onSaved, initial, editRow,
}: {
  defaultDeal: Deal;
  onClose: () => void;
  onSaved: () => void;
  initial?: FormInitial;
  editRow?: PropertyRow;
}) {
  const [deal, setDeal] = useState<Deal>(defaultDeal);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [ptype, setPtype] = useState('apartment');
  const [neighborhood, setNeighborhood] = useState('حکیمیه');
  const [address, setAddress] = useState('');
  const [area, setArea] = useState(initial?.area ?? '');
  const [bedrooms, setBedrooms] = useState('');
  const [floor, setFloor] = useState('');
  const [upf, setUpf] = useState('');
  const [totalUnits, setTotalUnits] = useState('');
  const [sale, setSale] = useState(initial?.sale ?? '');
  const [deposit, setDeposit] = useState(initial?.deposit ?? '');
  const [rent, setRent] = useState(initial?.rent ?? '');
  const [elevator, setElevator] = useState<Tri>(null);
  const [parking, setParking] = useState<Tri>(null);
  const [storage, setStorage] = useState<Tri>(null);
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [zone, setZone] = useState<string | null>(null);
  const [orient, setOrient] = useState<string[]>([]);
  const [landArea, setLandArea] = useState('');
  const [frontage, setFrontage] = useState('');
  const [buildingAge, setBuildingAge] = useState('');
  const [docType, setDocType] = useState<string | null>(null);
  const [exchange, setExchange] = useState<boolean | null>(null);
  const [vacancy, setVacancy] = useState<string | null>(null);
  const [officeVisible, setOfficeVisible] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [consultants, setConsultants] = useState<
    { user_id: string; full_name: string }[]
  >([]);
  const [sharedWith, setSharedWith] = useState<string[]>([]);

  // فقط مدیر می‌تواند فایل را ویژهٔ چند مشاور کند
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const { data: role } = await supabase.rpc('my_office_role');
        if (!alive || role !== 'admin') return;
        setIsAdmin(true);

        const { data } = await supabase
          .from('office_users')
          .select('user_id, full_name')
          .eq('role', 'consultant')
          .eq('is_active', true)
          .order('full_name');
        if (alive) setConsultants(data ?? []);
      } catch {
        // دسترسی را خود دیتابیس کنترل می‌کند
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // در حالت ویرایش، فرم با اطلاعات فعلی فایل پر می‌شود
  useEffect(() => {
    if (!editRow) return;
    const r = editRow;
    const txt = (v: number | null | undefined) =>
      v === null || v === undefined ? '' : String(v);
    const inUnit = (v: number | null | undefined, unit: number) =>
      v === null || v === undefined ? '' : String(Number(v) / unit);

    setDeal(r.deal_type);
    setTitle(r.title);
    setPtype(r.property_type);
    setNeighborhood(r.neighborhood || 'حکیمیه');
    setAddress(r.address ?? '');
    setArea(txt(r.area_m2));
    setBedrooms(txt(r.bedrooms));
    setFloor(txt(r.floor_number));
    setUpf(txt(r.units_per_floor));
    setTotalUnits(txt(r.total_units));
    setSale(inUnit(r.sale_price_toman, 1_000_000_000));
    setDeposit(inUnit(r.deposit_toman, 1_000_000));
    setRent(inUnit(r.monthly_rent_toman, 1_000_000));
    setElevator(r.has_elevator);
    setParking(r.has_parking);
    setStorage(r.has_storage);
    setOwnerName(r.owner_name ?? '');
    setOwnerPhone(r.owner_phone ?? '');
    setDescription(r.description ?? '');
    setZone(r.zone ?? null);
    setOrient(r.orientations ?? []);
    setLandArea(txt(r.land_area_m2));
    setFrontage(txt(r.frontage_m));
    setBuildingAge(txt(r.building_age_years));
    setDocType(r.document_type ?? null);
    setExchange(r.exchange_allowed ?? null);
    setVacancy(r.vacancy_status ?? null);
    setOfficeVisible(r.visibility === 'office');
    setSharedWith(r.shared_with ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function switchDeal(d: Deal) {
    if (d === deal) return;
    setDeal(d);
    setSale('');
    setDeposit('');
    setRent('');
  }

  async function save() {
    setError('');
    if (!title.trim()) {
      setError('عنوان فایل الزامی است.');
      return;
    }

    try {
      const salePrice = deal === 'sale'
        ? amount(sale, 1_000_000_000) : null;
      const depositT = deal === 'rent'
        ? amount(deposit, 1_000_000) : null;
      const rentT = deal === 'rent'
        ? amount(rent, 1_000_000) : null;

      if (deal === 'sale' && salePrice === null) {
        throw new Error('قیمت فروش را وارد کن (به میلیارد تومان).');
      }
      if (deal === 'rent' && depositT === null && rentT === null) {
        throw new Error('حداقل رهن یا اجارهٔ ماهانه را وارد کن.');
      }

      const payload = {
        title: title.trim(),
        deal_type: deal,
        property_type: ptype,
        neighborhood: neighborhood.trim() || 'حکیمیه',
        address: address.trim() || null,

        area_m2: numOrNull(area, 'متراژ'),
        bedrooms: intOrNull(bedrooms, 'تعداد اتاق'),
        floor_number: intOrNull(floor, 'طبقه', { allowNegative: true }),
        units_per_floor: intOrNull(upf, 'واحد در هر طبقه', { min: 1 }),
        total_units: intOrNull(totalUnits, 'تعداد کل واحدها', { min: 1 }),

        // null صریح، تا constraint «قیمت فروش ≠ رهن/اجاره» رعایت بشه
        sale_price_toman: salePrice,
        deposit_toman: depositT,
        monthly_rent_toman: rentT,

        has_elevator: elevator,
        has_parking: parking,
        has_storage: storage,

        owner_name: ownerName.trim() || null,
        owner_phone: ownerPhone.trim() || null,
        description: description.trim() || null,
        zone,
        orientations: isLandType(ptype) && orient.length ? orient : null,
        land_area_m2: isLandType(ptype) ? numOrNull(landArea, 'مساحت زمین') : null,
        frontage_m: isLandType(ptype) ? numOrNull(frontage, 'طول بر') : null,
        building_age_years: ptype !== 'land' ? intOrNull(buildingAge, 'سن بنا') : null,
        document_type: docType,
        exchange_allowed: exchange,
        vacancy_status: vacancy,
        source_url: initial?.sourceUrl ?? null,
        visibility: officeVisible ? 'office' : 'private',
        ...(isAdmin
          ? { shared_with: sharedWith.length > 0 ? sharedWith : null }
          : {}),
        // created_by و status رو نمیفرستیم؛ پیشفرض دیتابیس اعمال میشه
      };

      setSaving(true);
      if (editRow) {
        const changes: Record<string, unknown> = { ...payload };
        delete changes.source_url;

        const { data: upd, error: updateError } = await supabase
          .from('properties')
          .update(changes)
          .eq('id', editRow.id)
          .select('id');

        if (updateError) throw updateError;
        if (!upd || upd.length === 0) {
          throw new Error(
            'ذخیره انجام نشد. فقط ثبت‌کنندهٔ فایل یا مدیر می‌تواند آن را ویرایش کند.'
          );
        }
      } else {
        const { error: insertError } = await supabase
          .from('properties')
          .insert(payload);

        if (insertError) throw insertError;
      }

      Alert.alert(
        editRow ? 'ذخیره شد' : 'ثبت شد',
        editRow ? 'تغییرات فایل ذخیره شد.' : 'فایل به فهرست اضافه شد.'
      );
      onSaved();
    } catch (e) {
      setError(err(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={s.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.header}>
          <Text style={s.title}>{editRow ? 'ویرایش فایل' : 'فایل جدید'}</Text>
          <Button title="انصراف" onPress={onClose} />
        </View>

        <View style={s.card}>
          <Text style={s.label}>نوع معامله</Text>
          <Choice options={DEALS} value={deal} onChange={switchDeal} />

          <View style={{ marginTop: 12 }}>
            <Text style={s.label}>نوع ملک</Text>
            <Choice options={PTYPES} value={ptype} onChange={setPtype} />
          </View>
        </View>

        <View style={s.card}>
          <Field label="عنوان فایل *" value={title} onChange={setTitle}
            placeholder="مثلاً تکواحدی ۱۲۰ متری حکیمیه" />
          <Field label="محله" value={neighborhood} onChange={setNeighborhood} />
          <Field label="آدرس" value={address} onChange={setAddress}
            multiline placeholder="اختیاری" />
        </View>

        <View style={s.card}>
          <Text style={s.label}>منطقه</Text>
          <Chips
            options={ZONE_OPTIONS}
            selected={zone ? [zone] : []}
            onToggle={(k) => setZone(zone === k ? null : k)}
          />
        </View>

        <View style={s.card}>
          <Text style={s.label}>مشخصات عددی</Text>

          <Field label="متراژ بنا / واحد (متر)" value={area} onChange={setArea}
            keyboard="decimal-pad" placeholder="مثلاً ۱۲۰ یا ۱۲۰٫۵" />
          <Field label="تعداد اتاق" value={bedrooms} onChange={setBedrooms}
            keyboard="numeric" placeholder="خالی = نامشخص" />
          <Field label="طبقه" value={floor} onChange={setFloor}
            keyboard="numeric" placeholder="منفی هم مجاز است؛ مثلاً ۱-" />
          <Field label="تعداد واحد در هر طبقه" value={upf} onChange={setUpf}
            keyboard="numeric" placeholder="۱ = تکواحدی" />
          <Field label="تعداد کل واحدهای ساختمان" value={totalUnits}
            onChange={setTotalUnits} keyboard="numeric"
            placeholder="مثلاً ۴" />

          <Text style={s.hint}>
            «تعداد واحد در هر طبقه» با «تعداد کل واحدها» فرق داره. خالی = نامشخص، نه صفر.
          </Text>
        </View>

        <View style={s.card}>
          {ptype !== 'land' && (
            <Field
              label="سن بنا (سال)"
              value={buildingAge}
              onChange={setBuildingAge}
              keyboard="numeric"
              placeholder="خالی = نامشخص"
            />
          )}

          {isLandType(ptype) && (
            <>
              <Text style={s.label}>جهت ملک (چند انتخابی)</Text>
              <Chips
                options={ORIENT_OPTIONS}
                selected={orient}
                onToggle={(k) => setOrient(toggleIn(orient, k))}
              />
              <Text style={s.hint}>
                دو کله = شمالی + جنوبی · نبش = مثلاً شمالی + شرقی
              </Text>

              <Field
                label="مساحت زمین (متر)"
                value={landArea}
                onChange={setLandArea}
                keyboard="decimal-pad"
              />
              <Field
                label="طول بر (متر)"
                value={frontage}
                onChange={setFrontage}
                keyboard="decimal-pad"
              />
            </>
          )}

          <Text style={s.label}>وضعیت سند</Text>
          <Chips
            options={DOC_OPTIONS}
            selected={docType ? [docType] : []}
            onToggle={(k) => setDocType(docType === k ? null : k)}
          />

          <Text style={s.label}>معاوضه</Text>
          <Chips
            options={[
              { key: 'yes', label: 'معاوضه می‌کند' },
              { key: 'no', label: 'فقط نقدی' },
            ]}
            selected={exchange === null ? [] : [exchange ? 'yes' : 'no']}
            onToggle={(k) => {
              const v = k === 'yes';
              setExchange(exchange === v ? null : v);
            }}
          />

          <Text style={s.label}>وضعیت تخلیه</Text>
          <Chips
            options={VACANCY_OPTIONS}
            selected={vacancy ? [vacancy] : []}
            onToggle={(k) => setVacancy(vacancy === k ? null : k)}
          />

          <Text style={s.hint}>
            اگر مالک چیزی نگفته، خالی بگذار تا «نامشخص» بماند.
          </Text>
        </View>

        <View style={s.card}>
          {deal === 'sale' ? (
            <>
              <Field label="قیمت فروش — میلیارد تومان" value={sale}
                onChange={setSale} keyboard="decimal-pad"
                placeholder="مثلاً ۲۵" />
              <Text style={s.hint}>۲۵ یعنی ۲۵٬۰۰۰٬۰۰۰٬۰۰۰ تومان.</Text>
            </>
          ) : (
            <>
              <Field label="رهن — میلیون تومان" value={deposit}
                onChange={setDeposit} keyboard="decimal-pad"
                placeholder="مثلاً ۵۰۰" />
              <Field label="اجارهٔ ماهانه — میلیون تومان" value={rent}
                onChange={setRent} keyboard="decimal-pad"
                placeholder="مثلاً ۱۲" />
              <Text style={s.hint}>
                هر دو برحسب میلیون تومان. حداقل یکی را وارد کن.
              </Text>
            </>
          )}
        </View>

        <View style={s.card}>
          <TriField label="آسانسور" value={elevator} onChange={setElevator} />
          <TriField label="پارکینگ" value={parking} onChange={setParking} />
          <TriField label="انباری" value={storage} onChange={setStorage} />
        </View>

        <View style={s.card}>
          <Field label="نام مالک" value={ownerName} onChange={setOwnerName} />
          <Field label="شمارهٔ مالک" value={ownerPhone}
            onChange={setOwnerPhone} keyboard="phone-pad" />
          <Field label="توضیحات مشاور" value={description}
            onChange={setDescription} multiline />

          <View style={s.row}>
            <Text style={s.rowText}>قابل مشاهده برای کل دفتر</Text>
            <Switch value={officeVisible} onValueChange={setOfficeVisible} />
          </View>

          {isAdmin && (
            <View style={{ marginTop: 8, marginBottom: 8 }}>
              <Text style={s.label}>ویژهٔ مشاورهای انتخابی (فقط مدیر)</Text>
              {consultants.length === 0 ? (
                <Text style={s.hint}>مشاور فعالی پیدا نشد.</Text>
              ) : (
                <Chips
                  options={consultants.map((c) => ({
                    key: c.user_id,
                    label: c.full_name,
                  }))}
                  selected={sharedWith}
                  onToggle={(k) => setSharedWith(toggleIn(sharedWith, k))}
                />
              )}
              <Text style={s.hint}>
                اگر «کل دفتر» خاموش باشد، فقط همین مشاورها فایل را می‌بینند.
                فایل برای آن‌ها ستاره‌دار نمایش داده می‌شود.
              </Text>
            </View>
          )}
          <Text style={s.hint}>
            خاموش = فقط خودت و مدیر · روشن = همهٔ مشاورها.
          </Text>
        </View>

        {!!error && <Text style={s.error}>{error}</Text>}

        <View style={s.actions}>
          <Button
            title={saving ? 'در حال ذخیره...' : 'ذخیره فایل'}
            color="#d4a518"
            disabled={saving}
            onPress={() => void save()}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------- جزئیات فایل
export function PropertyDetail({
  propertyId, onClose, onChanged,
}: {
  propertyId: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [row, setRow] = useState<PropertyRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [canWrite, setCanWrite] = useState(true);
  const [editing, setEditing] = useState(false);
  const [viewerUrl, setViewerUrl] = useState<string | null>(null);

  async function resolveCanWrite(loaded: PropertyRow) {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const uid = authData.user?.id ?? null;
      const { data: roleData } = await supabase.rpc('my_office_role');
      const role = roleData as string | null;

      if (role === 'admin') setCanWrite(true);
      else if (role === 'consultant' && uid)
        setCanWrite(loaded.created_by === uid);
      // نقش نامشخص: دکمهها میمانند، خود RLS تصمیم میگیرد
    } catch {
      // بیصدا؛ همچنان RLS تعیین میکند
    }
  }

  useEffect(() => {
    if (!propertyId) {
      setRow(null);
      return;
    }
    let alive = true;

    (async () => {
      setLoading(true);
      setError('');
      setRow(null);
      try {
        const { data, error: readError } = await supabase
          .from('properties')
          .select('*')
          .eq('id', propertyId)
          .maybeSingle();

        if (!alive) return;
        if (readError) throw readError;
        if (!data) setError('فایل پیدا نشد یا به آن دسترسی نداری.');
        else {
          const loaded = data as PropertyRow;
          setRow(loaded);
          void resolveCanWrite(loaded);
        }
      } catch (e) {
        if (alive) setError(err(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => { alive = false; };
  }, [propertyId]);

  async function setStatus(status: Status) {
    if (!propertyId || !row || status === row.status) return;
    setBusy(true);
    setError('');
    try {
      const { error: updateError } = await supabase
        .from('properties')
        .update({ status })
        .eq('id', propertyId);

      if (updateError) throw updateError;
      Alert.alert('بروزرسانی شد', 'وضعیت فایل تغییر کرد.');
      onChanged();
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy(false);
    }
  }

  if (editing && row) {
    return (
      <NewPropertyForm
        defaultDeal={row.deal_type}
        editRow={row}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onChanged();
        }}
      />
    );
  }

  const statusOptions: { label: string; value: Status }[] =
    row?.deal_type === 'sale'
      ? [
          { label: 'فعال', value: 'active' },
          { label: 'فروخته شد', value: 'sold' },
          { label: 'بایگانی', value: 'archived' },
        ]
      : [
          { label: 'فعال', value: 'active' },
          { label: 'اجاره رفت', value: 'rented' },
          { label: 'بایگانی', value: 'archived' },
        ];

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={s.header}>
          <Text style={s.title}>جزئیات فایل</Text>
          <Button title="بستن" onPress={onClose} />
        </View>

        {loading && (
          <ActivityIndicator size="large" color="#d4a518" />
        )}

        {!!error && <Text style={s.error}>{error}</Text>}

        {row && (
          <>
            <View style={s.card}>
              <Text style={s.title}>{row.title}</Text>

              <Line label="معامله"
                value={row.deal_type === 'sale' ? 'خرید و فروش' : 'رهن و اجاره'} />
              <Line label="نوع ملک" value={labelOf(PTYPE_OPTIONS, row.property_type)} />
              <Line label="محله" value={row.neighborhood} />
              <Line label="آدرس" value={row.address || '—'} />
              <Line label="متراژ، متر" value={faNum(row.area_m2)} />
              <Line label="تعداد اتاق" value={faNum(row.bedrooms)} />
              <Line label="طبقه" value={faNum(row.floor_number)} />
              <Line label="واحد در هر طبقه" value={faNum(row.units_per_floor)} />
              <Line label="تعداد کل واحدها" value={faNum(row.total_units)} />
              <Line label="آسانسور" value={triText(row.has_elevator)} />
              <Line label="پارکینگ" value={triText(row.has_parking)} />
              <Line label="انباری" value={triText(row.has_storage)} />
              <Line label="منطقه" value={row.zone || 'نامشخص'} />
              <Line label="جهت ملک" value={labelsOf(ORIENT_OPTIONS, row.orientations)} />
              <Line label="مساحت زمین، متر" value={faNum(row.land_area_m2)} />
              <Line label="طول بر، متر" value={faNum(row.frontage_m)} />
              <Line label="سن بنا" value={faNum(row.building_age_years)} />
              <Line label="وضعیت سند" value={labelOf(DOC_OPTIONS, row.document_type)} />
              <Line
                label="معاوضه"
                value={
                  row.exchange_allowed === null
                    ? 'نامشخص'
                    : row.exchange_allowed
                    ? 'معاوضه می‌کند'
                    : 'فقط نقدی'
                }
              />
              <Line label="وضعیت تخلیه" value={labelOf(VACANCY_OPTIONS, row.vacancy_status)} />

              {row.deal_type === 'sale' ? (
                <Text style={s.price}>
                  قیمت: {money(row.sale_price_toman)}
                </Text>
              ) : (
                <>
                  <Text style={s.price}>رهن: {money(row.deposit_toman)}</Text>
                  <Text style={s.price}>
                    اجارهٔ ماهانه: {money(row.monthly_rent_toman)}
                  </Text>
                </>
              )}

              <Line label="مالک" value={row.owner_name || '—'} />
              <Line label="شمارهٔ مالک" value={row.owner_phone || '—'} />
              <Line label="توضیحات" value={row.description || '—'} />
              <Line label="دسترسی"
                value={
                  row.visibility === 'office'
                    ? 'کل دفتر'
                    : (row.shared_with ?? []).length > 0
                    ? 'مدیر و مشاورهای انتخابی'
                    : 'خصوصی + مدیر'
                } />
              <Line label="وضعیت" value={row.status} />
              <Line label="تاریخ ثبت" value={jalali(row.created_at)} />

              <Text style={s.note}>
                شمارهٔ مالک فقط برای صاحب فایل و مدیر نمایش داده میشود
                (کنترلش داخل دیتابیس است، نه فقط تو ظاهر اپ).
              </Text>
            </View>

            {canWrite && (
              <View style={{ marginBottom: 14 }}>
                <Button
                  title="ویرایش فایل"
                  color="#d4a518"
                  onPress={() => setEditing(true)}
                />
              </View>
            )}

            <View style={s.card}>
              <Text style={s.label}>تغییر وضعیت</Text>
              <Choice
                options={statusOptions}
                value={row.status}
                onChange={(v) => void setStatus(v)}
              />
              {busy && (
                <ActivityIndicator
                  color="#d4a518"
                  style={{ marginTop: 12 }}
                />
              )}
              <Text style={s.hint}>
                بعد از «فروخته شد / اجاره رفت / بایگانی»، فایل از فهرست
                فایل‌های فعال خارج میشود ولی حذف نمیشود.
              </Text>
            </View>
          </>
        )}
        {row && (
          <MediaSection
            propertyId={row.id}
            canWrite={canWrite}
            onOpenImage={(u) => {
              setError('');
              setViewerUrl(u);
            }}
          />
        )}

      </ScrollView>

      {viewerUrl && (
        <View style={s.viewerOverlay}>
          <View style={s.viewerBar}>
            <Pressable
              onPress={() => setViewerUrl(null)}
              style={s.viewerClose}
            >
              <Text style={s.viewerCloseTxt}>✕ بستن</Text>
            </Pressable>

            <Pressable
              onPress={() =>
                void Linking.openURL(viewerUrl).catch((e) =>
                  setError(err(e))
                )
              }
            >
              <Text style={s.viewerZoom}>زوم / مرورگر ↗</Text>
            </Pressable>
          </View>

          <Image
            source={{ uri: viewerUrl }}
            style={s.fullImage}
            resizeMode="contain"
            onError={(e) =>
              setError(
                'عکس بارگذاری نشد: ' +
                  String(e?.nativeEvent?.error ?? 'لینک منقضی یا نامعتبر')
              )
            }
          />

          <Text style={s.viewerCaption}>
            عکس واحد · لمس «بستن» برای برگشت
          </Text>

          {!!error && <Text style={s.viewerErr}>{error}</Text>}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

// ---------------------------------------------------------------- استایل
// ---------------------------------------------------------------- عکس و فیلم
const BUCKET = 'property-media';
const MEDIA_MIMES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  'video/mp4', 'video/quicktime', 'video/webm',
];
const MAX_BYTES = 26214400; // ۲۵ مگ موقتاً؛ Base64 تو حافظهٔ JS میآید

type MediaRow = {
  id: string;
  storage_path: string;
  media_type: 'image' | 'video';
  mime_type: string | null;
  size_bytes: number | null;
  url: string | null;
};

function guessMime(
  uri: string,
  fileName: string | null | undefined,
  kind: 'image' | 'video'
): string {
  const n = `${fileName || ''} ${uri.split('?')[0]}`.toLowerCase();
  if (n.includes('.heic')) return 'image/heic';
  if (n.includes('.heif')) return 'image/heif';
  if (n.includes('.png')) return 'image/png';
  if (n.includes('.webp')) return 'image/webp';
  if (n.includes('.mov')) return 'video/quicktime';
  if (n.includes('.webm')) return 'video/webm';
  if (n.includes('.mp4')) return 'video/mp4';
  return kind === 'image' ? 'image/jpeg' : 'video/mp4';
}

function safeExt(mime: string, kind: 'image' | 'video'): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('heic')) return 'heic';
  if (mime.includes('heif')) return 'heif';
  if (mime.includes('quicktime')) return 'mov';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('mp4')) return 'mp4';
  return kind === 'image' ? 'jpg' : 'mp4';
}

// ------------------------------------------------ خواندن واقعی بایتهای فایل
// ⚠️ RN fetch('file://...') بدنه را «متنِ خودِ URI» برمیگرداند، نه محتوای فایل.
// برای همین قبلاً objectـی با mimetype=image/jpeg و محتوای "file:///..." ذخیره شد
// و <Image> میگفت «unknown image format». راهحل: خواندن از دیسک با FileSystem.
const B64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LUT = (() => {
  const l = new Uint8Array(256);
  for (let i = 0; i < B64_CHARS.length; i++) {
    l[B64_CHARS.charCodeAt(i)] = i;
  }
  return l;
})();

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  const out = new Uint8Array(Math.floor((len * 3) / 4));
  let o = 0;
  for (let i = 0; i < len; i += 4) {
    const a = B64_LUT[clean.charCodeAt(i)] ?? 0;
    const b = B64_LUT[clean.charCodeAt(i + 1)] ?? 0;
    const c = B64_LUT[clean.charCodeAt(i + 2)] ?? 0;
    const d = B64_LUT[clean.charCodeAt(i + 3)] ?? 0;

    out[o++] = (a << 2) | (b >> 4);
    if (i + 2 < len && clean.charCodeAt(i + 2) !== 61) {
      out[o++] = ((b & 15) << 4) | (c >> 2);
    }
    if (i + 3 < len && clean.charCodeAt(i + 3) !== 61) {
      out[o++] = ((c & 3) << 6) | d;
    }
  }
  return out.subarray(0, o);
}

async function readAssetBytes(
  uri: string,
  ext: string
): Promise<Uint8Array> {
  // در مرورگر، fetch محتوای واقعی فایل انتخاب‌شده را می‌دهد
  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    return new Uint8Array(await res.arrayBuffer());
  }

  const FS = FileSystem as any;
  const encoding = FS.EncodingType?.Base64 ?? 'base64';

  let b64: string;
  let local: string | null = null;

  try {
    b64 = await FS.readAsStringAsync(uri, { encoding });
  } catch {
    // بعضی content:// اندروید مستقیم خوانده نمیشوند → کپی به کش
    local = `${FS.cacheDirectory}up_${Date.now()}.${ext}`;
    await FS.copyAsync({ from: uri, to: local });
    b64 = await FS.readAsStringAsync(local, { encoding });
  }

  const bytes = base64ToUint8Array(b64);

  if (local) {
    void FS.deleteAsync(local, { idempotent: true }).catch(() => {});
  }
  return bytes;
}

async function pickAndUpload(
  propertyId: string,
  kind: 'image' | 'video',
  source: 'library' | 'camera'
): Promise<string | null> {
  const IP = ImagePicker as any;

  const perm = Platform.OS === 'web'
    ? null
    : source === 'camera'
    ? await IP.requestCameraPermissionsAsync?.()
    : await IP.requestMediaLibraryPermissionsAsync?.();

  if (perm && !perm.granted) {
    throw new Error(
      source === 'camera'
        ? 'دسترسی به دوربین داده نشد.'
        : 'دسترسی به گالری داده نشد.'
    );
  }

  const base: any = {
    allowsEditing: false,
    ...(kind === 'image' ? { quality: 0.82 } : {}),
  };

  const launch = (mt: any) =>
    source === 'camera'
      ? IP.launchCameraAsync({ ...base, mediaTypes: mt })
      : IP.launchImageLibraryAsync({ ...base, mediaTypes: mt });

  // SDK جدید: آرایه | SDK قدیمی: enum (فقط اگر آرایه خطا داد)
  let result: any;
  try {
    result = await launch([kind === 'image' ? 'images' : 'videos']);
  } catch (e) {
    const legacy = IP.MediaTypeOptions;
    if (!legacy) throw e;
    result = await launch(
      kind === 'image' ? legacy.Images : legacy.Videos
    );
  }

  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];

  const size = asset.fileSize ? Number(asset.fileSize) : null;
  if (size && size > MAX_BYTES) {
    throw new Error(
      'فایل بزرگتر از ۵۰ مگابایت است. فیلم کوتاهتر یا فشردهتر انتخاب کن.'
    );
  }

  let mime = String(
    asset.mimeType || asset.file?.type || ''
  ).toLowerCase();
  const dataMime = /^data:([^;,]+)[;,]/.exec(String(asset.uri));
  if (!mime && dataMime) mime = dataMime[1].toLowerCase();
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (!MEDIA_MIMES.includes(mime)) {
    mime = guessMime(asset.uri, asset.fileName, kind);
  }
  if (!MEDIA_MIMES.includes(mime)) {
    throw new Error(`نوع فایل پشتیبانی نمیشود: ${mime}`);
  }

  const ext = safeExt(mime, kind);
  const path = `${propertyId}/${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.${ext}`;

  const body = await readAssetBytes(asset.uri, ext);
  if (!body.byteLength) {
    throw new Error('فایل خوانده نشد (۰ بایت). دوباره انتخاب کن.');
  }

  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, body, { contentType: mime, upsert: false });
  if (upErr) {
    throw new Error(
      `${upErr.message} — نوع تشخیصشده توسط اپ: ${mime}`
    );
  }

  const { error: metaErr } = await supabase
    .from('property_media')
    .insert({
      property_id: propertyId,
      storage_path: path,
      media_type: kind,
      mime_type: mime,
      size_bytes: body.byteLength,
    });

  if (metaErr) {
    // جبران: اگر متادیتا ثبت نشد، فایل آپلودشده را برگردونیم
    await supabase.storage.from(BUCKET).remove([path]);
    throw metaErr;
  }

  return path;
}

function MediaSection({
  propertyId,
  canWrite,
  onOpenImage,
}: {
  propertyId: string;
  canWrite: boolean;
  onOpenImage: (url: string) => void;
}) {
  const [items, setItems] = useState<MediaRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: rows, error: readErr } = await supabase
        .from('property_media')
        .select('id, storage_path, media_type, mime_type, size_bytes')
        .eq('property_id', propertyId)
        .order('created_at', { ascending: true });

      if (readErr) throw readErr;

      // باکت خصوصی است → لینک موقت ۱ ساعته، نه getPublicUrl
      const withUrls = await Promise.all(
        (rows ?? []).map(async (r: any) => {
          const { data: signed } = await supabase.storage
            .from(BUCKET)
            .createSignedUrl(r.storage_path, 3600);

          return {
            id: r.id,
            storage_path: r.storage_path,
            media_type: r.media_type,
            mime_type: r.mime_type,
            size_bytes: r.size_bytes,
            url: signed?.signedUrl ?? null,
          } as MediaRow;
        })
      );

      setItems(withUrls);
    } catch (e) {
      setError(err(e));
    } finally {
      setLoading(false);
    }
  }, [propertyId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openViewer(item: MediaRow) {
    setError('');

    if (item.media_type === 'video') {
      try {
        const { data: fresh, error: vErr } = await supabase.storage
          .from(BUCKET)
          .createSignedUrl(item.storage_path, 3600);
        if (vErr) throw vErr;
        const url = fresh?.signedUrl ?? item.url;
        if (!url) {
          throw new Error('لینک فیلم ساخته نشد؛ بروزرسانی لینکها را بزن.');
        }
        const can = await Linking.canOpenURL(url);
        if (!can) {
          throw new Error('گوشی نتوانست پخشگر فیلم را باز کند.');
        }
        await Linking.openURL(url);
      } catch (e) {
        setError(err(e));
      }
      return;
    }

    // هر بار لینک تازه میگیریم تا انقضای ۱ساعته وسط نمایش قطعش نکند
    const { data: fresh, error: signErr } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(item.storage_path, 3600);

    if (signErr || !fresh?.signedUrl) {
      setError(
        signErr?.message ??
        'لینک عکس ساخته نشد؛ بروزرسانی لینکها را بزن.'
      );
      return;
    }
    onOpenImage(fresh.signedUrl);
  }

  async function add(
    kind: 'image' | 'video',
    source: 'library' | 'camera'
  ) {
    setBusy(true);
    setError('');
    try {
      const saved = await pickAndUpload(propertyId, kind, source);
      if (saved) await load();
    } catch (e) {
      setError(err(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(item: MediaRow) {
    setBusy(true);
    setError('');
    try {
      // اول متادیتا، بعد خود فایل؛ هر دو توسط RLS چک میشوند
      const { error: metaErr } = await supabase
        .from('property_media')
        .delete()
        .eq('id', item.id);
      if (metaErr) throw metaErr;

      const { error: fileErr } = await supabase.storage
        .from(BUCKET)
        .remove([item.storage_path]);

      if (fileErr) {
        // فایل باقی ماند ولی دیگر در لیست دیده نمیشود؛ بعداً پاکسازی سروری میگذاریم
        console.warn('پاکسازی فایل ناموفق:', fileErr.message);
      }
      await load();
    } catch (e) {
      setError(err(e));
      await load();
    } finally {
      setBusy(false);
    }
  }

  function confirmRemove(item: MediaRow) {
    Alert.alert('حذف رسانه', 'این عکس یا فیلم حذف شود؟', [
      { text: 'انصراف', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => void removeItem(item),
      },
    ]);
  }

  const buttons: {
    label: string;
    kind: 'image' | 'video';
    source: 'library' | 'camera';
  }[] = [
    { label: '🖼 عکس از گالری', kind: 'image', source: 'library' },
    { label: '📷 عکس با دوربین', kind: 'image', source: 'camera' },
    { label: '🎥 فیلم از گالری', kind: 'video', source: 'library' },
    { label: '🎬 فیلم با دوربین', kind: 'video', source: 'camera' },
  ];

  return (
    <View style={s.card}>
      <Text style={s.label}>عکس و فیلم واحد</Text>

      {!canWrite && (
        <Text style={s.hint}>
          فقط صاحب فایل یا مدیر میتواند رسانه اضافه یا حذف کند.
        </Text>
      )}

      {canWrite && (
        <View style={s.mediaBtns}>
          {buttons.map((b) => (
            <Pressable
              key={b.label}
              style={s.mediaBtn}
              disabled={busy}
              onPress={() => void add(b.kind, b.source)}
            >
              <Text style={s.mediaBtnTxt}>{b.label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {busy && (
        <ActivityIndicator color="#d4a518" style={{ marginVertical: 8 }} />
      )}

      {!!error && <Text style={s.error}>{error}</Text>}

      <Pressable onPress={() => void load()}>
        <Text style={s.hint}>🔄 بروزرسانی لینکها</Text>
      </Pressable>

      {loading && <ActivityIndicator color="#d4a518" />}

      {!loading && items.length === 0 && (
        <Text style={s.hint}>هنوز عکس یا فیلمی ثبت نشده است.</Text>
      )}

      {items.map((it) => (
        <View key={it.id} style={s.mediaItem}>
          <Pressable onPress={() => void openViewer(it)}>
            {it.media_type === 'image' && it.url ? (
              <Image
                source={{ uri: it.url }}
                style={s.thumb}
                resizeMode="cover"
              />
            ) : (
              <View style={[s.thumb, s.videoBox]}>
                <Text style={s.videoIcon}>🎥</Text>
              </View>
            )}
          </Pressable>

          <View style={{ flex: 1 }}>
            <Text style={s.mediaMeta}>
              {it.media_type === 'image' ? 'عکس' : 'فیلم'}
              {' · '}
              {it.size_bytes
                ? `${Math.round(it.size_bytes / 1024)} کیلوبایت`
                : 'حجم نامشخص'}
            </Text>

            {it.url ? (
              <Pressable onPress={() => void openViewer(it)}>
                <Text style={s.mediaLink}>
                  {it.media_type === 'image'
                    ? 'نمایش تمامصفحه'
                    : 'پخش با پخشگر گوشی'}
                </Text>
              </Pressable>
            ) : (
              <Text style={s.hint}>لینک موقت ساخته نشد؛ بروزرسانی بزن.</Text>
            )}
          </View>

          {canWrite && (
            <Pressable onPress={() => confirmRemove(it)}>
              <Text style={s.del}>حذف</Text>
            </Pressable>
          )}
        </View>
      ))}

      <Text style={s.note}>
        باکت خصوصی است و لینک عمومی وجود ندارد. لینکها ۱ ساعتهاند؛
        روی عکس کوچیک یا «نمایش تمامصفحه» بزن تا تصویر کامل داخل اپ بیاید.
        اگر بالا نیامد، «بروزرسانی لینکها» را بزن.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0b0b0d' },
  scroll: { padding: 16, paddingBottom: 48 },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    fontSize: 20, fontWeight: '700', color: '#ffffff', textAlign: 'right',
  },
  card: {
    backgroundColor: '#16171b', borderRadius: 14, borderWidth: 1,
    borderColor: '#2a2d35', padding: 16, marginBottom: 14,
  },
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
  multiline: { minHeight: 78, textAlignVertical: 'top' },
  hint: {
    fontSize: 12, color: '#8e95a2', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 21, marginTop: 4, marginBottom: 8,
  },
  seg: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8 },
  segBtn: {
    paddingVertical: 9, paddingHorizontal: 14,
    borderRadius: 9, backgroundColor: '#24262d',
  },
  segOn: { backgroundColor: '#d4a518' },
  segTxt: { color: '#e4e7ec', fontWeight: '700', fontSize: 13 },
  segTxtOn: { color: '#fff' },
  row: {
    flexDirection: 'row-reverse', alignItems: 'center', gap: 10,
    marginVertical: 8,
  },
  rowText: { flex: 1, textAlign: 'right', color: '#d0d5dd', fontSize: 15 },
  error: {
    color: '#ff5a36', textAlign: 'right', writingDirection: 'rtl',
    lineHeight: 23, marginVertical: 10,
  },
  line: {
    fontSize: 15, color: '#d0d5dd', textAlign: 'right',
    writingDirection: 'rtl', marginBottom: 7, lineHeight: 23,
  },
  lineLabel: { fontWeight: '700', color: '#f2f4f7' },
  price: {
    fontSize: 17, fontWeight: '700', color: '#e5b822',
    textAlign: 'right', writingDirection: 'rtl', marginVertical: 6,
  },
  note: {
    fontSize: 12, color: '#8e95a2', textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 21, marginTop: 10,
  },
  actions: { gap: 8, marginTop: 4 },
  mediaBtns: {
    flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 8, marginBottom: 10,
  },
  mediaBtn: {
    backgroundColor: '#24262d', borderRadius: 9,
    paddingVertical: 9, paddingHorizontal: 12,
  },
  mediaBtnTxt: { color: '#e4e7ec', fontWeight: '700', fontSize: 13 },
  mediaItem: {
    flexDirection: 'row-reverse', alignItems: 'center', gap: 10,
    borderTopWidth: 1, borderTopColor: '#24262d', paddingVertical: 10,
  },
  thumb: {
    width: 72, height: 72, borderRadius: 10, backgroundColor: '#24262d',
  },
  videoBox: { alignItems: 'center', justifyContent: 'center' },
  videoIcon: { fontSize: 28 },
  mediaMeta: {
    fontSize: 13, color: '#d0d5dd', textAlign: 'right', writingDirection: 'rtl',
  },
  mediaLink: {
    fontSize: 13, color: '#e5b822', fontWeight: '700',
    textAlign: 'right', writingDirection: 'rtl', marginTop: 4,
  },
  del: { color: '#ff5a36', fontWeight: '700', fontSize: 13 },
  viewerOverlay: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: '#0b0f10',
    zIndex: 999,
    elevation: 999,
  },
  viewerBar: {
    flexDirection: 'row-reverse', alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16, paddingTop: 36, paddingBottom: 8,
    height: 76,
  },
  viewerClose: {
    backgroundColor: '#1f2d2f', borderRadius: 9,
    paddingVertical: 9, paddingHorizontal: 14,
  },
  viewerCloseTxt: { color: '#fff', fontWeight: '700', fontSize: 15 },
  viewerZoom: { color: '#7dd3c8', fontWeight: '700', fontSize: 14 },
  fullImage: {
    width: Dimensions.get('window').width,
    height: Dimensions.get('window').height - 130,
    alignSelf: 'center',
  },
  viewerCaption: {
    color: '#9fb3b6', textAlign: 'center', fontSize: 12,
    paddingVertical: 8, writingDirection: 'rtl',
  },
  viewerErr: {
    color: '#ff9b8f', textAlign: 'center', fontSize: 12,
    paddingHorizontal: 16, paddingVertical: 6, writingDirection: 'rtl',
  },
});