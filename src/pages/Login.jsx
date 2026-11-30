import { useEffect, useState } from 'react';
import { Logo } from '../components/Layout.jsx';
import { Alert, LangSwitch } from '../components/ui.jsx';
import { useAuth } from '../lib/auth.jsx';
import { useI18n } from '../lib/i18n.jsx';
import { api } from '../lib/store.js';

export default function Login() {
  const { t } = useI18n();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [isCoord, setIsCoord] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [suffixes, setSuffixes] = useState([]);

  useEffect(() => {
    api('/config')
      .then((c) => setSuffixes(c.suffixes || []))
      .catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const err = await signIn(email, isCoord ? code : undefined);
    setBusy(false);
    setError(err);
  };

  return (
    <div className="login">
      <div className="login-top">
        <LangSwitch />
      </div>
      <div className="login-hero">
        <Logo />
        <h1>Hand-2-Hand</h1>
        <p>{t('app.tagline')}</p>
      </div>

      <form className="card login-card" onSubmit={submit} noValidate>
        <h2>{t('login.title')}</h2>
        <label className="field">
          <span>{t('login.email')}</span>
          <input type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
          {suffixes.length > 0 && <small className="muted">{t('login.hint', { domains: suffixes.join(', ') })}</small>}
        </label>

        <label className="check">
          <input type="checkbox" checked={isCoord} onChange={(e) => setIsCoord(e.target.checked)} />
          <span>{t('login.coordinator')}</span>
        </label>

        {isCoord && (
          <label className="field">
            <span>{t('login.code')}</span>
            <input type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
        )}

        <Alert tone="error">{error && t(error)}</Alert>

        <button className="btn primary block" disabled={busy || !email}>
          {busy ? t('common.loading') : t('login.submit')}
        </button>

        <p className="fine">🔒 {t('login.privacy')}</p>
        <p className="fine muted">{t('login.proto')}</p>
      </form>
    </div>
  );
}
