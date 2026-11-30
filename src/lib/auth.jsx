import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearSession, getSession, saveSession, setUnauthorizedHandler } from './store.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(getSession);

  /** Returns null on success, or a translation key describing the error. */
  const signIn = useCallback(async (email, coordinatorCode) => {
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email, coordinatorCode } });
      const s = { token: r.token, ...r.session };
      saveSession(s);
      setSession(s);
      return null;
    } catch (e) {
      return e.key || 'common.error';
    }
  }, []);

  const signOut = useCallback(() => {
    clearSession();
    setSession(null);
  }, []);

  // Expired or invalid token: back to the sign-in screen.
  useEffect(() => setUnauthorizedHandler(signOut), [signOut]);

  return <AuthContext.Provider value={{ session, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
