import api from './api';

export const budgetService = {
  savePlan: (data) => api.patch('/api/finance/plan', data).then((res) => res.data),
  setShiftCancelled: ({ id, date }, cancelled) =>
    api.patch('/api/finance/shifts/' + id + '/status', { expectedDate: date, cancelled }).then(({ data }) => data),
  saveItem: (kind, { id, ...payload }) => (id
    ? api.patch('/api/finance/' + kind + '/' + id, payload)
    : api.post('/api/finance/' + kind, payload)).then((res) => res.data),
  deleteItem: (kind, id) => api.delete('/api/finance/' + kind + '/' + id).then((res) => res.data),
  settle: (path, expectedDate) => api.post('/api/finance/' + path + '/settle', { expectedDate }).then((res) => res.data),
  getDocumentPreviews: () => api.get('/api/finance/documents').then((res) => res.data),
  updateTransaction: (id, data) => api.patch('/api/finance/transactions/' + id, data).then((res) => normalizeTransaction(res.data)),
  getSummary: () => api.get('/api/finance/summary').then(({ data }) => data),
  getTransactions: (limit = 50, search = '', offset = 0, signal) => api.get('/api/finance/transactions', { params: { limit, search, offset }, signal }).then(({ data }) => data.map(normalizeTransaction)),
  getInsights: (signal) => api.get('/api/finance/insights', { signal }).then(({ data }) => data),
  checkAffordability: (payload) => api.post('/api/finance/affordability', payload).then(({ data }) => data),
  getDemoScenarios: () => api.get('/api/demo-bank/scenarios').then(({ data }) => data),
  connectDemoBank: (scenario) => api.post('/api/demo-bank/connect', { scenario }).then(({ data }) => data),
  syncDemoBank: (scenario) => api.post('/api/demo-bank/sync', { scenario }).then(({ data }) => data),
  disconnectDemoBank: () => api.delete('/api/demo-bank/disconnect').then(({ data }) => data),
  uploadDocument: ({ file, kind }) => api.post('/api/finance/documents/upload', file, {
    params: { kind },
    headers: {
      'Content-Type': file.type,
      'X-File-Name': file.name.replace(/[^\x20-\x7E]/g, '_').slice(0, 160),
      'X-Document-Kind': kind,
    },
  }).then(({ data }) => data),
  quickAddPreview: (text) => api.post('/api/finance/documents/quick-add', { text }).then(({ data }) => data),
  confirmDocument: (id, editedData) => api.post(`/api/finance/documents/${id}/confirm`, { editedData }).then(({ data }) => data),
  deleteDocument: (id) => api.delete(`/api/finance/documents/${id}`),
  importTransactions: (csvText) => api.post('/api/finance/transactions/import', csvText, {
    headers: { 'Content-Type': 'text/csv' },
  }).then(({ data }) => data),
  createTransaction: (payload) => api.post('/api/finance/transactions', payload).then(({ data }) => normalizeTransaction(data)),
  deleteTransaction: (id) => api.delete(`/api/finance/transactions/${id}`),
};

function normalizeTransaction(transaction) {
  const occurredAt = new Date(transaction.day || transaction.occurredAt);
  return {
    ...transaction,
    date: Number.isNaN(occurredAt.getTime())
      ? 'Date unavailable'
      : occurredAt.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: transaction.day ? 'UTC' : undefined }),
  };
}
