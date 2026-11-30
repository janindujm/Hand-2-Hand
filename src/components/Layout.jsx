import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { LangSwitch } from './ui.jsx';

const STUDENT_LINKS = [
  ['/', 'nav.home', '🏠'],
  ['/need', 'nav.need', '🙋'],
  ['/help', 'nav.help', '🤝'],
  ['/activity', 'nav.activity', '🧾'],
  ['/resources', 'nav.resources', '📚'],
];
const COORD_LINKS = [
  ['/', 'nav.dashboard', '📊'],
  ['/desk', 'nav.desk', '📦'],
  ['/privacy', 'nav.privacy', '🔒'],
];

export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="14" fill="currentColor" />
      <path d="M14 36c6-1 10-6 18-6s12 5 18 6" fill="none" stroke="#fde68a" strokeWidth="5" strokeLinecap="round" />
      <circle cx="22" cy="24" r="5" fill="#fff" />
      <circle cx="42" cy="24" r="5" fill="#fff" />
      <path d="M20 46h24" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

export default function Layout({ children }) {
  const { t } = useI18n();
  const { session, signOut } = useAuth();
  const links = session.role === 'coordinator' ? COORD_LINKS : STUDENT_LINKS;

  const navItems = links.map(([to, key, icon]) => (
    <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `navlink ${isActive ? 'active' : ''}`}>
      <span className="navicon" aria-hidden>
        {icon}
      </span>
      <span className="navlabel">{t(key)}</span>
    </NavLink>
  ));

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          <Logo />
          <span>Hand-2-Hand</span>
        </Link>
        <nav className="topnav" aria-label="Main">
          {navItems}
        </nav>
        <div className="topbar-actions">
          <LangSwitch />
          <button type="button" className="btn small ghost" onClick={signOut}>
            {t('nav.signout')}
          </button>
        </div>
      </header>

      <main className="container">{children}</main>

      <footer className="footer muted">
        {t('common.signedIn', { domain: session.role === 'coordinator' ? `${t('role.coordinator')} · ${session.domain}` : session.domain })} ·{' '}
        <Link to="/privacy">{t('nav.privacy')}</Link> ·{' '}
        <button type="button" className="linkbtn" onClick={signOut}>
          {t('nav.signout')}
        </button>
      </footer>

      <nav className="bottomnav" aria-label="Main">
        {navItems}
      </nav>
    </div>
  );
}
