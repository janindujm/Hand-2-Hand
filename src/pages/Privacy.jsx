import { PageHead } from '../components/ui.jsx';
import { useI18n } from '../lib/i18n.jsx';

// The role-by-data visibility matrix. Keep in sync with the store's rules.
const COLS = ['c1', 'c2', 'c3', 'c4', 'c5'];
const MATRIX = {
  requester: ['yes', 'label', 'counts', 'no', 'send'],
  helper: ['yes', 'no', 'counts', 'no', 'read'],
  coordinator: ['codes', 'no', 'counts', 'yes', 'no'],
};
const TONE = { yes: 'ok', codes: 'ok', counts: 'ok', send: 'ok', read: 'ok', label: 'mid', no: 'no' };

export default function Privacy() {
  const { t } = useI18n();
  return (
    <>
      <PageHead title={t('priv.title')} sub={t('priv.sub')} />

      <div className="table-wrap card">
        <table className="matrix">
          <thead>
            <tr>
              <th scope="col">{t('priv.role')}</th>
              {COLS.map((c) => (
                <th key={c} scope="col">
                  {t(`priv.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.entries(MATRIX).map(([role, cells]) => (
              <tr key={role}>
                <th scope="row">{t(`role.${role}`)}</th>
                {cells.map((c, i) => (
                  <td key={i}>
                    <span className={`cell ${TONE[c]}`}>{t(`cell.${c}`)}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="section">
        <h2 className="section-title">{t('priv.rules')}</h2>
        <ul className="rules">
          {['r1', 'r2', 'r3', 'r4', 'r5'].map((r) => (
            <li key={r}>{t(`priv.${r}`)}</li>
          ))}
        </ul>
      </section>
    </>
  );
}
