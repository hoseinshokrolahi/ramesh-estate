// lib/webAlert.ts
// در مرورگر، Alert.alert کاری نمی‌کند؛ اینجا به alert و confirm مرورگر وصل می‌شود
import { Alert, Platform } from 'react-native';

if (Platform.OS === 'web') {
  const g = globalThis as any;

  (Alert as any).alert = (title?: string, message?: string, buttons?: any[]) => {
    const text = [title, message].filter(Boolean).join('\n\n');

    if (!buttons || buttons.length <= 1) {
      g.alert(text);
      buttons?.[0]?.onPress?.();
      return;
    }

    const cancel = buttons.find((b) => b.style === 'cancel');
    const action = buttons.find((b) => b.style !== 'cancel');

    if (g.confirm(text)) action?.onPress?.();
    else cancel?.onPress?.();
  };
}