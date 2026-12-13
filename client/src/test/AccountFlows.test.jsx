import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, AuthProvider } from '../context/AuthContext';
import { FinanceContext } from '../context/FinanceContext';
import { useAuth } from '../hooks/useAuth';
import ForgotPassword from '../pages/ForgotPassword';
import Legal from '../pages/Legal';
import ResetPassword from '../pages/ResetPassword';
import Settings from '../pages/Settings';
import VerifyEmail from '../pages/VerifyEmail';
import api from '../services/api';
import { authService } from '../services/authService';

const route = (path, page, account = {}) => render(
  <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <AuthContext.Provider value={account}>
      <FinanceContext.Provider value={{ refreshTransactions: vi.fn().mockResolvedValue([]) }}>{page}</FinanceContext.Provider>
    </AuthContext.Provider>
  </MemoryRouter>,
);
const token = 'a'.repeat(64);
const prefs = {
  paydayCadence: 'weekly', defaultPayday: 'Friday', timezone: 'Australia/Sydney', weekStart: 'Monday',
  currency: 'AUD', paydayReminder: true, lowSafeAlert: true, recoveryAlert: true, billDueReminder: true,
  dataOutdatedReminder: true, allowAiFinancialSummary: false,
};
const user = { _id: 'sample', name: 'A user', email: 'test@example.com', preferences: prefs };
const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('account pages', () => {
  it.each([['/privacy', 'Privacy notice'], ['/terms', 'Terms of use']])('opens %s without sign-in', (path, title) => {
    route(path, <Legal />);
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });

  it('requests a reset without credentials', async () => {
    const forgot = vi.spyOn(authService, 'forgotPassword').mockResolvedValue({ message: 'Check your inbox.' });
    route('/forgot-password', <ForgotPassword />);
    change('Email address', user.email);
    click('Send reset link');
    expect(await screen.findByRole('status')).toHaveTextContent('Check your inbox.');
    expect(forgot).toHaveBeenCalledWith(user.email);
  });

  it('uses the reset fragment and ends the old session', async () => {
    const reset = vi.spyOn(authService, 'resetPassword').mockResolvedValue({ message: 'Password changed.' });
    const endSession = vi.fn();
    route('/reset-password#token=' + token, <ResetPassword />, { endSession });
    change('New password', 'Sample123');
    click('Reset password');
    await screen.findByRole('status');
    expect(reset).toHaveBeenCalledWith(token, 'Sample123');
    expect(endSession).toHaveBeenCalledOnce();
  });

  it('requires an explicit verification action before consuming the token', async () => {
    const verify = vi.spyOn(authService, 'verifyEmail').mockResolvedValue({ message: 'Email verified.' });
    route('/verify-email#token=' + token, <VerifyEmail />);
    expect(verify).not.toHaveBeenCalled();
    click('Verify email');
    await screen.findByRole('status');
    expect(verify).toHaveBeenCalledWith(token);
  });

  it('handles broken links without submitting a token', () => {
    route('/verify-email', <VerifyEmail />);
    expect(screen.getByRole('alert')).toHaveTextContent('incomplete');
    expect(screen.queryByRole('button', { name: 'Verify email' })).not.toBeInTheDocument();
  });

  it('saves ordinary preferences without sending credentials or an AI choice', async () => {
    const savePreferences = vi.fn().mockResolvedValue(prefs);
    route('/settings#payday', <Settings />, { user, savePreferences });
    change('Timezone', 'Australia/Perth');
    click('Save payday preferences');
    await screen.findByRole('status');
    expect(savePreferences).toHaveBeenCalledWith({
      defaultPayday: 'Friday', timezone: 'Australia/Perth', weekStart: 'Monday', currency: 'AUD', paydayCadence: 'weekly',
    });
    fireEvent.click(screen.getByRole('tab', { name: 'Notifications' }));
    fireEvent.click(await screen.findByLabelText('Payday reminder'));
    click('Save notifications');
    await screen.findByRole('status');
    expect(savePreferences).toHaveBeenLastCalledWith({
      lowSafeAlert: true, recoveryAlert: true, paydayReminder: false, billDueReminder: true, dataOutdatedReminder: true,
    });
  });

  it('does not send AI changes without the password and keeps the session on a password error', async () => {
    const savePreferences = vi.fn().mockRejectedValue({ response: { data: { message: 'Re-enter your password.' } } });
    route('/settings#ai', <Settings />, { user, savePreferences });
    fireEvent.click(screen.getByLabelText('Enable AI explanations'));
    click('Save AI settings');
    expect(savePreferences).not.toHaveBeenCalled();
    change('Current password for AI privacy changes', 'wrong');
    click('Save AI settings');
    expect(await screen.findByRole('status')).toHaveTextContent('Re-enter your password.');
    expect(savePreferences).toHaveBeenCalledWith({ allowAiFinancialSummary: true, currentPassword: 'wrong' });
  });
});

describe('session isolation', () => {
  it('ignores a delayed 401 for a different account and ends only the current expired session', async () => {
    localStorage.setItem('token', 'old-token');
    const rejectRequest = (code, nextToken) => api.get('/local', {
      adapter: (config) => {
        if (nextToken) localStorage.setItem('token', nextToken);
        return Promise.reject({ config, response: { status: 401, data: { error: { code } } } });
      },
    }).catch(() => {});
    await rejectRequest('INVALID_TOKEN', 'fresh-token');
    expect(localStorage.getItem('token')).toBe('fresh-token');
    await rejectRequest('INVALID_PASSWORD');
    expect(localStorage.getItem('token')).toBe('fresh-token');
    await rejectRequest('INVALID_TOKEN');
    expect(localStorage.getItem('token')).toBe(null);
  });

  it('discards profile requests that resolve after logout', async () => {
    localStorage.setItem('token', 'old-token');
    let resolve;
    const pending = new Promise((finish) => { resolve = finish; });
    vi.spyOn(authService, 'getProfile').mockReturnValue(pending);
    vi.spyOn(authService, 'logout').mockResolvedValue();
    function Session() {
      const auth = useAuth();
      return <><p>{auth.user?.name || 'Signed out'}</p><button onClick={auth.logout}>Leave</button></>;
    }
    render(<AuthProvider><Session /></AuthProvider>);
    click('Leave');
    await act(async () => resolve(user));
    await waitFor(() => expect(screen.getByText('Signed out')).toBeVisible());
    expect(localStorage.getItem('token')).toBeNull();
  });
});
