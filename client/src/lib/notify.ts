// Browser notifications and a small synthesized ping (no audio assets needed).
let ctx: AudioContext | null = null;

export function playPing(kind: 'message' | 'mention' | 'join' | 'leave' = 'message') {
  try {
    ctx ??= new AudioContext();
    const now = ctx.currentTime;
    const notes = { message: [880, 1320], mention: [988, 1480], join: [660, 990], leave: [990, 660] }[kind];
    notes.forEach((freq, i) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.09 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.18);
      osc.connect(gain).connect(ctx!.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.2);
    });
  } catch {
    /* audio blocked until user gesture */
  }
}

export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestNotificationPermission() {
  if (!notificationsSupported()) return 'denied' as NotificationPermission;
  if (Notification.permission === 'default') return Notification.requestPermission();
  return Notification.permission;
}

export function showNotification(title: string, body: string, icon: string | null, onClick: () => void) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(title, { body: body.slice(0, 180), icon: icon ?? '/favicon.svg', tag: title, silent: true });
    n.onclick = () => {
      window.focus();
      onClick();
      n.close();
    };
  } catch {
    /* some browsers require a service worker */
  }
}

/** Turn raw message markup into readable notification text. */
export function plainText(content: string, resolveUser: (id: string) => string, resolveChannel: (id: string) => string) {
  return content
    .replace(/<@!?([a-z0-9]+)>/g, (_, id) => `@${resolveUser(id)}`)
    .replace(/<@&([a-z0-9]+)>/g, '@role')
    .replace(/<#([a-z0-9]+)>/g, (_, id) => `#${resolveChannel(id)}`)
    .replace(/<a?:(\w+):[a-z0-9]+>/g, ':$1:')
    .replace(/\|\|[\s\S]*?\|\|/g, '▒▒▒▒')
    .replace(/[*_~`]/g, '');
}
