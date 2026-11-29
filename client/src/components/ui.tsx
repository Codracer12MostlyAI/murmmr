import { Gem, Loader2, Rocket, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { PresenceStatus } from '@shared/constants';
import { useStore } from '../store/store';
import { colorFor, cx, formatDate, initials } from '../lib/utils';

// ------------------------------------------------------------------ logo
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  // Unique gradient id: a duplicate id inside a hidden subtree stops the gradient rendering.
  const id = `murmur-g-${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2ee6c4" />
          <stop offset="1" stopColor="#0e9f8a" />
        </linearGradient>
      </defs>
      <path d="M32 4C16.5 4 5 14.6 5 28.5c0 7.6 3.5 14.2 9.2 18.7L12 58l11.6-6.3c2.7.8 5.5 1.2 8.4 1.2 15.5 0 27-10.6 27-24.4S47.5 4 32 4z" fill={`url(#${id})`} />
      <g fill="none" stroke="#06231f" strokeWidth="4.2" strokeLinecap="round">
        <path d="M22 23.5v10" />
        <path d="M29 18.5v20" />
        <path d="M36 21.5v14" />
        <path d="M43 25.5v6" />
      </g>
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cx('flex items-center gap-2.5', className)}>
      <LogoMark size={36} />
      <span className="text-2xl font-extrabold tracking-tight">murmur</span>
    </div>
  );
}

// ------------------------------------------------------------------ avatar + presence
export const STATUS_COLORS: Record<PresenceStatus, string> = {
  online: 'var(--success)',
  idle: 'var(--warning)',
  dnd: 'var(--danger)',
  offline: 'var(--text-faint)',
};
export const STATUS_LABELS: Record<string, string> = { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', offline: 'Offline', invisible: 'Invisible' };

export function StatusDot({ status, size = 10, ring = 'var(--bg-side)', className }: { status: PresenceStatus; size?: number; ring?: string; className?: string }) {
  return (
    <span
      className={cx('block rounded-full', className)}
      style={{ width: size, height: size, background: STATUS_COLORS[status], boxShadow: `0 0 0 ${Math.max(2, size / 4)}px ${ring}` }}
      title={STATUS_LABELS[status]}
    />
  );
}

interface AvatarProps {
  user: { id: string; displayName: string; avatarUrl: string | null; presence?: PresenceStatus };
  size?: number;
  showStatus?: boolean;
  ring?: string;
  speaking?: boolean;
  className?: string;
}

export function Avatar({ user, size = 40, showStatus, ring, speaking, className }: AvatarProps) {
  const [broken, setBroken] = useState(false);
  const dot = Math.max(10, Math.round(size * 0.3));
  return (
    <div className={cx('relative shrink-0', className)} style={{ width: size, height: size }}>
      <div
        className={cx('flex h-full w-full items-center justify-center overflow-hidden rounded-full font-semibold text-white transition-shadow', speaking && 'speaking-ring')}
        style={{ background: user.avatarUrl && !broken ? 'transparent' : colorFor(user.id), fontSize: size * 0.38 }}
      >
        {user.avatarUrl && !broken ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} draggable={false} /> : initials(user.displayName)}
      </div>
      {showStatus && user.presence && (
        <span className="absolute -right-0.5 -bottom-0.5">
          <StatusDot status={user.presence} size={dot} ring={ring} />
        </span>
      )}
    </div>
  );
}

/** Live user lookup so presence/profile updates re-render everywhere. */
export function useUser<T extends { id: string }>(user: T) {
  const live = useStore((s) => s.users[user.id]);
  return live ? { ...user, ...live } : user;
}

// ------------------------------------------------------------------ badges
export function PremiumBadge({ since, size = 16 }: { since?: string | null; size?: number }) {
  return (
    <span title={`Chorus member${since ? ` since ${formatDate(since)}` : ''}`} className="chorus-gradient chorus-shine inline-flex items-center justify-center rounded-md" style={{ width: size + 4, height: size + 4 }}>
      <Gem size={size - 4} className="text-white" strokeWidth={2.5} />
    </span>
  );
}

export function BoostBadge({ size = 14 }: { size?: number }) {
  return (
    <span title="Amplifying this server" className="inline-flex items-center text-[#ff6fb1]">
      <Rocket size={size} strokeWidth={2.5} />
    </span>
  );
}

// ------------------------------------------------------------------ buttons & inputs
type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'chorus' | 'link';

export function Button({ variant = 'primary', loading, className, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; loading?: boolean }) {
  const styles: Record<ButtonVariant, string> = {
    primary: 'bg-brand text-brand-contrast hover:bg-brand-strong',
    secondary: 'bg-active text-text hover:bg-hover hover:brightness-125',
    danger: 'bg-danger text-white hover:brightness-110',
    ghost: 'text-text hover:bg-hover',
    chorus: 'chorus-gradient chorus-shine text-white shadow-lg hover:brightness-110',
    link: 'text-brand hover:underline px-0',
  };
  return (
    <button
      {...props}
      disabled={props.disabled || loading}
      className={cx(
        'inline-flex h-9 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-all active:scale-[0.98] disabled:opacity-50',
        styles[variant],
        className,
      )}
    >
      {loading && <Loader2 size={16} className="animate-spin" />}
      {children}
    </button>
  );
}

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className={cx('mb-1.5 block text-xs font-bold uppercase tracking-wide', error ? 'text-danger' : 'text-muted')}>
        {label}
        {error && <span className="font-medium normal-case italic"> — {error}</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={cx('h-10 w-full rounded-md border border-transparent bg-input px-3 text-sm text-text placeholder:text-faint outline-none transition focus:border-brand', className)}
    />
  );
}

export function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-brand' : 'bg-faint/50')}
    >
      <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('animate-spin text-muted', className)} />;
}

// ------------------------------------------------------------------ modal
/** Close on Escape, but only for the top-most stacked layer. */
export function useEscape(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const layers = document.querySelectorAll('[data-layer]');
      if (layers[layers.length - 1] === ref.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

export function Modal({ onClose, children, className, wide }: { onClose: () => void; children: ReactNode; className?: string; wide?: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  useEscape(layer, onClose);
  return createPortal(
    <div ref={layer} data-layer className="fixed inset-0 z-50 flex animate-fade items-center justify-center bg-black/65 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('max-h-[90vh] w-full animate-pop overflow-y-auto rounded-xl bg-chat shadow-float', wide ? 'max-w-2xl' : 'max-w-md', className)} role="dialog" aria-modal>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function ModalHeader({ title, subtitle, onClose }: { title: ReactNode; subtitle?: ReactNode; onClose?: () => void }) {
  return (
    <div className="relative px-6 pt-6 pb-3 text-center">
      <h2 className="text-xl font-bold">{title}</h2>
      {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
      {onClose && (
        <button onClick={onClose} className="absolute top-4 right-4 rounded p-1 text-muted hover:text-text" aria-label="Close">
          <X size={20} />
        </button>
      )}
    </div>
  );
}

export function ModalFooter({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-end gap-2 rounded-b-xl bg-side px-6 py-4">{children}</div>;
}

// ------------------------------------------------------------------ popover / menu
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

export function MenuItem({ icon, label, onClick, danger, right, className }: { icon?: ReactNode; label: ReactNode; onClick?: () => void; danger?: boolean; right?: ReactNode; className?: string }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        'flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left text-sm font-medium transition-colors',
        danger ? 'text-danger hover:bg-danger hover:text-white' : 'text-muted hover:bg-brand hover:text-brand-contrast',
        className,
      )}
    >
      <span className="truncate">{label}</span>
      {right ?? icon}
    </button>
  );
}

export function MenuPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('z-40 min-w-[200px] animate-pop rounded-lg border border-line bg-float p-1.5 shadow-float', className)}>{children}</div>;
}

export function Tooltip({ label, children, side = 'top' }: { label: ReactNode; children: ReactNode; side?: 'top' | 'right' | 'bottom' }) {
  const pos = { top: 'bottom-full left-1/2 -translate-x-1/2 mb-2', right: 'left-full top-1/2 -translate-y-1/2 ml-3', bottom: 'top-full left-1/2 -translate-x-1/2 mt-2' }[side];
  return (
    <div className="group/tt relative inline-flex">
      {children}
      <div className={cx('pointer-events-none absolute z-50 hidden whitespace-nowrap rounded-md bg-float px-2.5 py-1.5 text-sm font-semibold text-text shadow-float group-hover/tt:block', pos)}>{label}</div>
    </div>
  );
}

// ------------------------------------------------------------------ toasts
export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            'animate-slide-up rounded-lg px-4 py-2.5 text-sm font-medium shadow-float',
            t.kind === 'error' ? 'bg-danger text-white' : t.kind === 'success' ? 'bg-success text-[#04211c]' : 'bg-float text-text border border-line',
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, body }: { icon: ReactNode; title: string; body?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-8 text-center text-muted">
      <div className="text-faint">{icon}</div>
      <div className="font-semibold text-text">{title}</div>
      {body && <div className="max-w-sm text-sm">{body}</div>}
    </div>
  );
}

/** Empty-state art: the logo bubble with sound rings radiating out. */
export function WaveIllustration({ size = 160 }: { size?: number }) {
  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      {[1, 0.72, 0.46].map((scale, i) => (
        <span
          key={i}
          className="absolute rounded-full border border-brand/30"
          style={{ width: size * scale, height: size * scale, opacity: 0.35 + i * 0.2, animation: `breathe ${3 + i * 0.6}s ease-in-out ${i * 0.4}s infinite` }}
        />
      ))}
      <div className="relative flex items-center justify-center rounded-3xl bg-brand-soft p-4">
        <LogoMark size={size * 0.3} />
      </div>
    </div>
  );
}
