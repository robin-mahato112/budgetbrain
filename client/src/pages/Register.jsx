import { ChartNoAxesCombined } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import { accountError } from '../services/authService';
import { useAuth } from '../hooks/useAuth';

export default function Register() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', accepted: false });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const updateField = (field) => (event) => {
    const { type, checked, value } = event.target;
    setForm((current) => ({ ...current, [field]: type === 'checkbox' ? checked : value }));
  };

  if (user) return <Navigate to="/" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await register(form.name, form.email, form.password);
      navigate('/');
    } catch (requestError) {
      setError(accountError(requestError, 'Unable to create your account.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel auth-panel--brand">
        <div className="auth-brand"><span><ChartNoAxesCombined size={23} /></span><strong>BudgetBrain</strong></div>
        <div><p className="eyebrow">Start with payday</p><h1>Build a clear guardrail before your next pay.</h1><p>Create a private workspace for safe-to-spend, protected essentials, money pressure, and calm next actions.</p></div>
      </section>
      <section className="auth-panel auth-panel--form">
        <form className="auth-card" onSubmit={submit}>
          <div><p className="eyebrow">Create account</p><h2>Set up your workspace</h2><p>Use 8 to 72 characters with a letter and a number.</p></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <Input label="Full name" minLength={2} maxLength={100} autoComplete="name" value={form.name} onChange={updateField('name')} required />
          <Input label="Email address" type="email" autoComplete="email" value={form.email} onChange={updateField('email')} required />
          <Input label="Password" type="password" minLength={8} maxLength={72} autoComplete="new-password" pattern="(?=.*[a-zA-Z])(?=.*[0-9]).+" title="Use at least 8 characters with a letter and number" value={form.password} onChange={updateField('password')} required />
          <label className="checkbox-field">
            <input type="checkbox" checked={form.accepted} onChange={updateField('accepted')} required />
            <span>I agree to the <Link to="/terms" target="_blank" rel="noopener noreferrer">terms</Link> and acknowledge the <Link to="/privacy" target="_blank" rel="noopener noreferrer">privacy notice</Link>.</span>
          </label>
          <Button type="submit" disabled={loading || !form.accepted}>{loading ? 'Creating account...' : 'Create account'}</Button>
          <p className="auth-card__switch">Already registered? <Link to="/login">Sign in</Link></p>
        </form>
      </section>
    </main>
  );
}
