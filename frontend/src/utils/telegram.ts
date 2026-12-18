interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
      photo_url?: string;
    };
  };
  colorScheme?: 'light' | 'dark';
  themeParams?: Record<string, string>;
  ready: () => void;
  expand: () => void;
  openTelegramLink?: (url: string) => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

const DEV_ID_KEY = 'ludo_dev_user_id';
const DEV_NAME_KEY = 'ludo_dev_user_name';

export function getTelegramWebApp(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

export function initTelegramApp(): { colorScheme: 'light' | 'dark'; startRoomCode: string | null } {
  const tg = getTelegramWebApp();
  if (tg) {
    try {
      tg.ready();
      tg.expand();
    } catch {
      // Ignore outside Telegram
    }
  }

  // Extract room invite code from Telegram start_param or URL ?room=XXXX
  let startRoomCode: string | null = null;
  const startParam = tg?.initDataUnsafe?.start_param || '';
  if (startParam.toLowerCase().startsWith('room_')) {
    startRoomCode = startParam.slice(5).toUpperCase();
  }

  const urlParams = new URLSearchParams(window.location.search);
  const urlRoom = urlParams.get('room') || urlParams.get('tgWebAppStartParam');
  if (!startRoomCode && urlRoom) {
    startRoomCode = urlRoom.toLowerCase().startsWith('room_')
      ? urlRoom.slice(5).toUpperCase()
      : urlRoom.toUpperCase();
  }

  const colorScheme = tg?.colorScheme === 'light' ? 'light' : 'dark';
  return { colorScheme, startRoomCode };
}

export function getAuthIdentity(): {
  initData: string;
  devId: string;
  devName: string;
  isTelegram: boolean;
  displayName: string;
  avatar: string;
} {
  const tg = getTelegramWebApp();
  const tgUser = tg?.initDataUnsafe?.user;
  if (tg?.initData && tgUser) {
    const displayName = `${tgUser.first_name} ${tgUser.last_name || ''}`.trim() || tgUser.username || 'بازیکن';
    return {
      initData: tg.initData,
      devId: String(tgUser.id),
      devName: displayName,
      isTelegram: true,
      displayName,
      avatar: tgUser.photo_url || '',
    };
  }

  let devId = localStorage.getItem(DEV_ID_KEY);
  if (!devId) {
    devId = String(Math.floor(100000 + Math.random() * 899999));
    localStorage.setItem(DEV_ID_KEY, devId);
  }
  let devName = localStorage.getItem(DEV_NAME_KEY);
  if (!devName) {
    devName = `بازیکن ${devId.slice(-3)}`;
    localStorage.setItem(DEV_NAME_KEY, devName);
  }

  return {
    initData: '',
    devId,
    devName,
    isTelegram: false,
    displayName: devName,
    avatar: '',
  };
}

export function setDevDisplayName(name: string): void {
  const cleaned = name.trim().slice(0, 24);
  if (cleaned) {
    localStorage.setItem(DEV_NAME_KEY, cleaned);
  }
}

export function hapticImpact(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft' = 'light'): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.impactOccurred(style);
  } catch {
    // Fallback vibration on supported mobile browsers
    if (navigator.vibrate) {
      navigator.vibrate(style === 'heavy' ? 35 : style === 'medium' ? 20 : 10);
    }
  }
}

export function hapticNotify(type: 'error' | 'success' | 'warning'): void {
  try {
    getTelegramWebApp()?.HapticFeedback?.notificationOccurred(type);
  } catch {
    if (navigator.vibrate) {
      navigator.vibrate(type === 'success' ? [20, 40, 25] : [40, 30, 40]);
    }
  }
}

export function buildRoomInviteLink(
  roomCode: string,
  botUsername: string,
  shortName?: string
): string {
  const cleanBot = (botUsername || 'ludo_miniapp_bot').replace(/^@/, '');
  if (shortName) {
    return `https://t.me/${cleanBot}/${shortName}?startapp=room_${roomCode}`;
  }
  return `https://t.me/${cleanBot}?startapp=room_${roomCode}`;
}

export function shareRoomOnTelegram(
  roomCode: string,
  botUsername: string,
  shortName?: string
): void {
  const inviteLink = buildRoomInviteLink(roomCode, botUsername, shortName);
  const text = `🎲 بیا لدو (منچ) بازی کنیم! کد اتاق: ${roomCode}`;
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(inviteLink)}&text=${encodeURIComponent(text)}`;
  const tg = getTelegramWebApp();
  if (tg?.openTelegramLink) {
    tg.openTelegramLink(shareUrl);
  } else {
    window.open(shareUrl, '_blank', 'noopener,noreferrer');
  }
}
