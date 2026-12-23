import { useState, type FormEvent } from 'react';
import { login, register } from './api';
import SiteHeader from './SiteHeader';
import { btnPrimary, ErrorNote, inputCls } from './ui';

export default function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const next = new URLSearchParams(window.location.search).get('next');

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      if (mode === 'login') await login(String(f.get('email')), String(f.get('password')));
      else await register({ email: String(f.get('email')), password: String(f.get('password')), fullName: String(f.get('fullName')), role: 'student' });
      window.location.assign(next && next.startsWith('/') ? next : '/account');
    } catch (err) {
      setError((err as Error).message === 'Invalid credentials' ? 'Неверная почта или пароль' : (err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f7fc] text-slate-800">
      <SiteHeader />
      <main className="mx-auto max-w-md px-5 py-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-bold">{mode === 'login' ? 'Вход в TutorGo' : 'Регистрация ученика'}</h1>
          <form onSubmit={submit} className="mt-5 space-y-4">
            {mode === 'register' && (
              <label className="block text-xs font-medium text-slate-600">Имя и фамилия
                <input required minLength={2} name="fullName" autoComplete="name" className={inputCls} />
              </label>
            )}
            <label className="block text-xs font-medium text-slate-600">Электронная почта
              <input required type="email" name="email" autoComplete="email" className={inputCls} />
            </label>
            <label className="block text-xs font-medium text-slate-600">Пароль {mode === 'register' && '(не короче 8 символов)'}
              <input required type="password" minLength={mode === 'register' ? 8 : undefined} name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className={inputCls} />
            </label>
            <ErrorNote message={error} />
            <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>{mode === 'login' ? 'Войти' : 'Создать аккаунт'}</button>
          </form>
          <p className="mt-4 text-center text-xs text-slate-500">
            {mode === 'login' ? <>Нет аккаунта? <a className="text-blue-600 hover:underline" href="/register">Зарегистрироваться</a> · <a className="text-blue-600 hover:underline" href="/become-tutor">Стать репетитором</a></> : <>Уже есть аккаунт? <a className="text-blue-600 hover:underline" href="/login">Войти</a></>}
          </p>
        </section>
      </main>
    </div>
  );
}
