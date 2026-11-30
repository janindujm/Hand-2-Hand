import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, CodeBox, Loader, PageHead, useAction } from '../components/ui.jsx';
import { itemById } from '../config.js';
import { useI18n } from '../lib/i18n.jsx';
import { cancelRequest, sendThanks, startReturn, useApi } from '../lib/store.js';

const ACTIVE = ['open', 'matched', 'ready'];

function ItemTitle({ itemId }) {
  const { t } = useI18n();
  return (
    <div className="row-title">
      <span className="item-icon sm" aria-hidden>
        {itemById(itemId)?.icon}
      </span>
      <strong>{t(`item.${itemId}`)}</strong>
    </div>
  );
}

function ThanksForm({ code }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const action = useAction();
  if (!open)
    return (
      <button type="button" className="btn small" onClick={() => setOpen(true)}>
        💌 {t('act.thanks')}
      </button>
    );
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) action.run(() => sendThanks(code, text.trim()));
      }}
    >
      <textarea rows={2} maxLength={280} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('act.thanksPh')} autoFocus />
      <Alert tone="error">{action.error && t(action.error)}</Alert>
      <div className="btn-row">
        <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
        <button className="btn small primary" disabled={!text.trim() || action.busy}>
          {t('act.send')}
        </button>
      </div>
    </form>
  );
}

function RequestCard({ r }) {
  const { t, fmtDate } = useI18n();
  const action = useAction();
  return (
    <article className="card item-row">
      <div className="row-head">
        <ItemTitle itemId={r.itemId} />
        <Badge status={r.status} />
      </div>
      <div className="row-meta muted">
        <span className="mono">{r.code}</span> · {t('act.created', { date: fmtDate(r.createdAt) })}
      </div>
      {r.helperLabel && <div className="row-meta">{t('act.from', { label: r.helperLabel })}</div>}

      {r.status === 'ready' && (
        <>
          <CodeBox code={r.code} />
          <p className="muted small-text">{t('act.showCode')}</p>
        </>
      )}
      {r.status === 'returning' && r.returnCode && (
        <>
          <CodeBox code={r.returnCode} />
          <p className="muted small-text">{t('act.returnCode')}</p>
        </>
      )}

      <Alert tone="error">{action.error && t(action.error)}</Alert>
      <div className="btn-row">
        {ACTIVE.includes(r.status) && (
          <button type="button" className="btn small ghost danger" disabled={action.busy} onClick={() => action.run(() => cancelRequest(r.code))}>
            {t('act.cancel')}
          </button>
        )}
        {r.thanked && <span className="badge green">✓ {t('act.thanksSent')}</span>}
        {r.canThank && <ThanksForm code={r.code} />}
        {r.status === 'collected' && (
          <button type="button" className="btn small" disabled={action.busy} onClick={() => action.run(() => startReturn(r.code))} title={t('act.returnHint')}>
            ♻️ {t('act.return')}
          </button>
        )}
      </div>
    </article>
  );
}

function OfferCard({ l }) {
  const { t, fmtDate } = useI18n();
  return (
    <article className="card item-row">
      <div className="row-head">
        <ItemTitle itemId={l.itemId} />
        <Badge status={l.status} prefix="lstatus" />
      </div>
      <div className="row-meta muted">
        <span className="mono">{l.code}</span> · {t(`cond.${l.condition}`)} · {t('act.created', { date: fmtDate(l.createdAt) })}
      </div>
      {(l.status === 'listed' || (l.status === 'reserved' && !l.received)) && <CodeBox code={l.code} />}
    </article>
  );
}

function Empty({ to, label }) {
  const { t } = useI18n();
  return (
    <div className="empty">
      <p className="muted">{t('act.empty')}</p>
      <Link to={to} className="btn primary">
        {label}
      </Link>
    </div>
  );
}

export default function Activity() {
  const { t, fmtDate } = useI18n();
  const q = useApi('/me', { poll: 30_000 });
  const [tab, setTab] = useState('requests');

  return (
    <>
      <PageHead title={t('act.title')} />
      <Loader q={q}>
        {({ requests, listings, notes }) => (
          <>
            <div className="tabs" role="tablist">
              {[
                ['requests', t('act.requests'), requests.length],
                ['offers', t('act.offers'), listings.length],
                ['notes', t('act.notes'), notes.length],
              ].map(([id, label, n]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={`tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>
                  {label} {n > 0 && <span className="count">{n}</span>}
                </button>
              ))}
            </div>

            {tab === 'requests' &&
              (requests.length ? (
                <div className="list">
                  {requests.map((r) => (
                    <RequestCard key={r.code} r={r} />
                  ))}
                </div>
              ) : (
                <Empty to="/need" label={t('home.need')} />
              ))}

            {tab === 'offers' &&
              (listings.length ? (
                <div className="list">
                  {listings.map((l) => (
                    <OfferCard key={l.code} l={l} />
                  ))}
                </div>
              ) : (
                <Empty to="/help" label={t('home.help')} />
              ))}

            {tab === 'notes' &&
              (notes.length ? (
                <div className="list">
                  {notes.map((n) => (
                    <blockquote key={n.id} className="card note">
                      <p>“{n.text}”</p>
                      <footer className="muted">
                        {t('act.noteFrom', { item: t(`item.${n.itemId}`) })} · {fmtDate(n.at)}
                      </footer>
                    </blockquote>
                  ))}
                </div>
              ) : (
                <Alert>{t('act.noNotes')}</Alert>
              ))}
          </>
        )}
      </Loader>
    </>
  );
}
