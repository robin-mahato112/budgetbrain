import { ChartNoAxesCombined } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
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

  if (user) return <Navigate to="/onboarding" replace />;

  const submit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await register(form.name, form.email, form.password);
      navigate('/onboarding');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to create your account.');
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
          <div><p className="eyebrow">Create account</p><h2>Set up your workspace</h2><p>Use a password you do not reuse elsewhere.</p></div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <Input label="Full name" value={form.name} onChange={updateField('name')} required />
          <Input label="Email address" type="email" value={form.email} onChange={updateField('email')} required />
          <Input label="Password" type="password" minLength="8" maxLength="128" value={form.password} onChange={updateField('password')} required />
          <small>Use at least 8 characters, including a letter and a number. Demo and manual data only. Not financial advice.</small>
          <label className="checkbox-field">
            <input type="checkbox" checked={form.accepted} onChange={updateField('accepted')} required />
            <span>I agree to the <Link to="/terms">terms</Link> and acknowledge the <Link to="/privacy">privacy notice</Link>.</span>
          </label>
          <Button type="submit" disabled={loading || !form.accepted}>{loading ? 'Creating account...' : 'Create account'}</Button>
          <p className="auth-card__switch">Already registered? <Link to="/login">Sign in</Link></p>
        </form>
      </section>
    </main>
  );
}
