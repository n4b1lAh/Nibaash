import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Languages, LogIn, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';

export function LoginPage() {
  const { login } = useAuth();
  const { lang, toggleLang, t } = useLanguage();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(username, password);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-950 via-teal-900 to-slate-900 flex flex-col items-center justify-center p-4">
      {/* Top Language Toggle */}
      <div className="w-full max-w-md flex justify-end mb-4">
        <button
          onClick={toggleLang}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-300 hover:bg-amber-200 text-amber-950 font-bold text-sm shadow-lg"
        >
          <Languages className="w-5 h-5" />
          <span>{lang === 'en' ? 'বাংলায় দেখুন (Bangla)' : 'Switch to English'}</span>
        </button>
      </div>

      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div className="bg-teal-800 text-white px-6 py-7 text-center">
          <div className="w-20 h-20 rounded-2xl bg-white p-1.5 mx-auto mb-3 flex items-center justify-center shadow-lg overflow-hidden">
            <img src="/logo.png" alt="নিবাস (Nibash) Logo" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-3xl font-extrabold">{t('appName')}</h1>
          <p className="text-teal-100 text-sm mt-1">{t('appSubtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="text-center mb-2">
            <h2 className="text-xl font-bold text-slate-900">{t('loginTitle')}</h2>
            <p className="text-sm text-slate-500">{t('loginSubtitle')}</p>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5">
              {t('username')}
            </label>
            <div className="relative">
              <User className="w-5 h-5 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t('username')}
                className="w-full h-12 pl-11 pr-4 rounded-xl border-2 border-slate-200 text-base font-medium"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1.5">
              {t('password')}
            </label>
            <div className="relative">
              <KeyRound className="w-5 h-5 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-12 pl-11 pr-4 rounded-xl border-2 border-slate-200 text-base font-medium"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-sm font-semibold">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-13 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold text-lg flex items-center justify-center gap-2 shadow-md transition"
          >
            <LogIn className="w-5 h-5" />
            <span>{loading ? t('signingIn') : t('signIn')}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
