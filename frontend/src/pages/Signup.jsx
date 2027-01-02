import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { API, showToast } from '../lib/api.js';
import ProgressButton from '../components/ProgressButton.jsx';

export default function Signup() {
  const [step, setStep] = useState(1); // 1: details, 2: otp
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const { signIn, signInWithGoogle } = useAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  const requestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await API.request('/api/auth/send-otp', { method: 'POST', body: JSON.stringify({ email, purpose: 'signup' }) });
      showToast('OTP sent to ' + email);
      setCountdown(60);
      setStep(2);
    } catch (err) {
      setError(err.message || 'Failed to send OTP');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await API.request('/api/auth/verify-otp', { method: 'POST', body: JSON.stringify({ email, otp, purpose: 'signup' }) });
      setVerificationToken(data.verificationToken);
      // Complete registration
      const reg = await API.request('/api/auth/register-verified', { method: 'POST', body: JSON.stringify({ name, email, password, verificationToken: data.verificationToken }) });
      localStorage.setItem('mt_user_token', reg.token);
      localStorage.setItem('mt_user_data', JSON.stringify(reg.user));
      showToast('Account created successfully!');
      navigate('/');
    } catch (err) {
      setError(err.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const resendOtp = async () => {
    if (countdown > 0) return;
    setError('');
    try {
      await API.request('/api/auth/send-otp', { method: 'POST', body: JSON.stringify({ email, purpose: 'signup' }) });
      showToast('OTP resent');
      setCountdown(60);
    } catch (err) {
      setError(err.message || 'Failed to resend OTP');
    }
  };

  return (
    <div className="section" style={{ minHeight: '80vh', display: 'flex', alignItems: 'center' }}>
      <div className="container">
        <div className="auth-card" style={{ maxWidth: 420, margin: '0 auto' }}>
          <h2 style={{ textAlign: 'center', marginBottom: 8 }}>Create Account</h2>
          <p style={{ textAlign: 'center', color: 'var(--text-dim)', marginBottom: 24 }}>
            {step === 1 ? 'Join MY-Thought and start exploring' : 'Enter the OTP sent to ' + email}
          </p>
          {error && <div style={{ color: 'var(--danger)', background: 'rgba(255,77,79,0.1)', padding: 12, borderRadius: 8, marginBottom: 16, fontSize: '0.9rem' }}>{error}</div>}

          {step === 1 ? (
            <form onSubmit={requestOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-group">
                <label>Full Name</label>
                <input type="text" className="form-control" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" required />
              </div>
              <div className="form-group">
                <label>Email Address</label>
                <input type="email" className="form-control" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" required />
              </div>
              <div className="form-group">
                <label>Password</label>
                <input type="password" className="form-control" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required minLength={6} />
              </div>
              <ProgressButton type="submit" className="btn btn--gold btn--full btn--lg" loading={loading} loadingText="Sending OTP...">Send OTP to Email</ProgressButton>
            </form>
          ) : (
            <form onSubmit={verifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-group">
                <label>Enter OTP</label>
                <input type="text" inputMode="numeric" maxLength={6} className="form-control" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" required />
              </div>
              <ProgressButton type="submit" className="btn btn--gold btn--full btn--lg" loading={loading} loadingText="Verifying...">Verify & Create Account</ProgressButton>
              <div style={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-dim)' }}>
                {countdown > 0 ? `Resend in ${countdown}s` : <button type="button" onClick={resendOtp} style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>Resend OTP</button>}
              </div>
              <button type="button" onClick={() => setStep(1)} style={{ color: 'var(--text-dim)', background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.85rem' }}>← Back</button>
            </form>
          )}

          <div style={{ margin: '20px 0', textAlign: 'center', color: 'var(--text-muted)' }}>— or —</div>
          <button className="btn btn--outline btn--full btn--lg" onClick={() => signInWithGoogle()} disabled={loading}>
            🔐 Sign up with Google
          </button>
          <p style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 8 }}>
            Note: Google sign-in requires a configured Google Client ID. Set VITE_GOOGLE_CLIENT_ID in your Vercel environment.
          </p>
          <p className="text-center mt-40" style={{ color: 'var(--grey-soft)', fontSize: '0.9rem', marginTop: 24 }}>
            Already have an account? <Link to="/login" style={{ color: 'var(--gold)' }}>Sign In</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
