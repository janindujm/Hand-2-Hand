import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from '../locales/en.js';
import si from '../locales/si.js';
import ta from '../locales/ta.js';

const DICTS = { en, si, ta };
const LOCALES = { en: 'en-GB', si: 'si-LK', ta: 'ta-LK' };
export const LANGS = [
  { id: 'en', label: 'English', short: 'EN' },
  { id: 'si', label: 'සිංහල', short: 'සිං' },
  { id: 'ta', label: 'தமிழ்', short: 'தமி' },
];

const I18nContext = createContext(null);

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(() => {
    const saved = localStorage.getItem('h2h.lang');
    if (saved && DICTS[saved]) return saved;
    const nav = (navigator.language || 'en').slice(0, 2);
    return DICTS[nav] ? nav : 'en';
  });

  useEffect(() => {
    localStorage.setItem('h2h.lang', lang);
    document.documentElement.lang = lang;
  }, [lang]);

  const t = useCallback(
    (key, vars) => {
      let s = DICTS[lang][key] ?? en[key] ?? key;
      if (vars) s = s.replace(/\{(\w+)\}/g, (_, v) => (vars[v] ?? '').toString());
      return s;
    },
    [lang],
  );

  const fmtDate = useCallback(
    (ts) => new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ts),
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t, fmtDate }), [lang, t, fmtDate]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
