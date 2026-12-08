import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { useAuth } from '../hooks/useAuth';
import Settings from '../pages/Settings';
import api from '../services/api';

vi.mock('../hooks/useFinance', () => ({ useFinance: () => ({}) }));
const owner = { _id: 'test-owner', name: 'Initial Name', email: 'initial@example.com', role: 'USER' };
const defaultAdapter = api.defaults.adapter;
let saved;
function CurrentAccount() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <p>Signed out</p>;
  return <><p data-testid="signed-in-account">{user.name} / {user.email}</p><Settings /></>;
}
const show = () => render(<MemoryRouter><AuthProvider><CurrentAccount /></AuthProvider></MemoryRouter>);
function denied(config, code, message) {
  throw Object.assign(new Error(message), { config, response: { status: 401, data: { message, error: { code } } } });
}

describe('account settings and authentication state', () => {
  beforeEach(() => {
    saved = { ...owner };
    localStorage.setItem('token', 'test-session');
    api.defaults.adapter = vi.fn(async config => {
      if (config.url !== '/api/auth/me') throw new Error('Unexpected request');
      if (config.method === 'patch') {
        const payload = JSON.parse(config.data);
        if (payload.email && payload.currentPassword !== 'demo-proof') {
          denied(config, 'CURRENT_PASSWORD_REQUIRED', 'Enter your current password.');
        }
        saved = { ...saved, name: payload.name.trim(), email: payload.email || saved.email };
      }
      return { config, status: 200, headers: {}, data: saved };
    });
  });
  afterEach(() => { api.defaults.adapter = defaultAdapter; localStorage.clear(); });
  it('keeps a failed sensitive change in the form and updates the active identity on successful retry', async () => {
    show();
    const field = await screen.findByLabelText('Name', { exact: true });
    fireEvent.change(field, { target: { value: '  Robin Example  ' } });
    fireEvent.change(screen.getByLabelText('Email', { exact: true }), { target: { value: 'NEW@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save account' }));
    expect(await screen.findByText('Enter your current password.')).toBeInTheDocument();
    expect(screen.getByTestId('signed-in-account')).toHaveTextContent('Initial Name / initial@example.com');
    expect(field).toHaveValue('  Robin Example  ');
    expect(localStorage.getItem('token')).toBe('test-session');
    const proof = screen.getByLabelText('Current password for sensitive changes');
    fireEvent.change(proof, { target: { value: 'demo-proof' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save account' }));
    expect(await screen.findByText('Account settings updated.')).toBeInTheDocument();
    expect(screen.getByTestId('signed-in-account')).toHaveTextContent('Robin Example / new@example.com');
    expect(screen.getByLabelText('Email', { exact: true })).toHaveValue('new@example.com');
    expect(proof).toHaveValue('');
  });
  it('still expires the session when the server rejects its access token', async () => {
    show();
    await screen.findByTestId('signed-in-account');
    api.defaults.adapter = config => denied(config, 'INVALID_TOKEN', 'Session expired');
    fireEvent.click(screen.getByRole('button', { name: 'Save account' }));
    await waitFor(() => expect(screen.getByText('Signed out')).toBeInTheDocument());
    expect(localStorage.getItem('token')).toBeNull();
  });
});
