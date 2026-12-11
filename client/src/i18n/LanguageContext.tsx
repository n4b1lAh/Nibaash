import React, { createContext, useContext, useState } from 'react';
import { Lang, TranslationKey, translations } from './translations';

interface LanguageContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem('vaara_lang');
    return saved === 'bn' ? 'bn' : 'en';
  });

  const setLang = (next: Lang) => {
    setLangState(next);
    localStorage.setItem('vaara_lang', next);
    document.documentElement.lang = next;
  };

  const toggleLang = () => setLang(lang === 'en' ? 'bn' : 'en');

  const t = (key: TranslationKey): string => translations[lang][key] ?? translations.en[key] ?? key;

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider');
  return ctx;
}
