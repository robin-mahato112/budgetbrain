import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import { useAuth } from '../hooks/useAuth';
import { accountError, authService } from '../services/authService';

const actions = {
  forgot: {
    heading: 'Forgot your password?',
    description: 'Enter the email you use to sign in. We’ll send a link if it matches an account.',
    button: 'Send reset link',
  },
  reset: {
    heading: 'Choose a new password',
    description: 'Use 8 to 72 characters with a letter and a number. Other devices will be signed out.',
    button: 'Reset password',
  },
  verify: {
    heading: 'Confirm your email',
    description: 'Verify the email address associated with your BudgetBrain account.',
    button: 'Verify email',
  },
};

export default function AccountAction({ action }) {
  const { hash } = useLocation();
  const { user, endSession, refreshAccount } = useAuth();
  const token = new URLSearchParams(hash.slice(1)).get('token');
  const missingLink = action !== 'forgot' && !/^[a-f0-9]{64}$/.test(token || '');
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const { heading, description, button } = actions[action];
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      let response;
      if (action === 'forgot') {
        response = await authService.forgotPassword(fields.get('email').trim());
      } else if (action === 'reset') {
        response = await authService.resetPassword(token, fields.get('password'));
        endSession();
      } else {
        response = await authService.verifyEmail(token);
        if (user) await refreshAccount();
      }
      setResult(response.message);
    } catch (requestError) {
      setError(accountError(requestError, 'Could not complete the request. Please try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="account-action">
      <section className="auth-card card">
        <p className="eyebrow">BudgetBrain</p>
        <h1>{heading}</h1>
        {result ? <p role="status">{result}</p> : missingLink ? (
          <p role="alert">The link is incomplete. Open the full link from the email or request a new one.</p>
        ) : (
          <form className="stack-form" onSubmit={submit}>
            <p>{description}</p>
            {action === 'forgot' && <Input label="Email address" name="email" type="email" autoComplete="email" required />}
            {action === 'reset' && <Input label="New password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />}
            {error && <p className="form-error" role="alert">{error}</p>}
            <Button type="submit" disabled={busy}>{busy ? 'Please wait…' : button}</Button>
          </form>
        )}
        {action === 'reset' && !result && <Link className="text-link" to="/forgot-password">Request a new link</Link>}
        <Link className="text-link" to={user ? '/settings#account' : '/login'}>{user ? 'Back to settings' : 'Back to sign in'}</Link>
      </section>
    </main>
  );
}
