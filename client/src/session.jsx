import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, hostTokenKey, token } from './api.js';
import { Status } from './ui.jsx';

const Session = createContext(null);
export const useSession = () => useContext(Session);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [sessionToken, setSessionToken] = useState(token);
  const [loading, setLoading] = useState(Boolean(sessionToken));
  const [message, setMessage] = useState('');

  const clearSession = useCallback((expected, message = '') => {
    if (token() !== expected) return;
    localStorage.removeItem(hostTokenKey);
    setSessionToken(null);
    setUser(null);
    setLoading(false);
    setMessage(message);
  }, []);

  const expireSession = useCallback(expected => {
    clearSession(expected, 'Your host session ended. Sign in again to return to your game.');
  }, [clearSession]);

  useEffect(() => {
    function syncSession(event) {
      if (event.storageArea !== localStorage || (event.key !== hostTokenKey && event.key !== null)) return;
      const current = token();
      if (current === sessionToken) return;
      setSessionToken(current);
      setUser(null);
      setLoading(Boolean(current));
      setMessage(current ? '' : 'You signed out in another tab. Sign in again to continue.');
    }
    window.addEventListener('storage', syncSession);
    return () => window.removeEventListener('storage', syncSession);
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) return;
    const controller = new AbortController();
    api('/auth/me', { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setUser(data); })
      .catch(error => {
        if (!controller.signal.aborted && error.code === 'UNAUTHORIZED') expireSession(sessionToken);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [sessionToken, expireSession]);

  function signIn(data) {
    localStorage.setItem(hostTokenKey, data.token);
    setSessionToken(data.token);
    setUser(data.user);
    setMessage('');
    setLoading(false);
  }

  async function signOut() {
    const current = token();
    try { await api('/auth/logout', { method: 'POST' }); }
    finally { clearSession(current); }
  }

  return <Session.Provider value={{ user, loading, message, sessionToken, expireSession, signIn, signOut }}>{children}</Session.Provider>;
}

export function Protected({ role = 'HOST', children }) {
  const { user, loading } = useSession();
  const { pathname, search } = useLocation();
  if (loading) return <Status message="Checking your session…" />;
  if (!user) return <Navigate to="/host/login" state={{ returnTo: pathname + search }} replace />;
  if (user.role !== role) return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/host/quizzes'} replace />;
  return children;
}
