import { Alert, Loader, PageHead, useAction } from '../components/ui.jsx';
import { CATALOGUE } from '../config.js';
import { useI18n } from '../lib/i18n.jsx';
import { endSemester, useApi } from '../lib/store.js';
import { StatGrid } from './Home.jsx';
import { SURVEY_QUESTIONS } from './Survey.jsx';

function SurveyResults({ survey }) {
  const { t } = useI18n();
  return (
    <section className="section">
      <h2 className="section-title">
        {t('coord.survey', { year: survey.year })} <span className="muted">· {t('coord.responses', { n: survey.n })}</span>
      </h2>
      {survey.n === 0 ? (
        <p className="muted">{t('coord.noResponses')}</p>
      ) : (
        <div className="card bars">
          {SURVEY_QUESTIONS.map((q, i) => {
            const avg = survey.avg[i];
            return (
              <div key={q} className="bar-row">
                <div className="bar-label">{t(`survey.${q}`)}</div>
                <div className="bar-track" role="img" aria-label={`${avg.toFixed(1)} / 5`}>
                  <div className="bar-fill" style={{ width: `${(avg / 5) * 100}%` }} />
                </div>
                <div className="bar-val">{avg.toFixed(1)}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function Coordinator() {
  const { t, fmtDate } = useI18n();
  const q = useApi('/coord/overview', { poll: 30_000 });
  const action = useAction();

  const onEnd = () => {
    if (window.confirm(t('coord.confirmEnd'))) action.run(endSemester);
  };

  return (
    <>
      <PageHead title={t('coord.title')} />
      <Alert>🔒 {t('coord.noIdentity')}</Alert>
      <Loader q={q}>
        {(d) => {
          const rows = CATALOGUE.filter((i) => d.inventory[i.id]);
          return (
            <>
              <section className="section">
                <StatGrid s={d.stats} />
                <p className="muted small-text">{t('coord.lifetime', d.lifetime)}</p>
              </section>

              <section className="section">
                <h2 className="section-title">{t('coord.inventory')}</h2>
                {rows.length === 0 ? (
                  <p className="muted">{t('coord.noInventory')}</p>
                ) : (
                  <div className="table-wrap card">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>{t('coord.colItem')}</th>
                          <th className="num">{t('coord.colAtPoint')}</th>
                          <th className="num">{t('coord.colIncoming')}</th>
                          <th className="num">{t('coord.colReserved')}</th>
                          <th className="num">{t('coord.colWaiting')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((i) => {
                          const x = d.inventory[i.id];
                          return (
                            <tr key={i.id}>
                              <td>
                                <span aria-hidden>{i.icon}</span> {t(`item.${i.id}`)}
                              </td>
                              <td className="num">{x.atPoint}</td>
                              <td className="num">{x.incoming}</td>
                              <td className="num">{x.reserved}</td>
                              <td className={`num ${x.waiting && !x.available ? 'warn' : ''}`}>{x.waiting}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <SurveyResults survey={d.survey} />

              <section className="section">
                <h2 className="section-title">{t('coord.semester')}</h2>
                <div className="card">
                  <p className="muted">{t('coord.semesterSub')}</p>
                  <Alert tone="error">{action.error && t(action.error)}</Alert>
                  <button type="button" className="btn danger" onClick={onEnd} disabled={action.busy}>
                    {action.busy ? t('common.loading') : t('coord.endSemester')}
                  </button>
                </div>
                {d.archive.length > 0 && (
                  <>
                    <h3 className="subhead">{t('coord.archive')}</h3>
                    <ul className="archive">
                      {d.archive.map((a) => (
                        <li key={a.endedAt} className="card">
                          <strong>{a.semester}</strong> <span className="muted">· {fmtDate(a.endedAt)}</span>
                          <div>{t('coord.archiveRow', a)}</div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </>
          );
        }}
      </Loader>
    </>
  );
}
