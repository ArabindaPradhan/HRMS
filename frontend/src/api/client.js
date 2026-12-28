import axios from 'axios';

const baseURL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({ baseURL, withCredentials: true });
let accessToken = '';

api.setAccessToken = (token) => { accessToken = token || ''; };

let refreshPromise = null;

api.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const original = err.config;
    if (
      err.response?.status === 401 &&
      !original?._retry &&
      !original?.url?.includes('/auth/login') &&
      !original?.url?.includes('/auth/refresh') &&
      !original?.url?.includes('/auth/exchange-handoff')
    ) {
      original._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = axios
            .post(`${baseURL}/auth/refresh`, { client_type: 'web' }, { withCredentials: true })
            .then((r) => {
              accessToken = r.data.accessToken;
              localStorage.setItem('hrms_user', JSON.stringify(r.data.user));
              return r.data.accessToken;
            })
            .finally(() => {
              refreshPromise = null;
            });
        }
        const newAccessToken = await refreshPromise;
        original.headers.Authorization = `Bearer ${newAccessToken}`;
        return api(original);
      } catch {
        accessToken = '';
        localStorage.removeItem('hrms_user');
      }
    }
    return Promise.reject(err);
  }
);

export default api;
