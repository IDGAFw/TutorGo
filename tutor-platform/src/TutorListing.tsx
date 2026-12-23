import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Heart, Search, SlidersHorizontal, Star } from 'lucide-react';
import { api, money, useApi, useSession, type Subject, type TutorCard } from './api';
import SiteHeader, { BrandLogo } from './SiteHeader';
import { Avatar } from './ui';

const PAGE_SIZE = 6;
const formatTutorCount = (count: number) => {
  const lastTwo = count % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return `${count} репетиторов`;
  if (count % 10 === 1) return `${count} репетитор`;
  if (count % 10 >= 2 && count % 10 <= 4) return `${count} репетитора`;
  return `${count} репетиторов`;
};
const selectCls = 'w-full appearance-none rounded-lg border border-slate-200 bg-white px-3 py-2.5 pr-9 outline-none focus:border-blue-500';

type Result = { items: TutorCard[]; total: number; page: number; pageSize: number };

function TutorListing() {
  const session = useSession();
  const initialSubject = new URLSearchParams(window.location.search).get('subject') ?? '';
  const subjects = useApi<Subject[]>('/subjects');
  const [subject, setSubject] = useState(initialSubject);
  const [format, setFormat] = useState(() => {
    const value = new URLSearchParams(window.location.search).get('format');
    return value === 'online' || value === 'offline' ? value : '';
  });
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [minRating, setMinRating] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [availableOn, setAvailableOn] = useState('');
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favNotice, setFavNotice] = useState<string>();

  // "Предмет" from the landing page may be a human name ("Математика"): map it to a slug when subjects arrive.
  const slug = useMemo(() => {
    if (!subject) return '';
    const byName = subjects.data?.find((s) => s.nameRu.toLowerCase().startsWith(subject.toLowerCase()));
    return subjects.data?.some((s) => s.slug === subject) ? subject : byName?.slug ?? '';
  }, [subject, subjects.data]);

  const qs = new URLSearchParams();
  if (slug) qs.set('subject', slug);
  if (format) qs.set('format', format);
  if (minPrice) qs.set('minPrice', minPrice);
  if (maxPrice) qs.set('maxPrice', maxPrice);
  if (minRating) qs.set('minRating', minRating);
  if (verifiedOnly) qs.set('verifiedOnly', 'true');
  if (availableOn) qs.set('availableOn', availableOn);
  qs.set('page', String(page));
  qs.set('pageSize', String(PAGE_SIZE));
  const waitingForSubjects = !!subject && !subjects.data && !subjects.error;
  const result = useApi<Result>(waitingForSubjects ? null : `/tutors?${qs.toString()}`);

  useEffect(() => {
    if (session?.user.role !== 'student') return;
    api<{ id: string }[]>('/favorites').then((f) => setFavorites(f.map((x) => x.id))).catch(() => undefined);
  }, [session?.user.role]);

  const toggleFavorite = async (id: string) => {
    if (session?.user.role !== 'student') {
      setFavNotice('Избранное доступно ученикам: войдите в аккаунт ученика.');
      return;
    }
    const has = favorites.includes(id);
    setFavorites((c) => (has ? c.filter((x) => x !== id) : [...c, id]));
    try {
      await api(`/favorites/${id}`, { method: has ? 'DELETE' : 'PUT' });
    } catch {
      setFavorites((c) => (has ? [...c, id] : c.filter((x) => x !== id)));
    }
  };

  const reset = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('subject');
    url.searchParams.delete('format');
    window.history.replaceState(null, '', url);
    setSubject(''); setFormat(''); setMinPrice(''); setMaxPrice(''); setMinRating(''); setVerifiedOnly(false); setAvailableOn(''); setFavoritesOnly(false); setPage(1);
  };
  const upd = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  const changeSubject = (value: string) => {
    upd(setSubject)(value);
    const url = new URL(window.location.href);
    if (value) url.searchParams.set('subject', value);
    else url.searchParams.delete('subject');
    window.history.replaceState(null, '', url);
  };

  const items = (result.data?.items ?? []).filter((t) => !favoritesOnly || favorites.includes(t.id));
  const total = result.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const subjectName = subjects.data?.find((s) => s.slug === slug)?.nameRu;
  const today = new Date().toISOString().slice(0, 10);

  const filters = (
    <div className="space-y-5 text-[13px]">
      <label className="block">
        <span className="mb-2 block font-medium text-slate-700">Предмет</span>
        <span className="relative block">
          <select value={slug} onChange={(e) => changeSubject(e.target.value)} className={selectCls}>
            <option value="">Любой предмет</option>
            {subjects.data?.map((s) => <option key={s.id} value={s.slug}>{s.nameRu}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
        </span>
      </label>
      <label className="block">
        <span className="mb-2 block font-medium text-slate-700">Формат</span>
        <span className="relative block">
          <select value={format} onChange={(e) => upd(setFormat)(e.target.value)} className={selectCls}>
            <option value="">Любой</option>
            <option value="online">Онлайн</option>
            <option value="offline">Очно</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-400" />
        </span>
      </label>
      <div className="border-t border-slate-100 pt-4">
        <p className="mb-2 font-medium text-slate-700">Цена за 60 минут, ₸</p>
        <div className="flex gap-2">
          <input aria-label="Минимальная цена" type="number" min="0" placeholder="от" value={minPrice} onChange={(e) => upd(setMinPrice)(e.target.value)} className="w-1/2 rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-blue-500" />
          <input aria-label="Максимальная цена" type="number" min="0" placeholder="до" value={maxPrice} onChange={(e) => upd(setMaxPrice)(e.target.value)} className="w-1/2 rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-blue-500" />
        </div>
      </div>
      <div className="border-t border-slate-100 pt-4">
        <p className="mb-3 font-medium text-slate-700">Рейтинг</p>
        {[['', 'Любой'], ['4', 'От 4,0'], ['4.5', 'От 4,5']].map(([v, label]) => (
          <label key={v} className="mb-2 flex cursor-pointer items-center gap-2 text-slate-600">
            <input type="radio" name="rating" checked={minRating === v} onChange={() => upd(setMinRating)(v)} className="accent-blue-600" />{label}
          </label>
        ))}
      </div>
      <div className="border-t border-slate-100 pt-4">
        <label className="mb-3 flex cursor-pointer items-center gap-2 text-slate-600">
          <input type="checkbox" checked={verifiedOnly} onChange={(e) => upd(setVerifiedOnly)(e.target.checked)} className="accent-blue-600" />Документы проверены
        </label>
        <label className="block text-slate-600">Есть свободное время в день
          <input type="date" min={today} value={availableOn} onChange={(e) => upd(setAvailableOn)(e.target.value)} className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 outline-none focus:border-blue-500" />
        </label>
      </div>
      <button type="button" onClick={() => setFiltersOpen(false)} className="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white transition hover:bg-blue-700 lg:hidden">
        Показать {formatTutorCount(total)}
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f5f7fc] text-slate-800">
      <SiteHeader activePage="tutors" favoritesActive={favoritesOnly} favoriteCount={favorites.length} onFavoritesClick={() => { if (session?.user.role === 'student') { setFavoritesOnly(!favoritesOnly); } else setFavNotice('Избранное доступно ученикам: войдите в аккаунт ученика.'); }} />
      <main className="mx-auto max-w-7xl px-5 pb-10 pt-7 sm:px-8 sm:pt-8">
        <div className="mb-2 text-xs text-slate-400">
          <a href="/" className="hover:text-blue-600">Главная</a><span className="px-1.5">/</span><span>Репетиторы</span>
          <span className="px-1.5">/</span><span>{subjectName ?? 'Все предметы'}</span>
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-800 sm:text-3xl">{subjectName ? `Репетиторы · ${subjectName}` : 'Репетиторы по всем предметам'}</h1>
        <p className="mt-1 text-sm text-slate-500">Сравнивайте цену, рейтинг и проверенные документы, затем выбирайте свободное время.</p>
        {subjects.data && subjects.data.length > 0 && (
          <nav aria-label="Выбор предмета" className="mt-4 flex gap-2 overflow-x-auto pb-2">
            {[{ slug: '', nameRu: 'Все предметы' }, ...subjects.data].map((item) => (
              <button
                key={item.slug}
                type="button"
                aria-pressed={slug === item.slug}
                onClick={() => {
                  changeSubject(item.slug);
                }}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition ${slug === item.slug ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700'}`}
              >{item.nameRu}</button>
            ))}
          </nav>
        )}
        {favNotice && <p role="status" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{favNotice}</p>}

        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
          <aside className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold">Фильтры</h2>
              <button type="button" onClick={reset} className="text-xs text-blue-600 hover:underline">Сбросить</button>
            </div>
            <div className="hidden lg:block">{filters}</div>
            <div className="lg:hidden">
              <button type="button" onClick={() => setFiltersOpen(!filtersOpen)} className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-medium">
                <span className="flex items-center gap-2"><SlidersHorizontal className="h-4 w-4" /> Настроить фильтры</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} />
              </button>
              {filtersOpen && <div className="pt-5">{filters}</div>}
            </div>
          </aside>

          <section aria-label="Список репетиторов">
            <p className="mb-3 text-sm text-slate-500" aria-live="polite">
              {result.loading || waitingForSubjects ? 'Загрузка…' : `Найдено ${formatTutorCount(total)} · сначала с высоким рейтингом`}
            </p>
            {result.error && <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-6 py-8 text-center text-sm text-rose-700">Не удалось загрузить каталог: {result.error}. Проверьте, что сервер запущен.</p>}
            <div className="space-y-3">
              {items.map((t) => (
                <article key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
                    <div>
                      <div className="flex gap-3 sm:gap-4">
                        <Avatar name={t.fullName} size="h-16 w-16 text-lg sm:h-20 sm:w-20" />
                        <div className="min-w-0 flex-1">
                          <h3 className="font-semibold text-slate-800">{t.fullName}</h3>
                          <p className="mt-1 text-xs text-slate-500">{t.subjects.map((s) => s.nameRu).filter((v, i, a) => a.indexOf(v) === i).join(', ') || 'Предметы не указаны'} · Опыт {t.experienceYears} лет</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            <span className="font-semibold">{t.reviewCount ? t.rating.toFixed(1).replace('.', ',') : 'Нет оценок'}</span>
                            {t.reviewCount > 0 && <span className="text-slate-400">{t.reviewCount} отзывов</span>}
                          </div>
                          {t.isVerified && <span className="mt-1.5 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-medium text-emerald-700">Документы проверены</span>}
                        </div>
                        <button type="button" aria-label={favorites.includes(t.id) ? 'Убрать из избранного' : 'Добавить в избранное'} aria-pressed={favorites.includes(t.id)} onClick={() => void toggleFavorite(t.id)} className="h-fit text-slate-400 transition hover:text-rose-500">
                          <Heart className={`h-5 w-5 ${favorites.includes(t.id) ? 'fill-rose-500 text-rose-500' : ''}`} />
                        </button>
                      </div>
                      <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-slate-500">{t.bio}</p>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-100 pt-3 sm:min-w-32 sm:flex-col sm:items-end sm:border-0 sm:pt-0">
                      <div className="sm:text-right">
                        <p className="text-lg font-bold text-slate-800">{money(t.price)}</p>
                        <p className="text-[10px] text-slate-400">за 60 минут</p>
                        <div className="mt-1 flex gap-1 sm:justify-end">
                          {t.formats.map((f) => <span key={f} className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] text-emerald-700">{f === 'online' ? 'Онлайн' : 'Очно'}</span>)}
                        </div>
                      </div>
                      <a href={`/tutors/${t.id}`} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 sm:mt-3">Выбрать репетитора</a>
                    </div>
                  </div>
                  {availableOn && <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-[11px] text-emerald-700"><CalendarDays className="h-3.5 w-3.5" />Есть свободное время {new Date(availableOn).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</div>}
                </article>
              ))}
              {!result.loading && !result.error && items.length === 0 && (
                <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
                  <Search className="mx-auto h-8 w-8 text-slate-300" />
                  <h3 className="mt-3 font-semibold">Репетиторы не найдены</h3>
                  <p className="mt-1 text-sm text-slate-500">Измените фильтры или сбросьте их.</p>
                  <button type="button" onClick={reset} className="mt-4 text-sm font-medium text-blue-600 hover:underline">Сбросить фильтры</button>
                </div>
              )}
            </div>

            {total > PAGE_SIZE && (
              <nav aria-label="Страницы репетиторов" className="mt-5 flex items-center justify-center gap-2">
                <button type="button" aria-label="Предыдущая страница" disabled={page === 1} onClick={() => setPage(page - 1)} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                <span className="text-sm text-slate-600">Страница {page} из {pageCount}</span>
                <button type="button" aria-label="Следующая страница" disabled={page >= pageCount} onClick={() => setPage(page + 1)} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
              </nav>
            )}
          </section>
        </div>
      </main>
      <footer className="mt-4 border-t border-slate-100 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-6 text-sm sm:px-8">
          <a href="/" aria-label="TutorGo.kz — главная"><BrandLogo className="text-lg" /></a>
          <span className="text-xs text-slate-400">Учиться — значит расти.</span>
        </div>
      </footer>
    </div>
  );
}

export default TutorListing;
