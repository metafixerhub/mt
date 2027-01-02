import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { API, showToast } from '../lib/api.js';
import ProgressButton from '../components/ProgressButton.jsx';

export default function ForgotPassword() {
  const [step, setStep] = useState(1); // 1: email, 2: otp + new password
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [verificationToken, setVerificationToken] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const navigate = useNavigate();

  // Countdown timer for resend OTP
  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  // Clear verification state when stepping back to step 1
  useEffect(() => {
    if (step === 1) {
      setVerificationToken('');
      setOtp('');
      setCountdown(0);
    }
  }, [step]);

  const requestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await API.request('/api/auth/send-otp', { method: 'POST', body: JSON.stringify({ email, purpose: 'reset' }) });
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
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    setLoading(true);
    try {
      // First verify OTP to get token (only if we don't already have a valid token)
      let token = verificationToken;
      // Only verify OTP if we don't already have a verification token AND OTP has been entered
      if (!token && otp.trim()) {
        const data = await API.request('/api/auth/verify-otp', { method: 'POST', body: JSON.stringify({ email, otp, purpose: 'reset' }) });
        token = data.verificationToken;
        setVerificationToken(token);
      }
      // Reset password with token
      if (!token) {
        setError('OTP verification failed. Please request a new OTP.');
        setLoading(false);
        return;
      }
      await API.request('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, verificationToken: token, newPassword }),
      });
      showToast('Password reset successfully! Please sign in.');
      navigate('/login');
    } catch (err) {
      setError(err.message || 'Reset failed');
    } finally {
      setLoading(false);
    }
  };

  const resetWithOldPassword = async (e) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    setLoading(true);
    try {
      await API.request('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, oldPassword, newPassword }),
      });
      showToast('Password changed successfully! Please sign in.');
      navigate('/login');
    } catch (err) {
      setError(err.message || 'Password change failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="section" style={{ minHeight: '80vh', display: 'flex', alignItems: 'center' }}>
      <div className="container">
        <div className="auth-card" style={{ maxWidth: 420, margin: '0 auto' }}>
          <h2 style={{ textAlign: 'center', marginBottom: 8 }}>Reset Password</h2>
          <p style={{ textAlign: 'center', color: 'var(--text-dim)', marginBottom: 24 }}>
            {step === 1 ? 'Enter your email to receive an OTP' : 'Enter OTP and your new password'}
          </p>
          {error && <div style={{ color: 'var(--danger)', background: 'rgba(255,77,79,0.1)', padding: 12, borderRadius: 8, marginBottom: 16, fontSize: '0.9rem' }}>{error}</div>}

          {step === 1 ? (
            <form onSubmit={requestOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-group">
                <label>Email Address</label>
                <input type="email" className="form-control" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" required />
              </div>
              <ProgressButton type="submit" className="btn btn--gold btn--full btn--lg" loading={loading} loadingText="Sending OTP...">Send OTP to Email</ProgressButton>
              <div style={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-dim)', marginTop: 8 }}>
                Or <Link to="/login" style={{ color: 'var(--accent)' }}>sign in with old password</Link>
              </div>
            </form>
          ) : (
            <form onSubmit={verifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-group">
                <label>Enter OTP</label>
                <input type="text" inputMode="numeric" maxLength={6} className="form-control" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" required />
              </div>
              <div className="form-group">
                <label>New Password</label>
                <input type="password" className="form-control" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" required minLength={6} />
              </div>
              <div className="form-group">
                <label>Confirm Password</label>
                <input type="password" className="form-control" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="••••••••" required minLength={6} />
              </div>
              <ProgressButton type="submit" className="btn btn--gold btn--full btn--lg" loading={loading} loadingText="Resetting...">Reset Password</ProgressButton>
              <div style={{ textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-dim)' }}>
                {countdown > 0 ? `Resend in ${countdown}s` : <button type="button" onClick={requestOtp} style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>Resend OTP</button>}
              </div>
              <button type="button" onClick={() => setStep(1)} style={{ color: 'var(--text-dim)', background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.85rem' }}>← Back</button>
            </form>
          )}

          {/* Alternative: change password with old password */}
          {step === 1 && (
            <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border-color)' }}>
              <h3 style={{ fontSize: '1rem', marginBottom: 12, textAlign: 'center' }}>Or change with old password</h3>
              <form onSubmit={resetWithOldPassword} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="form-group">
                  <label>Email</label>
                  <input type="email" className="form-control" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" required />
                </div>
                <div className="form-group">
                  <label>Old Password</label>
                  <input type="password" className="form-control" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} placeholder="••••••••" required />
                </div>
                <div className="form-group">
                  <label>New Password</label>
                  <input type="password" className="form-control" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" required minLength={6} />
                </div>
                <div className="form-group">
                  <label>Confirm New Password</label>
                  <input type="password" className="form-control" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="••••••••" required minLength={6} />
                </div>
                <ProgressButton type="submit" className="btn btn--outline btn--full btn--lg" loading={loading} loadingText="Changing...">Change Password</ProgressButton>
              </form>
            </div>
          )}

          <p className="text-center mt-40" style={{ color: 'var(--grey-soft)', fontSize: '0.9rem', marginTop: 24 }}>
            Remember your password? <Link to="/login" style={{ color: 'var(--gold)' }}>Sign In</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
