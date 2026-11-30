import { useState } from 'react';
import { CATALOGUE, CATEGORIES } from '../config.js';
import { LANGS, useI18n } from '../lib/i18n.jsx';

export function LangSwitch() {
  const { lang, setLang, t } = useI18n();
  return (
    <div className="seg" role="group" aria-label={t('lang.label')}>
      {LANGS.map((l) => (
        <button key={l.id} type="button" className={lang === l.id ? 'on' : ''} onClick={() => setLang(l.id)} aria-pressed={lang === l.id} title={l.label} lang={l.id}>
          {l.short}
        </button>
      ))}
    </div>
  );
}

export function PageHead({ title, sub, children }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      {sub && <p className="muted">{sub}</p>}
      {children}
    </div>
  );
}

/** Big, copyable code display — the only "identity" anyone ever sees. */
export function CodeBox({ label, code }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable; code is still visible */
    }
  };
  return (
    <div className="codebox">
      {label && <div className="codebox-label">{label}</div>}
      <div className="codebox-row">
        <span className="code">{code}</span>
        <button type="button" className="btn small ghost" onClick={copy}>
          {copied ? t('common.copied') : t('common.copy')}
        </button>
      </div>
    </div>
  );
}

export function CategoryChips({ value, onChange, includeDigital = true }) {
  const { t } = useI18n();
  const cats = [{ id: 'all', icon: '✨' }, ...CATEGORIES.filter((c) => includeDigital || c.id !== 'digital')];
  return (
    <div className="chips" role="tablist">
      {cats.map((c) => (
        <button key={c.id} type="button" role="tab" aria-selected={value === c.id} className={`chip ${value === c.id ? 'on' : ''}`} onClick={() => onChange(c.id)}>
          <span aria-hidden>{c.icon}</span> {t(`cat.${c.id}`)}
        </button>
      ))}
    </div>
  );
}

export function ItemGrid({ cat, onPick, meta }) {
  const { t } = useI18n();
  const items = CATALOGUE.filter((i) => cat === 'all' || i.cat === cat);
  return (
    <div className="item-grid">
      {items.map((i) => (
        <button key={i.id} type="button" className="item-card" onClick={() => onPick(i)}>
          <span className="item-icon" aria-hidden>
            {i.icon}
          </span>
          <span className="item-name">{t(`item.${i.id}`)}</span>
          {meta && <span className="item-meta">{meta(i)}</span>}
        </button>
      ))}
    </div>
  );
}

const TONE = {
  open: 'amber',
  matched: 'blue',
  ready: 'green',
  collected: 'grey',
  returning: 'blue',
  returned: 'grey',
  cancelled: 'grey',
  listed: 'amber',
  atPoint: 'blue',
  reserved: 'blue',
  handedOver: 'green',
};

export function Badge({ status, prefix = 'status' }) {
  const { t } = useI18n();
  return <span className={`badge ${TONE[status] || 'grey'}`}>{t(`${prefix}.${status}`)}</span>;
}

/** Loading / error wrapper for useApi() results. */
export function Loader({ q, children }) {
  const { t } = useI18n();
  if (q.data) return children(q.data);
  if (q.error)
    return (
      <div className="empty">
        <Alert tone="error">{t(q.error)}</Alert>
        <button type="button" className="btn" onClick={q.reload}>
          {t('common.retry')}
        </button>
      </div>
    );
  return (
    <div className="loading" role="status" aria-label={t('common.loading')}>
      <span className="spinner" />
    </div>
  );
}

/** Run an async action with a busy flag and an error key. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e.key || 'common.error');
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export function Alert({ tone = 'info', children }) {
  if (!children) return null;
  return (
    <div className={`alert ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
