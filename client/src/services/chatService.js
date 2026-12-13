import api from './api';

export const chatService = {
  explainPurchase: (amount, revision) => api.post('/api/ai/explain-purchase', { amount, revision }).then(({ data }) => data),
  explainSafeToSpend: () => api.post('/api/ai/explain-safe-to-spend').then(({ data }) => data),
};
