import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '',
  timeout: 30000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const sessionErrors = ['AUTH_REQUIRED', 'INVALID_TOKEN', 'USER_NOT_FOUND'];
    if (error.response?.status === 401 && error.config?.headers?.Authorization && sessionErrors.includes(error.response.data?.error?.code)) {
      localStorage.removeItem('token');
      window.dispatchEvent(new CustomEvent('budgetbrain:unauthorized'));
    }
    return Promise.reject(error);
  },
);

export default api;
