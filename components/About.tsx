// components/About.tsx — نسخهٔ اختصاصی املاک رامش
import React, { useState } from 'react';
import {
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const LOGO_FULL = require('../assets/brand-full.png');
const LOGO_MARK = require('../assets/brand-mark.png');

const OFFICE_NAME = 'مشاورین املاک رامش';
const SUBTITLE = 'عضو رسمی اتحادیه مشاورین املاک تهران';
const ADDRESS = 'تهران، حکیمیه، بلوار بهار، ابتدای خیابان پورمختار، پلاک ۲۴۴';

const PHONES = [
  { title: 'مدیریت، سلیمانی', label: '۰۹۱۲۰۷۰۸۱۰۰', tel: '09120708100' },
  { title: 'مدیریت، عبدالهی', label: '۰۹۱۲۱۷۸۷۲۶۸', tel: '09121787268' },
  { title: 'تلفن دفتر ۱', label: '۰۲۱۷۷۳۰۰۴۵۰', tel: '02177300450' },
  { title: 'تلفن دفتر ۲', label: '۰۲۱۷۷۳۰۰۴۵۱', tel: '02177300451' },
];

const ABOUT_PARAGRAPHS = [
  'املاک رامش (عضو رسمی اتحادیه مشاورین املاک تهران) تخصصی‌ترین مرکز مشارکت در ساخت، خرید، فروش، رهن، اجاره و معاوضهٔ ملک ویلایی با آپارتمان در حکیمیه است.',
  'پوشش کامل تمام مناطق حکیمیه: فاز ۱، فاز ۲، فاز ۳، والفجر، کوی دانشگاه، خانه‌گستر و نهالستان، شادی و دیانت و سازمان آب.',
  'از مشاورهٔ دقیق و کارشناسی تا تنظیم قراردادهای مطمئن و قانونی در کنار شما هستیم.',
];

function open(url: string) {
  void Linking.openURL(url).catch(() => {});
}

export function AboutScreen({ onClose }: { onClose: () => void }) {
  return (
    <ScrollView style={s.root} contentContainerStyle={s.page}>
      <View style={s.header}>
        <Text style={s.title}>درباره ما</Text>
        <Pressable onPress={onClose} style={s.closeBtn}>
          <Text style={s.closeTxt}>بستن</Text>
        </Pressable>
      </View>

      <View style={s.logoBox}>
        <Image source={LOGO_FULL} style={s.hero} resizeMode="contain" />
      </View>

      <View style={s.card}>
        <Text style={s.name}>{OFFICE_NAME}</Text>
        <Text style={s.subBadge}>{SUBTITLE}</Text>
        {ABOUT_PARAGRAPHS.map((p, i) => (
          <Text key={i} style={s.text}>{p}</Text>
        ))}
      </View>

      <View style={s.card}>
        <Text style={s.section}>آدرس دفتر</Text>
        <Text style={s.text}>{ADDRESS}</Text>
      </View>

      <View style={s.card}>
        <Text style={s.section}>تماس با ما</Text>
        {PHONES.map((p) => (
          <Pressable
            key={p.tel}
            onPress={() => open('tel:' + p.tel)}
            style={s.callBtn}
          >
            <Text style={s.callTitle}>{p.title}</Text>
            <Text style={s.callTxt}>{p.label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={s.credit}>{'Designed & developed by Hosein Shokrolahi'}</Text>
      <Text style={s.credit}>{'© Hosein Shokrolahi · All rights reserved'}</Text>
    </ScrollView>
  );
}

function AboutModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.root}>
        <AboutScreen onClose={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

export function BrandBanner() {
  const [open, setOpen] = useState(false);
  return (
    <View style={s.bannerWrap}>
      <View style={s.logoBox}>
        <Image source={LOGO_FULL} style={s.bannerImg} resizeMode="contain" />
      </View>
      <Pressable onPress={() => setOpen(true)}>
        <Text style={s.bannerLink}>درباره ما و راه‌های تماس</Text>
      </Pressable>
      <AboutModal visible={open} onClose={() => setOpen(false)} />
    </View>
  );
}

export function BrandHeader() {
  const [open, setOpen] = useState(false);
  return (
    <View style={s.bar}>
      <Image source={LOGO_MARK} style={s.barLogo} resizeMode="contain" />
      <View style={{ flex: 1 }}>
        <Text style={s.barName}>{OFFICE_NAME}</Text>
        <Text style={s.barSub}>مشارکت در ساخت · خرید · فروش · رهن · اجاره</Text>
      </View>
      <Pressable onPress={() => setOpen(true)} style={s.barBtn}>
        <Text style={s.barBtnTxt}>درباره ما</Text>
      </Pressable>
      <AboutModal visible={open} onClose={() => setOpen(false)} />
    </View>
  );
}

const GOLD = '#e5b822';
const RED_ACCENT = '#e03418';
const BLACK_BG = '#0b0b0d';
const CARD_GRAY = '#16171b';
const WHITE = '#ffffff';
const SILVER = '#d0d5dd';
const GRAY_MUTED = '#8e95a2';
const BORDER_GRAY = '#2a2d35';

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: BLACK_BG },
  page: { padding: 16, paddingBottom: 48 },
  header: {
    flexDirection: 'row-reverse', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 12,
  },
  title: { fontSize: 20, fontWeight: '700', color: WHITE, textAlign: 'right' },
  closeBtn: {
    backgroundColor: '#24262d', borderRadius: 9,
    paddingVertical: 9, paddingHorizontal: 16,
  },
  closeTxt: { color: WHITE, fontWeight: '700', fontSize: 14 },
  logoBox: {
    backgroundColor: '#000000', borderRadius: 16, borderWidth: 1,
    borderColor: GOLD, alignItems: 'center',
    paddingVertical: 12, paddingHorizontal: 8, marginBottom: 14,
  },
  hero: { width: 310, height: 135 },
  card: {
    backgroundColor: CARD_GRAY, borderRadius: 14, borderWidth: 1,
    borderColor: BORDER_GRAY, padding: 16, marginBottom: 14,
  },
  name: {
    fontSize: 19, fontWeight: '700', color: GOLD,
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 4,
  },
  subBadge: {
    fontSize: 12, fontWeight: '700', color: RED_ACCENT,
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 10,
  },
  section: {
    fontSize: 15, fontWeight: '700', color: WHITE,
    textAlign: 'right', writingDirection: 'rtl', marginBottom: 8,
  },
  text: {
    fontSize: 14, color: SILVER, textAlign: 'right',
    writingDirection: 'rtl', lineHeight: 26, marginBottom: 8,
  },
  callBtn: {
    backgroundColor: '#1f2128', borderRadius: 10, borderWidth: 1,
    borderColor: GOLD, paddingVertical: 10, marginTop: 8,
  },
  callTitle: {
    color: SILVER, fontSize: 12, textAlign: 'center', marginBottom: 2,
  },
  callTxt: {
    color: GOLD, fontWeight: '700', fontSize: 16, textAlign: 'center',
  },
  credit: {
    fontSize: 11, color: GRAY_MUTED, textAlign: 'center', marginTop: 4,
  },
  bannerWrap: { marginBottom: 12 },
  bannerImg: { width: 290, height: 126 },
  bannerLink: {
    color: GOLD, fontWeight: '700', fontSize: 13,
    textAlign: 'center', marginBottom: 6,
  },
  bar: {
    flexDirection: 'row-reverse', alignItems: 'center', gap: 10,
    backgroundColor: '#000000', paddingHorizontal: 12, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: RED_ACCENT,
  },
  barLogo: { width: 56, height: 42 },
  barName: {
    color: GOLD, fontWeight: '700', fontSize: 15,
    textAlign: 'right', writingDirection: 'rtl',
  },
  barSub: {
    color: SILVER, fontSize: 11,
    textAlign: 'right', writingDirection: 'rtl', marginTop: 2,
  },
  barBtn: {
    borderWidth: 1, borderColor: GOLD, borderRadius: 9,
    paddingVertical: 7, paddingHorizontal: 12,
  },
  barBtnTxt: { color: GOLD, fontWeight: '700', fontSize: 12 },
});