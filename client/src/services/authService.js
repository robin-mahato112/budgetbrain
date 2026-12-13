import api from './api';

const dataOnly = ({ data }) => data;
const postPublic = (action, payload) => api.post(`/api/auth/${action}`, payload, { publicRequest: true }).then(dataOnly);

export const authService = {
  login: (credentials) => postPublic('login', credentials),
  register: (payload) => postPublic('register', payload),
  logout: () => api.post('/api/auth/logout', {}, { timeout: 5000 }),
  forgotPassword: (email) => postPublic('forgot-password', { email }),
  resetPassword: (token, password) => postPublic('reset-password', { token, password }),
  verifyEmail: (token) => postPublic('verify-email', { token }),
  resendVerification: () => api.post('/api/auth/resend-verification').then(dataOnly),
  getProfile: () => api.get('/api/auth/me').then(dataOnly),
  updateProfile: (payload) => api.patch('/api/auth/me', payload).then(dataOnly),
  getPreferences: () => api.get('/api/auth/preferences').then(dataOnly),
  updatePreferences: (payload) => api.patch('/api/auth/preferences', payload).then(dataOnly),
  exportData: () => api.get('/api/auth/export').then(dataOnly),
  clearData: (kind, password) => api.delete(`/api/auth/data/${kind}`, { data: { password } }),
  deleteAccount: (password) => api.delete('/api/auth/account', { data: { password } }).then(dataOnly),
};

export function accountError(error, fallback) {
  const data = error.response?.data;
  const errors = data?.error?.details?.fieldErrors;
  if (errors?.password || errors?.newPassword) return 'Use 8 to 72 characters, including a letter and a number. The password must fit within 72 bytes.';
  return (errors && Object.values(errors).flat()[0]) || data?.message || fallback;
}
