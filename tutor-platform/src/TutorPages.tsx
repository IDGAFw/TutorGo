import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, Check, Clock3, GraduationCap, ShieldCheck, Star, Video } from 'lucide-react';
import { api, formatDateTime, money, useApi, useSession } from './api';
import SiteHeader, { BrandLogo } from './SiteHeader';
import { Avatar, btnPrimary, ErrorNote } from './ui';

type Profile = {
  id: string; fullName: string; bio: string; education: string; experienceYears: number; hourlyRate: number; city: string | null;
  formats: ('online' | 'offline')[]; isVerified: boolean; rating: number; reviewCount: number;
  subjects: { subjectId: number; slug: string; nameRu: string; level: string; price: number }[];
  reviews: { id: string; rating: number; comment: string; createdAt: string; studentName: string }[];
};
type Slot = { startsAt: string; endsAt: string; localStart: string };

// Kazakhstan uses a single UTC+5 zone without DST; tutor profiles default to Asia/Almaty.
const TZ_OFFSET = '+05:00';
const dayList = (n: number) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.now() + i * 86400_000);
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty' }).format(d);
  return { iso, day: d.toLocaleDateString('ru-RU', { weekday: 'short', timeZone: 'Asia/Almaty' }), num: Number(iso.slice(8)) };
});
const dayRange = (iso: string) => {
  const from = new Date(`${iso}T00:00:00${TZ_OFFSET}`);
  return { from: from.toISOString(), to: new Date(from.getTime() + 86400_000).toISOString() };
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { timeZone: 'Asia/Almaty', hour: '2-digit', minute: '2-digit' });

function PageFooter() {
  return (
    <footer className="mt-8 border-t border-slate-100 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-6 text-sm sm:px-8">
        <a href="/" aria-label="TutorGo.kz — главная"><BrandLogo className="text-lg" /></a>
        <span className="text-xs text-slate-400">Учиться — значит расти.</span>
      </div>
    </footer>
  );
}

const NotFound = ({ text = 'Репетитор не найден' }: { text?: string }) => (
  <main className="mx-auto max-w-3xl px-5 py-20 text-center">
    <h1 className="text-2xl font-bold">{text}</h1>
    <a href="/tutors" className="mt-4 inline-block text-blue-600 hover:underline">Вернуться к каталогу</a>
  </main>
);

function SlotPicker({ tutorId, onPick, picked }: { tutorId: string; onPick: (s: Slot) => void; picked?: string }) {
  const days = useMemo(() => dayList(7), []);
  const [date, setDate] = useState(days[1].iso);
  const { from, to } = dayRange(date);
  const slots = useApi<Slot[]>(`/tutors/${tutorId}/slots?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  return (
    <>
      <div className="mt-3 grid grid-cols-7 gap-1.5">
        {days.map((d) => (
          <button key={d.iso} type="button" onClick={() => setDate(d.iso)} className={`rounded-lg py-2 text-center ${date === d.iso ? 'bg-blue-600 text-white' : 'border border-slate-100 text-slate-600 hover:bg-blue-50'}`}>
            <span className="block text-[9px] opacity-70">{d.day}</span><span className="text-xs font-semibold">{d.num}</span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-xs font-medium text-slate-600">Свободное время (Алматы, UTC+5)</p>
      {slots.loading && <p className="mt-2 text-xs text-slate-400">Загрузка…</p>}
      {slots.error && <ErrorNote message={slots.error} />}
      {slots.data?.length === 0 && <p className="mt-2 text-xs text-slate-400">В этот день нет свободного времени.</p>}
      <div className="mt-2 grid grid-cols-3 gap-2">
        {slots.data?.map((s) => (
          <button key={s.startsAt} type="button" onClick={() => onPick(s)} className={`rounded-lg border px-2 py-2 text-xs ${picked === s.startsAt ? 'border-blue-600 bg-blue-50 font-semibold text-blue-600' : 'border-slate-200 text-slate-600 hover:border-blue-300'}`}>{timeLabel(s.startsAt)}</button>
        ))}
      </div>
    </>
  );
}

function TutorProfile({ tutorId }: { tutorId: string }) {
  const { data: t, error, loading } = useApi<Profile>(`/tutors/${tutorId}`);
  const [slot, setSlot] = useState<Slot>();
  if (loading) return <main className="mx-auto max-w-3xl px-5 py-20 text-center text-slate-400">Загрузка…</main>;
  if (error || !t) return <NotFound />;
  const rating = t.reviewCount ? t.rating.toFixed(1).replace('.', ',') : '—';
  const names = [...new Set(t.subjects.map((s) => s.nameRu))].join(', ');

  return (
    <>
      <main className="mx-auto max-w-7xl px-5 pb-10 pt-7 sm:px-8">
        <div className="mb-5 text-xs text-slate-400">
          <a href="/" className="hover:text-blue-600">Главная</a><span className="px-1.5">/</span>
          <a href="/tutors" className="hover:text-blue-600">Репетиторы</a><span className="px-1.5">/</span>{t.fullName}
        </div>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <Avatar name={t.fullName} size="h-24 w-24 text-2xl sm:h-28 sm:w-28" />
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex flex-wrap gap-2">
                {t.isVerified && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700">Документы проверены</span>}
                {t.formats.map((f) => <span key={f} className="rounded-full bg-orange-50 px-2.5 py-1 text-[11px] font-medium text-orange-700">{f === 'online' ? 'Онлайн' : `Очно${t.city ? ` · ${t.city}` : ''}`}</span>)}
              </div>
              <h1 className="text-2xl font-bold sm:text-3xl">{t.fullName}</h1>
              <p className="mt-1 text-sm text-slate-500">{names || 'Предметы не указаны'} · Опыт {t.experienceYears} лет</p>
              <div className="mt-2 flex items-center gap-1.5 text-sm">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" /><strong>{rating}</strong>
                <span className="text-slate-400">{t.reviewCount} отзывов</span>
              </div>
            </div>
          </div>
        </section>

        <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_330px]">
          <div className="space-y-5">
            <section id="about" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-xl font-bold">О репетиторе</h2>
              <p className="mt-4 whitespace-pre-line text-sm leading-7 text-slate-600">{t.bio}</p>
              <h3 className="mt-5 font-semibold">Предметы и цены</h3>
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {t.subjects.map((s) => (
                  <li key={`${s.subjectId}-${s.level}`} className="flex justify-between py-2"><span>{s.nameRu} · {s.level}</span><strong>{money(s.price)}</strong></li>
                ))}
                {t.subjects.length === 0 && <li className="py-2 text-slate-400">Репетитор ещё не указал предметы.</li>}
              </ul>
            </section>
            <section id="education" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-xl font-bold">Образование</h2>
              <div className="mt-4 flex gap-3"><GraduationCap className="h-5 w-5 shrink-0 text-blue-600" /><p className="text-sm text-slate-600">{t.education}</p></div>
            </section>
            <section id="reviews" className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-xl font-bold">Отзывы учеников</h2>
              {t.reviews.length === 0 && <p className="mt-3 text-sm text-slate-400">Отзывов пока нет: их оставляют ученики после проведённого занятия.</p>}
              {t.reviews.map((r) => (
                <article key={r.id} className="mt-5 border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between">
                    <div><strong className="text-sm">{r.studentName}</strong><p className="text-[11px] text-slate-400">{new Date(r.createdAt).toLocaleDateString('ru-RU')}</p></div>
                    <span className="text-amber-400" aria-label={`${r.rating} из 5 звёзд`}>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span>
                  </div>
                  <p className="mt-3 text-xs leading-6 text-slate-600">{r.comment}</p>
                </article>
              ))}
            </section>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-20">
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xl font-bold">{money(t.hourlyRate)} <span className="text-xs font-normal text-slate-400">/ 60 минут</span></p>
              <h2 className="mt-5 font-semibold">Выберите дату и время</h2>
              <SlotPicker tutorId={t.id} onPick={setSlot} picked={slot?.startsAt} />
              <a
                aria-disabled={!slot}
                href={slot ? `/booking/${t.id}?start=${encodeURIComponent(slot.startsAt)}` : undefined}
                className={`mt-4 block rounded-lg px-4 py-3 text-center text-sm font-semibold text-white transition ${slot ? 'bg-blue-600 hover:bg-blue-700' : 'cursor-not-allowed bg-slate-300'}`}
              >Забронировать занятие</a>
              <p className="mt-3 flex items-center gap-2 text-[11px] text-emerald-700"><ShieldCheck className="h-4 w-4" />Оплата — только после подтверждения репетитором</p>
            </section>
          </aside>
        </div>
      </main>
      <PageFooter />
    </>
  );
}

function BookingPage({ tutorId }: { tutorId: string }) {
  const session = useSession();
  const start = new URLSearchParams(window.location.search).get('start');
  const { data: t, error, loading } = useApi<Profile>(`/tutors/${tutorId}`);
  const [subjectKey, setSubjectKey] = useState('');
  const [format, setFormat] = useState<'online' | 'offline' | ''>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [done, setDone] = useState(false);
  const requestKey = useRef(crypto.randomUUID()); // idempotency key: a retried click never creates a second booking

  if (loading) return <main className="mx-auto max-w-3xl px-5 py-20 text-center text-slate-400">Загрузка…</main>;
  if (error || !t) return <NotFound />;
  if (!start || Number.isNaN(Date.parse(start))) return <NotFound text="Выберите время в профиле репетитора" />;

  const chosen = t.subjects.find((s) => `${s.subjectId}|${s.level}` === (subjectKey || `${t.subjects[0]?.subjectId}|${t.subjects[0]?.level}`));
  const fmt = format || t.formats[0];
  const loginUrl = `/login?next=${encodeURIComponent(`/booking/${t.id}?start=${encodeURIComponent(start)}`)}`;

  const submit = async () => {
    if (!chosen) return;
    setBusy(true);
    setErr(undefined);
    try {
      await api('/bookings', { method: 'POST', json: { tutorId: t.id, subjectId: chosen.subjectId, level: chosen.level, startsAt: start, format: fmt, clientRequestKey: requestKey.current } });
      setDone(true);
    } catch (e) {
      setErr((e as Error).message === 'This time slot is already taken' ? 'Это время уже занято. Выберите другое.' : (e as Error).message);
      setBusy(false);
    }
  };

  if (done) {
    return (
      <main className="mx-auto max-w-xl px-5 py-16">
        <section className="rounded-2xl border border-emerald-100 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><Check className="h-7 w-7" /></span>
          <h1 className="mt-5 text-2xl font-bold">Заявка отправлена</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">Время закреплено за вами. Репетитор отвечает в течение 24 часов; после подтверждения у вас будет 15 минут на оплату в личном кабинете.</p>
          <a href="/account" className="mt-6 inline-flex rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-700">Перейти в кабинет</a>
        </section>
      </main>
    );
  }

  return (
    <>
      <main className="mx-auto max-w-3xl px-5 pb-10 pt-7 sm:px-8">
        <a href={`/tutors/${t.id}`} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-blue-600"><ArrowLeft className="h-3.5 w-3.5" /> В профиль {t.fullName}</a>
        <h1 className="mt-5 text-2xl font-bold sm:text-3xl">Подтверждение заявки</h1>
        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex gap-3 border-b border-slate-100 pb-4"><Avatar name={t.fullName} size="h-12 w-12 text-sm" /><div><strong className="text-sm">{t.fullName}</strong><p className="mt-1 text-xs text-slate-500">{t.education}</p></div></div>
          <div className="space-y-3 py-4 text-sm text-slate-600">
            <p className="flex gap-2"><CalendarDays className="h-4 w-4 text-slate-400" />{formatDateTime(start)} (Алматы)</p>
            <p className="flex gap-2"><Clock3 className="h-4 w-4 text-slate-400" />60 минут</p>
            <label className="flex items-center gap-2"><Video className="h-4 w-4 text-slate-400" />Формат
              <select value={fmt} onChange={(e) => setFormat(e.target.value as 'online' | 'offline')} className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
                {t.formats.map((f) => <option key={f} value={f}>{f === 'online' ? 'Онлайн' : 'Очно'}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2">Предмет
              <select value={subjectKey || (chosen ? `${chosen.subjectId}|${chosen.level}` : '')} onChange={(e) => setSubjectKey(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
                {t.subjects.map((s) => <option key={`${s.subjectId}|${s.level}`} value={`${s.subjectId}|${s.level}`}>{s.nameRu} · {s.level} — {money(s.price)}</option>)}
              </select>
            </label>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 pt-4"><span className="text-sm text-slate-600">Стоимость занятия</span><strong className="text-xl">{chosen ? money(chosen.price) : '—'}</strong></div>
          <p className="mt-2 text-[11px] text-slate-400">Оплата не списывается сейчас: сначала репетитор подтверждает время.</p>
          <ErrorNote message={err} />
          {!session && <a href={loginUrl} className={`${btnPrimary} mt-4 block text-center`}>Войти, чтобы отправить заявку</a>}
          {session && session.user.role !== 'student' && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Бронировать могут только аккаунты учеников.</p>}
          {session?.user.role === 'student' && <button type="button" disabled={busy || !chosen} onClick={() => void submit()} className={`${btnPrimary} mt-4 w-full`}>Отправить заявку</button>}
          {t.subjects.length === 0 && <p className="mt-3 text-xs text-slate-500">У репетитора пока нет предметов для бронирования.</p>}
        </section>
      </main>
      <PageFooter />
    </>
  );
}

function TutorPages() {
  const parts = window.location.pathname.replace(/\/+$/, '').split('/');
  const tutorId = parts.at(-1) ?? '';
  const isBooking = parts[1] === 'booking';
  return (
    <div className="min-h-screen bg-[#f5f7fc] text-slate-800">
      <SiteHeader activePage="tutors" />
      {isBooking ? <BookingPage tutorId={tutorId} /> : <TutorProfile tutorId={tutorId} />}
    </div>
  );
}

export default TutorPages;
