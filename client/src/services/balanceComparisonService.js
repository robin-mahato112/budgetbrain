import api from './api';

const base = '/api/demo-bank/reconciliation';
export const balanceComparisonService = {
  sources: () => api.get(base + '/sources').then(({ data }) => data),
  preview: source => api.post(base + '/preview', { source }).then(({ data }) => data),
  confirm: ({ source, revision }) => api.post(base + '/confirm', { source, revision, confirmed: true }).then(({ data }) => data),
};
