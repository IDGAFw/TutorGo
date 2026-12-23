import type { ReactNode } from 'react';

export const inputCls = 'mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-blue-500';
export const btnPrimary = 'rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50';
export const btnGhost = 'rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50';

const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Ожидает', cls: 'bg-amber-50 text-amber-700' },
  confirmed: { label: 'Подтверждено', cls: 'bg-emerald-50 text-emerald-700' },
  cancelled: { label: 'Отменено', cls: 'bg-slate-100 text-slate-500' },
  completed: { label: 'Проведено', cls: 'bg-blue-50 text-blue-700' },
  approved: { label: 'Одобрен', cls: 'bg-emerald-50 text-emerald-700' },
  rejected: { label: 'Отклонён', cls: 'bg-rose-50 text-rose-700' },
};

export function Badge({ status, children }: { status: string; children?: ReactNode }) {
  const s = STATUS[status] ?? { label: status, cls: 'bg-slate-100 text-slate-600' };
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${s.cls}`}>{children ?? s.label}</span>;
}

export function Card({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export const ErrorNote = ({ message }: { message?: string }) =>
  message ? <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{message}</p> : null;

export const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-slate-400">{children}</p>;

const initials = (name: string) => name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();

export function Avatar({ name, size = 'h-16 w-16 text-lg' }: { name: string; size?: string }) {
  return <span className={`flex shrink-0 items-center justify-center rounded-xl bg-blue-100 font-bold text-blue-700 ${size}`} aria-hidden="true">{initials(name)}</span>;
}
