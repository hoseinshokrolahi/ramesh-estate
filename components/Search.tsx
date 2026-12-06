import React, { useState } from 'react';
import { Button, StyleSheet, Text, TextInput, View } from 'react-native';

import { supabase } from '../lib/supabase';
import {
  Chips,
  Opt,
  PTYPE_OPTIONS,
  ZONE_OPTIONS,
  amountOrNull,
  numberOrNull,
} from './PropertyExtras';

export type Deal = 'sale' | 'rent';
export type Units = 'any' | '1' | '2' | '3+';

export type FileFilters = {
  deal: Deal;
  ptype: string;
  zone: string | null;
  saleMax: number | null;
  depositMax: number | null;
  rentMax: number | null;
  units: Units;
  areaMin: number | null;
  areaMax: number | null;
  landMin: number | null;
};

export function emptyFilters(deal: Deal): FileFilters {
  return {
    deal,
    ptype: 'any',
    zone: null,
    saleMax: null,
    depositMax: null,
    rentMax: null,
    units: 'any',
    areaMin: null,
    areaMax: null,
    landMin: null,
  };
}

const UNIT_OPTIONS: Opt[] = [
  { key: 'any', label: 'همه' },
  { key: '1', label: 'تکواحدی' },
  { key: '2', label: 'دوواحدی' },
  { key: '3+', label: 'سه واحد به بالا' },
];

// فیلترها را روی کوئری سوار می‌کند؛ ترتیب و صفحه‌بندی بیرون انجام می‌شود
export function buildFileQuery(f: FileFilters, select: string): any {
  let q: any = supabase
    .from('properties')
    .select(select, { count: 'exact' })
    .eq('deal_type', f.deal)
    .eq('status', 'active');

  if (f.ptype !== 'any') q = q.eq('property_type', f.ptype);
  if (f.zone) q = q.eq('zone', f.zone);

  if (f.deal === 'sale' && f.saleMax !== null) {
    q = q.lte('sale_price_toman', f.saleMax);
  }
  if (f.deal === 'rent') {
    if (f.depositMax !== null) q = q.lte('deposit_toman', f.depositMax);
    if (f.rentMax !== null) q = q.lte('monthly_rent_toman', f.rentMax);
  }

  if (f.units === '1') q = q.eq('units_per_floor', 1);
  else if (f.units === '2') q = q.eq('units_per_floor', 2);
  else if (f.units === '3+') q = q.gte('units_per_floor', 3);

  if (f.areaMin !== null) q = q.gte('area_m2', f.areaMin);
  if (f.areaMax !== null) q = q.lte('area_m2', f.areaMax);
  if (f.landMin !== null) q = q.gte('land_area_m2', f.landMin);

  return q;
}

function Field({
  label, value, onChange, placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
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
        keyboardType="decimal-pad"
      />
    </View>
  );
}

export function SearchPanel({
  deal,
  onApply,
}: {
  deal: Deal;
  onApply: (f: FileFilters) => void;
}) {
  const [ptype, setPtype] = useState('any');
  const [zone, setZone] = useState<string | null>(null);
  const [saleIn, setSaleIn] = useState('');
  const [depIn, setDepIn] = useState('');
  const [rentIn, setRentIn] = useState('');
  const [units, setUnits] = useState<Units>('any');
  const [minIn, setMinIn] = useState('');
  const [maxIn, setMaxIn] = useState('');
  const [landIn, setLandIn] = useState('');
  const [err, setErr] = useState('');

  function apply() {
    try {
      const f: FileFilters = {
        deal,
        ptype,
        zone,
        units,
        saleMax: deal === 'sale' ? amountOrNull(saleIn, 1_000_000_000) : null,
        depositMax: deal === 'rent' ? amountOrNull(depIn, 1_000_000) : null,
        rentMax: deal === 'rent' ? amountOrNull(rentIn, 1_000_000) : null,
        areaMin: numberOrNull(minIn, 'حداقل متراژ'),
        areaMax: numberOrNull(maxIn, 'حداکثر متراژ'),
        landMin: numberOrNull(landIn, 'حداقل مساحت زمین'),
      };
      setErr('');
      onApply(f);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'ورودی نامعتبر است.');
    }
  }

  function reset() {
    setPtype('any');
    setZone(null);
    setSaleIn('');
    setDepIn('');
    setRentIn('');
    setUnits('any');
    setMinIn('');
    setMaxIn('');
    setLandIn('');
    setErr('');
    onApply(emptyFilters(deal));
  }

  return (
    <View>
      <Text style={s.label}>نوع ملک</Text>
      <Chips
        options={[{ key: 'any', label: 'همه' }, ...PTYPE_OPTIONS]}
        selected={[ptype]}
        onToggle={(k) => setPtype(k)}
      />

      <Text style={s.label}>منطقه</Text>
      <Chips
        options={ZONE_OPTIONS}
        selected={zone ? [zone] : []}
        onToggle={(k) => setZone(zone === k ? null : k)}
      />

      {deal === 'sale' ? (
        <Field
          label="سقف قیمت — میلیارد تومان"
          value={saleIn}
          onChange={setSaleIn}
          placeholder="مثلاً ۱۵ یعنی ۱۵ میلیارد"
        />
      ) : (
        <>
          <Field
            label="سقف رهن — میلیون تومان"
            value={depIn}
            onChange={setDepIn}
          />
          <Field
            label="سقف اجارهٔ ماهانه — میلیون تومان"
            value={rentIn}
            onChange={setRentIn}
          />
        </>
      )}

      <Text style={s.label}>تعداد واحد در طبقه</Text>
      <Chips
        options={UNIT_OPTIONS}
        selected={[units]}
        onToggle={(k) => setUnits(k as Units)}
      />

      <Field
        label="حداقل متراژ بنا (متر)"
        value={minIn}
        onChange={setMinIn}
      />
      <Field
        label="حداکثر متراژ بنا (متر)"
        value={maxIn}
        onChange={setMaxIn}
        placeholder="مثلاً ۱۰۰ یعنی تا ۱۰۰ متر"
      />
      <Field
        label="حداقل مساحت زمین (متر)"
        value={landIn}
        onChange={setLandIn}
        placeholder="برای زمین، ویلایی و کلنگی"
      />

      {!!err && <Text style={s.error}>{err}</Text>}

      <View style={s.btns}>
        <Button title="اعمال جستجو" color="#d4a518" onPress={apply} />
        <Button title="پاک کردن" onPress={reset} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  label: {
    fontSize: 14, color: '#d0d5dd', textAlign: 'right',
    marginBottom: 6, marginTop: 6, writingDirection: 'rtl',
  },
  block: { marginBottom: 8 },
  input: {
    borderWidth: 1, borderColor: '#383c47', backgroundColor: '#16171b',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 16, textAlign: 'right', writingDirection: 'rtl',
    color: '#f2f4f7',
  },
  error: {
    color: '#ff5a36', textAlign: 'right', writingDirection: 'rtl',
    lineHeight: 23, marginVertical: 8,
  },
  btns: { gap: 8, marginTop: 6 },
});