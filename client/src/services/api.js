import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '',
  timeout: 30000,
});

// Bind requests to the session in effect when they were started. A delayed
// logout or response must never act on the next account signed into this tab.
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token && !config.publicRequest) config.headers.Authorization = `Bearer ${token}`;
  return config;
}, undefined, { synchronous: true });

const expiredCodes = new Set(['AUTH_REQUIRED', 'INVALID_TOKEN', 'USER_NOT_FOUND']);
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const token = localStorage.getItem('token');
    const sent = error.config?.headers?.Authorization;
    if (token && sent === `Bearer ${token}` && error.response?.status === 401 &&
        expiredCodes.has(error.response.data?.error?.code)) {
      localStorage.removeItem('token');
      window.dispatchEvent(new CustomEvent('budgetbrain:unauthorized'));
    }
    return Promise.reject(error);
  },
);

export default api;
