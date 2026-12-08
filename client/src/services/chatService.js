import api from './api';

export const chatService = {
  explainSafeToSpend: summary => api.post('/api/ai/explain-safe-to-spend', { shareWithGroq: true, summary }).then(({ data }) => data),
};
