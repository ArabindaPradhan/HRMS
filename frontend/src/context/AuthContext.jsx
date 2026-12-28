import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);

// Deduplicate startup refresh across React StrictMode double-mounts
let startupRefreshPromise = null;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('hrms_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (window.location.pathname === '/sso') {
      setLoading(false);
      return;
    }
    if (!startupRefreshPromise) {
      startupRefreshPromise = api
        .post('/auth/refresh', { client_type: 'web' })
        .finally(() => {
          startupRefreshPromise = null;
        });
    }
    let cancelled = false;
    startupRefreshPromise
      .then((res) => {
        if (cancelled) return;
        api.setAccessToken(res.data.accessToken);
        setUser(res.data.user);
        localStorage.setItem('hrms_user', JSON.stringify(res.data.user));
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        localStorage.removeItem('hrms_user');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password, client_type: 'web' });
    api.setAccessToken(res.data.accessToken || res.data.token);
    localStorage.setItem('hrms_user', JSON.stringify(res.data.user));
    setUser(res.data.user);
    return res.data.user;
  };

  const completeSso = useCallback(async (code) => {
    const res = await api.post('/auth/exchange-handoff', { code });
    api.setAccessToken(res.data.accessToken || res.data.token);
    localStorage.setItem('hrms_user', JSON.stringify(res.data.user));
    setUser(res.data.user);
    return res.data.user;
  }, []);

  const logout = () => {
    api.post('/auth/logout').catch(() => {});
    api.setAccessToken('');
    localStorage.removeItem('hrms_user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, completeSso, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
