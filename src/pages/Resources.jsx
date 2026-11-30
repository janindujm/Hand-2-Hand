import { useMemo, useState } from 'react';
import { Alert, Loader, PageHead, useAction } from '../components/ui.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { addResource, useApi } from '../lib/store.js';

const TYPES = ['notes', 'paper'];

function isHttpsUrl(s) {
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
}

function AddForm({ onDone }) {
  const { t } = useI18n();
  const [f, setF] = useState({ title: '', module: '', year: String(new Date().getFullYear()), type: 'notes', url: '' });
  const action = useAction();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (!f.title.trim() || !f.module.trim()) return action.setError('res.errRequired');
    if (!isHttpsUrl(f.url.trim())) return action.setError('res.errUrl');
    const ok = await action.run(() => addResource({ ...f, title: f.title.trim(), module: f.module.trim(), url: f.url.trim() }));
    if (ok) onDone();
  };

  return (
    <form className="card form-card" onSubmit={submit}>
      <h2>{t('res.add')}</h2>
      <label className="field">
        <span>{t('res.fTitle')}</span>
        <input value={f.title} onChange={set('title')} maxLength={120} />
      </label>
      <div className="field-row">
        <label className="field">
          <span>{t('res.fModule')}</span>
          <input value={f.module} onChange={set('module')} maxLength={20} placeholder="EE3201" />
        </label>
        <label className="field">
          <span>{t('res.fYear')}</span>
          <input value={f.year} onChange={set('year')} inputMode="numeric" maxLength={4} />
        </label>
      </div>
      <fieldset className="field">
        <legend>{t('res.fType')}</legend>
        <div className="seg wide">
          {TYPES.map((ty) => (
            <button key={ty} type="button" className={f.type === ty ? 'on' : ''} onClick={() => setF({ ...f, type: ty })}>
              {t(`res.type.${ty}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>{t('res.fUrl')}</span>
        <input type="url" inputMode="url" value={f.url} onChange={set('url')} placeholder="https://" />
      </label>
      <Alert tone="error">{action.error && t(action.error)}</Alert>
      <button className="btn primary block" disabled={action.busy}>
        {t('res.submit')}
      </button>
    </form>
  );
}

export default function Resources() {
  const { t } = useI18n();
  const q = useApi('/resources');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [adding, setAdding] = useState(false);
  const [thanks, setThanks] = useState(false);

  const all = q.data ?? [];
  const list = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return all.filter((r) => (type === 'all' || r.type === type) && (!needle || r.title.toLowerCase().includes(needle) || r.module.toLowerCase().includes(needle)));
  }, [all, search, type]);

  return (
    <>
      <PageHead title={t('res.title')} sub={t('res.sub')}>
        {!adding && (
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              setAdding(true);
              setThanks(false);
            }}
          >
            ＋ {t('res.add')}
          </button>
        )}
      </PageHead>

      {adding && (
        <AddForm
          onDone={() => {
            setAdding(false);
            setThanks(true);
          }}
        />
      )}
      {thanks && <Alert tone="success">{t('res.shared')}</Alert>}

      <div className="toolbar">
        <input className="search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('res.search')} aria-label={t('res.search')} />
        <div className="seg">
          {['all', ...TYPES].map((ty) => (
            <button key={ty} type="button" className={type === ty ? 'on' : ''} onClick={() => setType(ty)}>
              {ty === 'all' ? t('res.all') : t(`res.type.${ty}`)}
            </button>
          ))}
        </div>
      </div>

      <Loader q={q}>
        {() =>
          list.length ? (
            <div className="list">
              {list.map((r) => (
                <a key={r.id} className="card res-row" href={r.url} target="_blank" rel="noopener noreferrer nofollow">
                  <span className="item-icon sm" aria-hidden>
                    {r.type === 'paper' ? '📝' : '📘'}
                  </span>
                  <span className="res-main">
                    <strong>{r.title}</strong>
                    <span className="muted">
                      {r.module} · {r.year} · {t(`res.type.${r.type}`)}
                    </span>
                  </span>
                  <span className="arrow">↗</span>
                </a>
              ))}
            </div>
          ) : (
            <p className="muted empty">{all.length ? t('res.noMatch') : t('res.empty')}</p>
          )
        }
      </Loader>
    </>
  );
}
