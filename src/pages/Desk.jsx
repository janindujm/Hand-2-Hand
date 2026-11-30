import { useState } from 'react';
import { Alert, Loader, PageHead } from '../components/ui.jsx';
import { CATALOGUE } from '../config.js';
import { useI18n } from '../lib/i18n.jsx';
import { addWalkIn, processCode, useApi } from '../lib/store.js';

function Queue({ title, items, onPick }) {
  const { t } = useI18n();
  return (
    <div className="card queue">
      <h3>
        {title} <span className="count">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="muted">{t('coord.queueEmpty')}</p>
      ) : (
        <ul>
          {items.map(({ code, itemId }) => (
            <li key={code}>
              <button type="button" className="code-chip" onClick={() => onPick(code)}>
                {code}
              </button>
              <span className="muted">{t(`item.${itemId}`)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Desk() {
  const { t, fmtDate } = useI18n();
  const q = useApi('/coord/overview', { poll: 15_000 });
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [walkItem, setWalkItem] = useState(CATALOGUE[0].id);
  const [walkCond, setWalkCond] = useState('good');

  const run = async (fn, okText) => {
    setBusy(true);
    try {
      const r = await fn();
      setMsg({ tone: 'success', text: okText(r) });
      return r;
    } catch (e) {
      setMsg({ tone: 'error', text: t(e.key || 'common.error') });
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const r = await run(
      () => processCode(code),
      (r) => t(r.key, { code: r.code }),
    );
    if (r) setCode('');
  };

  return (
    <>
      <PageHead title={t('coord.desk')} sub={t('coord.deskSub')} />

      <form className="card desk-form" onSubmit={submit}>
        <label className="field">
          <span>{t('coord.code')}</span>
          <div className="input-row">
            <input className="mono big-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="REQ-XXXX" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
            <button className="btn primary" disabled={!code.trim() || busy}>
              {t('coord.process')}
            </button>
          </div>
        </label>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      </form>

      <Loader q={q}>
        {(d) => (
          <>
            <div className="queue-grid">
              <Queue title={t('coord.queuePickup')} items={d.queues.pickup} onPick={setCode} />
              <Queue title={t('coord.queueDrop')} items={d.queues.drop} onPick={setCode} />
              <Queue title={t('coord.queueReturn')} items={d.queues.returns} onPick={setCode} />
            </div>

            <section className="section">
              <form
                className="card"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(
                    () => addWalkIn(walkItem, walkCond),
                    (r) => t('coord.walkinDone', { code: r.code }),
                  );
                }}
              >
                <h3>{t('coord.walkin')}</h3>
                <p className="muted">{t('coord.walkinSub')}</p>
                <div className="field-row">
                  <label className="field">
                    <span>{t('coord.colItem')}</span>
                    <select value={walkItem} onChange={(e) => setWalkItem(e.target.value)}>
                      {CATALOGUE.map((i) => (
                        <option key={i.id} value={i.id}>
                          {t(`item.${i.id}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>{t('help.condition')}</span>
                    <select value={walkCond} onChange={(e) => setWalkCond(e.target.value)}>
                      {['new', 'good', 'fair'].map((c) => (
                        <option key={c} value={c}>
                          {t(`cond.${c}`)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button className="btn" disabled={busy}>
                  {t('coord.walkinAdd')}
                </button>
              </form>
            </section>

            <section className="section">
              <h2 className="section-title">{t('coord.log')}</h2>
              {d.log.length === 0 ? (
                <p className="muted">{t('coord.logEmpty')}</p>
              ) : (
                <div className="table-wrap card">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>{t('coord.colTime')}</th>
                        <th>{t('coord.colCode')}</th>
                        <th>{t('coord.colAction')}</th>
                        <th>{t('coord.colItem')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.log.map((e, i) => (
                        <tr key={i}>
                          <td className="nowrap muted">{fmtDate(e.at)}</td>
                          <td className="mono nowrap">{e.code}</td>
                          <td>{t(`log.${e.action}`)}</td>
                          <td>{e.itemId ? t(`item.${e.itemId}`) : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </Loader>
    </>
  );
}
