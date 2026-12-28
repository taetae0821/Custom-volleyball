import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Gender } from '@cv/shared';
import { useToast } from '../store/toast';

export function Button({ variant = 'default', busy, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'ghost' | 'danger'; busy?: boolean }) {
  return <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy} className={`btn btn-${variant} ${className}`}>{busy ? '처리 중…' : children}</button>;
}
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''}`} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && <div className="modal-body"><header><h2>{title}</h2><button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">✕</button></header>{children}</div>}
    </dialog>
  );
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}
export const GENDER_OPTIONS = [{ value: 'M', label: '남자부' }, { value: 'F', label: '여자부' }] as const satisfies readonly { value: Gender; label: string }[];
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children}</div>;
}
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return <header className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="page-actions">{children}</div>}</header>;
}
export const coins = (n: number): string => n.toLocaleString('ko-KR');
export function Coin({ n }: { n: number }) { return <span className="coin"><i aria-hidden />{coins(n)}</span>; }
export function Spinner({ text = '불러오는 중' }: { text?: string }) { return <div className="spinner" role="status"><i aria-hidden /><span>{text}</span></div>; }
export function Toasts() {
  const { items, remove } = useToast();
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}><span>{t.text}</span>
          {t.action && <button type="button" onClick={() => { t.action?.run(); remove(t.id); }}>{t.action.label}</button>}
          <button type="button" className="toast-x" aria-label="닫기" onClick={() => remove(t.id)}>✕</button></div>
      ))}
    </div>
  );
}
