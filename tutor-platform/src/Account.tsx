import { useState } from 'react';
import { api, formatDateTime, money, openProtectedFile, useApi, useSession, type Booking, type Subject, type User } from './api';
import SiteHeader from './SiteHeader';
import { Avatar, Badge, btnGhost, btnPrimary, Card, Empty, ErrorNote, inputCls } from './ui';

type Notification = { id: string; type: string; isRead: boolean; createdAt: string };

const NOTE_TEXT: Record<string, string> = {
  'booking.requested': 'Новая заявка на занятие',
  'booking.accepted': 'Репетитор принял заявку — оплатите занятие',
  'booking.declined': 'Репетитор отклонил заявку',
  'booking.confirmed': 'Занятие подтверждено и оплачено',
  'booking.cancelled': 'Занятие отменено',
  'booking.expired': 'Время ожидания заявки истекло',
  'booking.completed': 'Занятие проведено — оставьте отзыв',
  'message.new': 'Новое сообщение',
  'document.approved': 'Документ одобрен — профиль проверен',
  'document.rejected': 'Документ отклонён',
};

/** Runs an async action with busy/error state shared by buttons in a card. */
function useAction(after: () => void) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
      after();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { run, error, busy };
}

function Notifications({ tick }: { tick: number }) {
  const [reload, setReload] = useState(0);
  const n = useApi<{ items: Notification[]; unread: number }>('/notifications', tick + reload);
  const items = n.data?.items.slice(0, 6) ?? [];
  return (
    <Card title={`Уведомления${n.data?.unread ? ` · ${n.data.unread}` : ''}`}>
      {items.length === 0 && <Empty>Пока нет уведомлений.</Empty>}
      <ul className="space-y-2 text-sm">
        {items.map((x) => (
          <li key={x.id} className="flex items-center justify-between gap-3">
            <span className={x.isRead ? 'text-slate-400' : 'font-medium'}>{NOTE_TEXT[x.type] ?? x.type}<span className="ml-2 text-[11px] text-slate-400">{formatDateTime(x.createdAt)}</span></span>
            {!x.isRead && <button className={btnGhost} onClick={() => void api(`/notifications/${x.id}/read`, { method: 'POST' }).then(() => setReload((v) => v + 1))}>Прочитано</button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Chat({ bookingId }: { bookingId: string }) {
  const [reload, setReload] = useState(0);
  const msgs = useApi<{ id: string; body: string; unread: boolean; senderId: string; createdAt: string }[]>(`/bookings/${bookingId}/messages`, reload);
  const me = useSession()?.user.id;
  const { run, error, busy } = useAction(() => setReload((v) => v + 1));
  return (
    <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs">
      {msgs.data?.length === 0 && <Empty>Сообщений нет.</Empty>}
      <ul className="space-y-1.5">{msgs.data?.map((m) => <li key={m.id} className={m.senderId === me ? 'text-right text-blue-700' : 'text-slate-700'}>{m.body}</li>)}</ul>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const input = e.currentTarget.elements.namedItem('body') as HTMLInputElement; const body = input.value.trim(); if (body) void run(async () => { await api(`/bookings/${bookingId}/messages`, { method: 'POST', json: { body } }); input.value = ''; }); }}>
        <input name="body" maxLength={2000} placeholder="Сообщение" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5" />
        <button disabled={busy} className={btnGhost}>Отправить</button>
      </form>
      <ErrorNote message={error} />
    </div>
  );
}

function BookingRow({ b, role, onChange }: { b: Booking; role: 'student' | 'tutor'; onChange: () => void }) {
  const { run, error, busy } = useAction(onChange);
  const [chat, setChat] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewing, setReviewing] = useState(false);
  const lessonOver = new Date(b.endsAt) <= new Date();
  const post = (path: string, json?: unknown) => api(path, { method: 'POST', json });
  const reason = (label: string) => window.prompt(label)?.trim();

  const pay = async (outcome: 'success' | 'fail') => {
    const co = await api<{ paymentId: string }>('/payments/checkout', { method: 'POST', json: { bookingId: b.id } });
    await post(`/payments/${co.paymentId}/sandbox-pay`, { outcome });
  };

  return (
    <li className="rounded-xl border border-slate-100 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold">{role === 'student' ? b.tutorName : b.studentName} · {b.subjectName}</p>
          <p className="mt-1 text-xs text-slate-500">{formatDateTime(b.startsAt)} · {b.durationMinutes} мин · {b.format === 'online' ? 'онлайн' : 'очно'} · {money(b.priceAmount)}</p>
        </div>
        <Badge status={b.status} />
      </div>
      {b.status === 'pending' && !b.tutorAcceptedAt && b.expiresAt && <p className="mt-2 text-[11px] text-amber-700">Ответ репетитора до {formatDateTime(b.expiresAt)}</p>}
      {b.status === 'pending' && b.tutorAcceptedAt && b.expiresAt && <p className="mt-2 text-[11px] text-amber-700">Оплатите до {formatDateTime(b.expiresAt)}</p>}
      {b.cancelReason && <p className="mt-2 text-[11px] text-slate-400">Причина: {b.cancelReason}</p>}
      {b.meetingUrl && <p className="mt-2 text-xs"><a className="text-blue-600 hover:underline" href={b.meetingUrl} target="_blank" rel="noreferrer noopener">Ссылка на занятие</a></p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {role === 'student' && b.status === 'pending' && b.tutorAcceptedAt && (
          <>
            <button disabled={busy} className={btnPrimary} onClick={() => void run(() => pay('success'))}>Оплатить (sandbox)</button>
            <button disabled={busy} className={btnGhost} onClick={() => void run(() => pay('fail'))}>Имитировать отказ оплаты</button>
          </>
        )}
        {role === 'tutor' && b.status === 'pending' && !b.tutorAcceptedAt && (
          <>
            <button disabled={busy} className={btnPrimary} onClick={() => void run(() => post(`/bookings/${b.id}/accept`))}>Принять</button>
            <button disabled={busy} className={btnGhost} onClick={() => { const r = reason('Причина отказа'); if (r) void run(() => post(`/bookings/${b.id}/decline`, { reason: r })); }}>Отклонить</button>
          </>
        )}
        {(b.status === 'pending' || (b.status === 'confirmed' && !lessonOver)) && (
          <button disabled={busy} className={btnGhost} onClick={() => { const r = reason('Причина отмены'); if (r) void run(() => post(`/bookings/${b.id}/cancel`, { reason: r })); }}>Отменить</button>
        )}
        {role === 'tutor' && b.status === 'confirmed' && lessonOver && <button disabled={busy} className={btnPrimary} onClick={() => void run(() => post(`/bookings/${b.id}/complete`))}>Отметить проведённым</button>}
        {role === 'student' && b.status === 'completed' && <button className={btnGhost} onClick={() => setReviewing(!reviewing)}>Оставить отзыв</button>}
        {(b.status === 'pending' || b.status === 'confirmed' || b.status === 'completed') && <button className={btnGhost} onClick={() => setChat(!chat)}>Сообщения</button>}
      </div>

      {reviewing && (
        <form className="mt-3 flex flex-wrap items-center gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); const comment = String(new FormData(e.currentTarget).get('comment')); void run(() => post(`/bookings/${b.id}/review`, { rating, comment })); }}>
          <select value={rating} onChange={(e) => setRating(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1.5" aria-label="Оценка">{[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>{r} ★</option>)}</select>
          <input required name="comment" maxLength={2000} placeholder="Ваш отзыв" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5" />
          <button disabled={busy} className={btnPrimary}>Отправить</button>
        </form>
      )}
      {chat && <Chat bookingId={b.id} />}
      <ErrorNote message={error} />
    </li>
  );
}

function Bookings({ role, tick, onChange }: { role: 'student' | 'tutor'; tick: number; onChange: () => void }) {
  const list = useApi<Booking[]>('/bookings', tick);
  return (
    <Card title={role === 'student' ? 'Мои занятия' : 'Заявки и занятия'}>
      {list.error && <ErrorNote message={list.error} />}
      {list.data?.length === 0 && <Empty>{role === 'student' ? <>Занятий пока нет. <a className="text-blue-600 hover:underline" href="/tutors">Найти репетитора</a></> : 'Заявок пока нет.'}</Empty>}
      <ul className="space-y-3">{list.data?.map((b) => <BookingRow key={b.id} b={b} role={role} onChange={onChange} />)}</ul>
    </Card>
  );
}

// ---- tutor-only blocks -------------------------------------------------------------------------
type OwnProfile = { bio: string; education: string; experienceYears: number; hourlyRate: number; city: string | null; formats: string[]; meetingUrl: string | null; isVerified: boolean; subjects: { subjectId: number; level: string; price: number; nameRu: string }[] };
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function ProfileCard() {
  const [reload, setReload] = useState(0);
  const p = useApi<OwnProfile>('/tutor/me/profile', reload);
  const { run, error, busy } = useAction(() => setReload((v) => v + 1));
  const [saved, setSaved] = useState(false);
  const missing = p.error === 'Profile not created yet';
  const d = p.data;
  if (p.loading) return <Card title="Профиль"><Empty>Загрузка…</Empty></Card>;
  return (
    <Card title="Профиль репетитора" action={d?.isVerified ? <Badge status="approved">Проверен</Badge> : undefined}>
      {missing && <p className="mb-3 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">Заполните профиль, чтобы появиться в каталоге.</p>}
      <form key={reload} className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const formats = ['online', 'offline'].filter((x) => f.get(`f_${x}`));
        void run(async () => {
          await api('/tutor/me/profile', { method: 'PUT', json: { bio: f.get('bio'), education: f.get('education'), experienceYears: Number(f.get('exp')), hourlyRate: Number(f.get('rate')), city: f.get('city') || undefined, formats, meetingUrl: f.get('meet') || undefined } });
          setSaved(true);
        });
      }}>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">О себе (от 10 символов)<textarea required minLength={10} name="bio" rows={3} defaultValue={d?.bio} className={inputCls} /></label>
        <label className="text-xs font-medium text-slate-600">Образование<input required name="education" defaultValue={d?.education} className={inputCls} /></label>
        <label className="text-xs font-medium text-slate-600">Город<input name="city" defaultValue={d?.city ?? ''} className={inputCls} /></label>
        <label className="text-xs font-medium text-slate-600">Опыт, лет<input required type="number" min={0} max={60} name="exp" defaultValue={d?.experienceYears ?? 1} className={inputCls} /></label>
        <label className="text-xs font-medium text-slate-600">Ставка за 60 минут, ₸<input required type="number" min={1} name="rate" defaultValue={d?.hourlyRate ?? 2000} className={inputCls} /></label>
        <label className="text-xs font-medium text-slate-600 sm:col-span-2">Ссылка на онлайн-комнату (https, видна только после оплаты)<input name="meet" type="url" defaultValue={d?.meetingUrl ?? ''} className={inputCls} /></label>
        <div className="flex items-center gap-4 text-xs text-slate-600 sm:col-span-2">
          <label className="flex items-center gap-1.5"><input type="checkbox" name="f_online" defaultChecked={d ? d.formats.includes('online') : true} /> Онлайн</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="f_offline" defaultChecked={d?.formats.includes('offline')} /> Очно</label>
        </div>
        <div className="sm:col-span-2"><button disabled={busy} className={btnPrimary}>Сохранить профиль</button>{saved && !error && <span className="ml-3 text-xs text-emerald-700">Сохранено</span>}<ErrorNote message={error} /></div>
      </form>
    </Card>
  );
}

function SubjectsCard() {
  const subjects = useApi<Subject[]>('/subjects');
  const [reload, setReload] = useState(0);
  const p = useApi<OwnProfile>('/tutor/me/profile', reload);
  const [rows, setRows] = useState<{ subjectId: number; level: string; price: number }[] | null>(null);
  const { run, error, busy } = useAction(() => { setRows(null); setReload((v) => v + 1); });
  if (!p.data || !subjects.data) return null;
  const current = rows ?? p.data.subjects.map(({ subjectId, level, price }) => ({ subjectId, level, price }));
  const set = (i: number, patch: Partial<(typeof current)[number]>) => setRows(current.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Card title="Предметы и цены" action={<button className={btnGhost} onClick={() => setRows([...current, { subjectId: subjects.data![0].id, level: 'Школа', price: p.data!.hourlyRate }])}>+ Добавить</button>}>
      {current.length === 0 && <Empty>Добавьте хотя бы один предмет.</Empty>}
      <div className="space-y-2">
        {current.map((r, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <select aria-label="Предмет" value={r.subjectId} onChange={(e) => set(i, { subjectId: Number(e.target.value) })} className="rounded-lg border border-slate-200 px-2 py-2 text-sm">{subjects.data!.map((s) => <option key={s.id} value={s.id}>{s.nameRu}</option>)}</select>
            <input aria-label="Уровень" value={r.level} onChange={(e) => set(i, { level: e.target.value })} className="w-36 rounded-lg border border-slate-200 px-2 py-2 text-sm" />
            <input aria-label="Цена" type="number" min={1} value={r.price} onChange={(e) => set(i, { price: Number(e.target.value) })} className="w-28 rounded-lg border border-slate-200 px-2 py-2 text-sm" />
            <button className={btnGhost} onClick={() => setRows(current.filter((_, j) => j !== i))}>Удалить</button>
          </div>
        ))}
      </div>
      <button disabled={busy} className={`${btnPrimary} mt-4`} onClick={() => void run(() => api('/tutor/me/subjects', { method: 'PUT', json: { subjects: current } }))}>Сохранить предметы</button>
      <ErrorNote message={error} />
    </Card>
  );
}

function AvailabilityCard() {
  const [reload, setReload] = useState(0);
  const a = useApi<{ weekday: number; start: string; end: string }[]>('/tutor/me/availability', reload);
  const [rows, setRows] = useState<{ weekday: number; start: string; end: string }[] | null>(null);
  const { run, error, busy } = useAction(() => { setRows(null); setReload((v) => v + 1); });
  if (!a.data) return null;
  const current = rows ?? a.data;
  return (
    <Card title="Расписание (время Алматы)" action={<button className={btnGhost} onClick={() => setRows([...current, { weekday: 1, start: '16:00', end: '20:00' }])}>+ Окно</button>}>
      {current.length === 0 && <Empty>Укажите, когда вы проводите занятия.</Empty>}
      <div className="space-y-2">
        {current.map((w, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
            <select aria-label="День недели" value={w.weekday} onChange={(e) => setRows(current.map((x, j) => (j === i ? { ...x, weekday: Number(e.target.value) } : x)))} className="rounded-lg border border-slate-200 px-2 py-2">{WEEKDAYS.map((n, d) => <option key={n} value={d + 1}>{n}</option>)}</select>
            <input aria-label="Начало" type="time" value={w.start} onChange={(e) => setRows(current.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} className="rounded-lg border border-slate-200 px-2 py-2" />–
            <input aria-label="Конец" type="time" value={w.end} onChange={(e) => setRows(current.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} className="rounded-lg border border-slate-200 px-2 py-2" />
            <button className={btnGhost} onClick={() => setRows(current.filter((_, j) => j !== i))}>Удалить</button>
          </div>
        ))}
      </div>
      <button disabled={busy} className={`${btnPrimary} mt-4`} onClick={() => void run(() => api('/tutor/me/availability', { method: 'PUT', json: { windows: current } }))}>Сохранить расписание</button>
      <ErrorNote message={error} />
    </Card>
  );
}

type Doc = { id: string; originalName: string; status: string; decisionReason: string | null; tutorName?: string };

function DocumentsCard() {
  const [reload, setReload] = useState(0);
  const docs = useApi<Doc[]>('/tutor/me/documents', reload);
  const { run, error, busy } = useAction(() => setReload((v) => v + 1));
  return (
    <Card title="Документы для проверки">
      <p className="text-xs text-slate-500">Диплом или сертификат: PDF, JPEG или PNG до 10 МБ. Документ видят только вы и администратор.</p>
      <input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} className="mt-3 text-xs" onChange={(e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const fd = new FormData();
        fd.append('file', file);
        void run(() => api('/tutor/me/documents', { method: 'POST', body: fd }));
        e.target.value = '';
      }} />
      <ErrorNote message={error} />
      <ul className="mt-4 space-y-2 text-sm">
        {docs.data?.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>{d.originalName}{d.decisionReason && <span className="ml-2 text-xs text-slate-400">({d.decisionReason})</span>}</span>
            <Badge status={d.status} />
          </li>
        ))}
        {docs.data?.length === 0 && <Empty>Документы не загружены.</Empty>}
      </ul>
    </Card>
  );
}

function Payouts() {
  const p = useApi<{ id: string; amount: number; status: string; createdAt: string }[]>('/tutor/me/payouts');
  return (
    <Card title="Выплаты">
      {p.data?.length === 0 && <Empty>Выплаты появятся после проведённых оплаченных занятий.</Empty>}
      <ul className="space-y-2 text-sm">{p.data?.map((x) => <li key={x.id} className="flex justify-between"><span>{formatDateTime(x.createdAt)}</span><span>{money(x.amount)} · <Badge status={x.status}>{{ pending: 'в очереди', processing: 'в обработке', completed: 'выплачено' }[x.status] ?? x.status}</Badge></span></li>)}</ul>
    </Card>
  );
}

// ---- admin -------------------------------------------------------------------------------------
function AdminView() {
  const [reload, setReload] = useState(0);
  const docs = useApi<Doc[]>('/admin/documents?status=pending', reload);
  const users = useApi<(User & { isActive: boolean })[]>('/admin/users', reload);
  const rec = useApi<{ id: string; reason: string; createdAt: string }[]>('/admin/reconciliation', reload);
  const { run, error } = useAction(() => setReload((v) => v + 1));
  return (
    <div className="space-y-5">
      <Card title="Документы на проверке">
        {docs.data?.length === 0 && <Empty>Очередь пуста.</Empty>}
        <ul className="space-y-2 text-sm">
          {docs.data?.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{d.tutorName} — {d.originalName}</span>
              <span className="flex gap-2">
                <button className={btnGhost} onClick={() => void openProtectedFile(`/documents/${d.id}/file`)}>Открыть</button>
                <button className={btnPrimary} onClick={() => void run(() => api(`/admin/documents/${d.id}/review`, { method: 'POST', json: { decision: 'approved' } }))}>Одобрить</button>
                <button className={btnGhost} onClick={() => { const reason = window.prompt('Причина отказа')?.trim(); if (reason) void run(() => api(`/admin/documents/${d.id}/review`, { method: 'POST', json: { decision: 'rejected', reason } })); }}>Отклонить</button>
              </span>
            </li>
          ))}
        </ul>
        <ErrorNote message={error} />
      </Card>
      <Card title="Пользователи">
        <ul className="space-y-2 text-sm">
          {users.data?.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{u.fullName} <span className="text-xs text-slate-400">· {u.email} · {u.role}</span></span>
              {u.role !== 'admin' && <button className={btnGhost} onClick={() => void run(() => api(`/admin/users/${u.id}/${u.isActive ? 'deactivate' : 'activate'}`, { method: 'POST' }))}>{u.isActive ? 'Деактивировать' : 'Активировать'}</button>}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Сверка платежей (требуют ручной обработки)">
        {rec.data?.length === 0 && <Empty>Нет расхождений.</Empty>}
        <ul className="space-y-1 text-sm">{rec.data?.map((r) => <li key={r.id}>{formatDateTime(r.createdAt)} — {r.reason}</li>)}</ul>
      </Card>
    </div>
  );
}

export default function Account() {
  const session = useSession();
  const [tick, setTick] = useState(0);
  const bump = () => setTick((v) => v + 1);

  if (!session) {
    window.location.replace('/login?next=/account');
    return null;
  }
  const { user } = session;
  return (
    <div className="min-h-screen bg-[#f5f7fc] text-slate-800">
      <SiteHeader />
      <main className="mx-auto max-w-4xl space-y-5 px-5 pb-12 pt-8 sm:px-8">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-center gap-4">
            <Avatar name={user.fullName} size="h-16 w-16 text-xl sm:h-20 sm:w-20 sm:text-2xl" />
            <div className="min-w-0">
              <span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">{{ student: 'Ученик', tutor: 'Репетитор', admin: 'Администратор' }[user.role]}</span>
              <h1 className="mt-1 break-words text-xl font-bold sm:text-2xl">{user.fullName}</h1>
              <p className="mt-1 break-all text-sm text-slate-500">{user.email}</p>
            </div>
          </div>
        </section>
        <Notifications tick={tick} />
        {user.role === 'student' && <Bookings role="student" tick={tick} onChange={bump} />}
        {user.role === 'tutor' && (
          <>
            <Bookings role="tutor" tick={tick} onChange={bump} />
            <ProfileCard />
            <SubjectsCard />
            <AvailabilityCard />
            <DocumentsCard />
            <Payouts />
          </>
        )}
        {user.role === 'admin' && <AdminView />}
      </main>
    </div>
  );
}
