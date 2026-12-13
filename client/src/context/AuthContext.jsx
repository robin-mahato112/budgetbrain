import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authService } from '../services/authService';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const pendingLogout = useRef(null);

  const endSession = useCallback(() => {
    generation.current++;
    localStorage.removeItem('token');
    setUser(null);
    setLoading(false);
  }, []);

  const logout = useCallback(() => {
    if (localStorage.getItem('token')) {
      // Local sign-out must also work offline. A successful API response
      // invalidates every other session for the account.
      pendingLogout.current = authService.logout().catch(() => {});
    }
    endSession();
    return pendingLogout.current;
  }, [endSession]);

  const refreshAccount = useCallback(async () => {
    const token = localStorage.getItem('token');
    const request = ++generation.current;
    if (!token) return endSession();
    try {
      const account = await authService.getProfile();
      if (request === generation.current && token === localStorage.getItem('token')) setUser(account);
    } catch {
      if (request === generation.current) setUser(null);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [endSession]);

  useEffect(() => {
    refreshAccount();
    const sync = ({ key }) => {
      if (key !== 'token' && key !== null) return;
      setUser(null);
      setLoading(true);
      refreshAccount();
    };
    window.addEventListener('storage', sync);
    window.addEventListener('budgetbrain:unauthorized', endSession);
    return () => {
      generation.current++;
      window.removeEventListener('storage', sync);
      window.removeEventListener('budgetbrain:unauthorized', endSession);
    };
  }, [endSession, refreshAccount]);

  const storeAccount = useCallback(({ token, ...account }) => {
    if (token) localStorage.setItem('token', token);
    setUser(account);
    setLoading(false);
    return account;
  }, []);

  const authenticate = useCallback(async (action, credentials) => {
    const request = ++generation.current;
    await pendingLogout.current;
    const account = await authService[action]({ ...credentials, email: credentials.email.trim().toLowerCase() });
    if (request !== generation.current) return;
    if (!account?.token) throw new Error('Authentication response did not include a token.');
    return storeAccount(account);
  }, [storeAccount]);

  const updateAccount = useCallback(async (payload) => {
    const request = generation.current;
    const account = await authService.updateProfile(payload);
    if (request === generation.current) storeAccount(account);
    return account;
  }, [storeAccount]);

  const savePreferences = useCallback(async (changes) => {
    const request = generation.current;
    const preferences = await authService.updatePreferences(changes);
    if (request === generation.current) setUser((account) => account && { ...account, preferences });
    return preferences;
  }, []);

  const value = useMemo(() => ({
    user, loading, endSession, logout, refreshAccount, updateAccount, savePreferences,
    login: (email, password) => authenticate('login', { email, password }),
    register: (name, email, password) => authenticate('register', { name: name.trim(), email, password }),
  }), [user, loading, authenticate, endSession, logout, refreshAccount, updateAccount, savePreferences]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
