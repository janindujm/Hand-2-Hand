import { Link } from 'react-router-dom';
import { Loader } from '../components/ui.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { useApi } from '../lib/store.js';

export function StatGrid({ s, keys = ['fulfilled', 'helpers', 'atPoint', 'returned'] }) {
  const { t } = useI18n();
  return (
    <div className="stat-grid">
      {keys.map((k) => (
        <div key={k} className="stat">
          <div className="stat-num">{s[k]}</div>
          <div className="stat-label">{t(`stat.${k}`)}</div>
        </div>
      ))}
    </div>
  );
}

export function PickupCard() {
  const { t } = useI18n();
  return (
    <div className="card pickup">
      <div className="pickup-icon" aria-hidden>
        📍
      </div>
      <div>
        <div className="eyebrow">{t('pickup.title')}</div>
        <strong>{t('pickup.place')}</strong>
        <div className="muted">{t('pickup.hours')}</div>
      </div>
    </div>
  );
}

export default function Home() {
  const { t } = useI18n();
  const pub = useApi('/public');
  const mine = useApi('/me');

  return (
    <>
      <section className="hero">
        <p className="hero-hello">{t('home.hello')}</p>
        <div className="entry-grid">
          <Link to="/need" className="entry need">
            <span className="entry-icon" aria-hidden>
              🙋
            </span>
            <span className="entry-title">{t('home.need')}</span>
            <span className="entry-sub">{t('home.needSub')}</span>
          </Link>
          <Link to="/help" className="entry help">
            <span className="entry-icon" aria-hidden>
              🤝
            </span>
            <span className="entry-title">{t('home.help')}</span>
            <span className="entry-sub">{t('home.helpSub')}</span>
          </Link>
        </div>
      </section>

      <section className="section">
        <Loader q={pub}>
          {(d) => <StatGrid s={d.stats} />}
        </Loader>
      </section>

      <section className="section">
        <PickupCard />
      </section>

      {mine.data && (
        <section className="section">
          {mine.data.surveyDone ? (
            <div className="card soft">✅ {t('home.surveyDone')}</div>
          ) : (
            <Link to="/survey" className="card link-card">
              <span aria-hidden>💬</span> {t('home.survey')} <span className="arrow">→</span>
            </Link>
          )}
        </section>
      )}

      <section className="section">
        <h2 className="section-title">{t('home.how')}</h2>
        <ol className="steps">
          <li>{t('home.how1')}</li>
          <li>{t('home.how2')}</li>
          <li>{t('home.how3')}</li>
        </ol>
        <Link to="/privacy" className="textlink">
          🔒 {t('home.privacyLink')}
        </Link>
      </section>
    </>
  );
}
