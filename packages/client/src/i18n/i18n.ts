import enDict from '../locales/en.json';
import faDict from '../locales/fa.json';

export type AppLocale = 'en' | 'fa';
type LocaleDict = Record<string, string>;

const STORAGE_LANG_KEY = 'minirun_lang';

const DICTS: Record<AppLocale, LocaleDict> = {
  en: enDict,
  fa: faDict,
};

let currentLocale: AppLocale = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_LANG_KEY);
    return saved === 'fa' ? 'fa' : 'en';
  } catch {
    return 'en';
  }
})();

const listeners = new Set<(lang: AppLocale) => void>();

export function applyDocumentLocale(lang: AppLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  document.body?.classList.toggle('rtl-mode', lang === 'fa');
}

applyDocumentLocale(currentLocale);

export function getLocale(): AppLocale {
  return currentLocale;
}

export function setLocale(lang: AppLocale): void {
  currentLocale = lang === 'fa' ? 'fa' : 'en';
  try {
    localStorage.setItem(STORAGE_LANG_KEY, currentLocale);
  } catch {
    // ignore storage errors
  }
  applyDocumentLocale(currentLocale);
  for (const fn of listeners) fn(currentLocale);
}

export function onLocaleChange(fn: (lang: AppLocale) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function t(key: string, vars?: Record<string, string | number>): string {
  const dict = DICTS[currentLocale] ?? DICTS.en;
  let template = dict[key] ?? DICTS.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return template;
}

export function injectIranSansFont(fontUrl: string | undefined): void {
  if (!fontUrl || typeof document === 'undefined') return;
  const existing = document.getElementById('minirun-iransans-font');
  if (existing) return;
  const style = document.createElement('style');
  style.id = 'minirun-iransans-font';
  style.textContent = `
    @font-face {
      font-family: 'IRANSans';
      src: url('${fontUrl.replace(/'/g, "\\'")}') format('woff2');
      font-weight: 400 800;
      font-style: normal;
      font-display: swap;
    }
  `;
  document.head.appendChild(style);
}

export { DICTS as LOCALE_DICTIONARIES };
