import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export type Opt = { key: string; label: string };

// این نام‌ها باید دقیقاً با CHECK دیتابیس یکی باشند
export const ZONES = [
  'فاز ۱', 'فاز ۲', 'فاز ۳', 'والفجر', 'کوی دانشگاه',
  'خانه گستر و نهالستان', 'شادی و دیانت', 'سازمان آب',
];

export const ZONE_OPTIONS: Opt[] = ZONES.map((z) => ({ key: z, label: z }));

export const PTYPE_OPTIONS: Opt[] = [
  { key: 'apartment', label: 'آپارتمان' },
  { key: 'villa', label: 'ویلایی' },
  { key: 'kolangi', label: 'ویلایی کلنگی' },
  { key: 'land', label: 'زمین' },
  { key: 'shop', label: 'مغازه' },
  { key: 'office', label: 'دفتر / اداری' },
];

export const ORIENT_OPTIONS: Opt[] = [
  { key: 'north', label: 'شمالی' },
  { key: 'south', label: 'جنوبی' },
  { key: 'east', label: 'شرقی' },
  { key: 'west', label: 'غربی' },
];

export const DOC_OPTIONS: Opt[] = [
  { key: 'six_dong', label: 'ششدانگ' },
  { key: 'booklet', label: 'سند / دفترچه' },
  { key: 'shared', label: 'مشاع' },
  { key: 'agreement', label: 'قولنامه‌ای' },
  { key: 'other', label: 'سایر' },
];

export const VACANCY_OPTIONS: Opt[] = [
  { key: 'vacant', label: 'تخلیه' },
  { key: 'tenant', label: 'مستاجر دارد' },
  { key: 'owner', label: 'مالک ساکن است' },
  { key: 'unknown', label: 'نامشخص' },
];

export function labelOf(list: Opt[], key: string | null | undefined): string {
  if (!key) return 'نامشخص';
  return list.find((o) => o.key === key)?.label ?? key;
}

export function labelsOf(list: Opt[], keys: string[] | null | undefined): string {
  if (!keys || keys.length === 0) return 'نامشخص';
  return keys.map((k) => labelOf(list, k)).join(' + ');
}

export function isLandType(pt: string | null | undefined): boolean {
  return pt === 'villa' || pt === 'kolangi' || pt === 'land';
}

export function toggleIn(list: string[], key: string): string[] {
  return list.includes(key) ? list.filter((x) => x !== key) : [...list, key];
}

const FA = '۰۱۲۳۴۵۶۷۸۹';
const AR = '٠١٢٣٤٥٦٧٨٩';

export function normalizeNum(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
    .replace(/[,\u066C\s]/g, '')
    .replace(/\u066B/g, '.');
}

export function numberOrNull(input: string, label: string): number | null {
  const n = normalizeNum(input);
  if (!n) return null;
  if (!/^\d+(\.\d+)?$/.test(n)) {
    throw new Error(`${label} را عددی وارد کن.`);
  }
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) {
    throw new Error(`${label} باید بزرگتر از صفر باشد.`);
  }
  return v;
}

export function amountOrNull(input: string, multiplier: number): number | null {
  const n = normalizeNum(input);
  if (!n) return null;
  if (!/^\d+(\.\d+)?$/.test(n)) {
    throw new Error('مبلغ را عددی وارد کن؛ مثلاً ۲۵ یا ۲۵٫۵.');
  }
  const v = Math.round(Number(n) * multiplier);
  if (!Number.isSafeInteger(v)) throw new Error('مبلغ خیلی بزرگ است.');
  return v;
}

// چیپ چندانتخابی یا تک‌انتخابی
export function Chips({
  options,
  selected,
  onToggle,
}: {
  options: Opt[];
  selected: string[];
  onToggle: (key: string) => void;
}) {
  return (
    <View style={cs.wrap}>
      {options.map((o) => {
        const on = selected.includes(o.key);
        return (
          <Pressable
            key={o.key}
            onPress={() => onToggle(o.key)}
            style={[cs.chip, on && cs.on]}
          >
            <Text style={[cs.txt, on && cs.txtOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const cs = StyleSheet.create({
  wrap: {
    flexDirection: 'row-reverse',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  chip: {
    backgroundColor: '#24262d',
    borderRadius: 9,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  on: { backgroundColor: '#d4a518' },
  txt: { color: '#e4e7ec', fontWeight: '700', fontSize: 13 },
  txtOn: { color: '#fff' },
});