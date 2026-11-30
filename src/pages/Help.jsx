import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, CategoryChips, CodeBox, ItemGrid, PageHead, useAction } from '../components/ui.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { createListing, useApi } from '../lib/store.js';
import { PickupCard } from './Home.jsx';

const CONDITIONS = ['new', 'good', 'fair'];

export default function Help() {
  const { t } = useI18n();
  const pub = useApi('/public');
  const inv = pub.data?.inventory ?? {};
  const [cat, setCat] = useState('all');
  const [item, setItem] = useState(null);
  const [condition, setCondition] = useState('good');
  const [anonymous, setAnonymous] = useState(true);
  const [alias, setAlias] = useState('');
  const [done, setDone] = useState(null);
  const action = useAction();

  const submit = async (e) => {
    e.preventDefault();
    const r = await action.run(() => createListing({ itemId: item.id, condition, anonymous, alias }));
    if (r) setDone(r);
  };

  if (done) {
    return (
      <div className="narrow">
        <div className="success-icon" aria-hidden>
          💚
        </div>
        <PageHead title={t('help.doneTitle')} />
        <CodeBox label={t('help.doneCode')} code={done.code} />
        {done.matched && <Alert tone="success">{t('help.matched')}</Alert>}
        <Alert>{t('help.doneSteps')}</Alert>
        <PickupCard />
        <div className="actions">
          <Link to="/activity" className="btn primary block">
            {t('nav.activity')}
          </Link>
        </div>
      </div>
    );
  }

  if (item) {
    const waiting = inv[item.id]?.waiting ?? 0;
    return (
      <form className="narrow" onSubmit={submit}>
        <button type="button" className="btn small ghost back" onClick={() => setItem(null)}>
          ← {t('common.back')}
        </button>
        <div className="selected-item">
          <span className="item-icon big" aria-hidden>
            {item.icon}
          </span>
          <div>
            <h1>{t(`item.${item.id}`)}</h1>
            {waiting > 0 && <span className="badge amber">{t('help.matched')}</span>}
          </div>
        </div>

        <fieldset className="field">
          <legend>{t('help.condition')}</legend>
          <div className="seg wide">
            {CONDITIONS.map((c) => (
              <button key={c} type="button" className={condition === c ? 'on' : ''} onClick={() => setCondition(c)} aria-pressed={condition === c}>
                {t(`cond.${c}`)}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="toggle">
          <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
          <span className="toggle-ui" aria-hidden />
          <span>
            <strong>{t('help.anon')}</strong>
            <small className="muted">{t('help.anonSub')}</small>
          </span>
        </label>

        {!anonymous && (
          <label className="field">
            <span>{t('help.alias')}</span>
            <input value={alias} maxLength={40} onChange={(e) => setAlias(e.target.value)} />
            <small className="muted">{t('help.aliasHint')}</small>
          </label>
        )}

        <Alert tone="error">{action.error && t(action.error)}</Alert>
        <button className="btn primary block" disabled={action.busy}>
          {action.busy ? t('common.loading') : t('help.submit')}
        </button>
      </form>
    );
  }

  return (
    <>
      <PageHead title={t('help.title')} sub={t('help.sub')} />
      <CategoryChips value={cat} onChange={setCat} />
      {(cat === 'all' || cat === 'digital') && (
        <Link to="/resources" className="card link-card digital">
          <span aria-hidden>📤</span> {t('help.shareNotes')} <span className="arrow">→</span>
        </Link>
      )}
      {cat !== 'digital' && (
        <ItemGrid
          cat={cat}
          onPick={(i) => {
            setItem(i);
            setCondition('good');
            action.setError(null);
          }}
          meta={(i) => {
            const n = inv[i.id]?.waiting ?? 0;
            return n ? (
              <span className="dot amber">
                {t('coord.colWaiting')}: {n}
              </span>
            ) : null;
          }}
        />
      )}
    </>
  );
}
