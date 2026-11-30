import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, CategoryChips, CodeBox, ItemGrid, PageHead, useAction } from '../components/ui.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { createRequest, useApi } from '../lib/store.js';
import { PickupCard } from './Home.jsx';

export default function Need() {
  const { t } = useI18n();
  const pub = useApi('/public');
  const inv = pub.data?.inventory ?? {};
  const [cat, setCat] = useState('all');
  const [item, setItem] = useState(null);
  const [note, setNote] = useState('');
  const [done, setDone] = useState(null);
  const action = useAction();

  const submit = async (e) => {
    e.preventDefault();
    const r = await action.run(() => createRequest(item.id, note));
    if (r) setDone(r);
  };

  if (done) {
    return (
      <div className="narrow">
        <div className="success-icon" aria-hidden>
          ✅
        </div>
        <PageHead title={t('need.doneTitle')} />
        <CodeBox label={t('need.doneCode')} code={done.code} />
        <Alert tone={done.status === 'ready' ? 'success' : 'info'}>{done.status === 'ready' ? t('need.doneReady') : t('need.doneWait')}</Alert>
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
    const avail = inv[item.id]?.available ?? 0;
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
            <span className={`badge ${avail ? 'green' : 'amber'}`}>{avail ? t('need.available', { n: avail }) : t('need.queue')}</span>
          </div>
        </div>
        <label className="field">
          <span>{t('need.note')}</span>
          <textarea rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('need.notePh')} />
        </label>
        <Alert tone="error">{action.error && t(action.error)}</Alert>
        <button className="btn primary block" disabled={action.busy}>
          {action.busy ? t('common.loading') : t('need.submit')}
        </button>
      </form>
    );
  }

  return (
    <>
      <PageHead title={t('need.title')} sub={t('need.sub')} />
      <CategoryChips value={cat} onChange={setCat} />
      {(cat === 'all' || cat === 'digital') && (
        <Link to="/resources" className="card link-card digital">
          <span aria-hidden>📚</span> {t('need.digital')} <span className="arrow">→</span>
        </Link>
      )}
      {cat !== 'digital' && (
        <ItemGrid
          cat={cat}
          onPick={(i) => {
            setItem(i);
            setNote('');
            action.setError(null);
          }}
          meta={(i) => {
            if (!pub.data) return null;
            const n = inv[i.id]?.available ?? 0;
            return n ? <span className="dot green">{t('need.available', { n })}</span> : <span className="dot amber">{t('need.queue')}</span>;
          }}
        />
      )}
    </>
  );
}
