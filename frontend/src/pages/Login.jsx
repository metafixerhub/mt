import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import ProgressButton from '../components/ProgressButton.jsx';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const { signIn } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signIn(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="section" style={{ minHeight: '80vh', display: 'flex', alignItems: 'center' }}>
      <div className="container">
        <div className="auth-card" style={{ maxWidth: 420, margin: '0 auto' }}>
          <h2 style={{ textAlign: 'center', marginBottom: 8 }}>Sign In</h2>
          <p style={{ textAlign: 'center', color: 'var(--mythought-text-dim)', marginBottom: 24 }}>Access your purchased digital products</p>
          {error && <div style={{ color: 'var(--danger)', background: 'rgba(255,77,79,0.1)', padding: 12, borderRadius: 8, marginBottom: 16, fontSize: '0.9rem' }}>{error}</div>}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="form-group">
              <label>Email Address</label>
              <input type="email" className="form-control" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" required />
            </div>
            <div className="form-group password-wrapper">
              <label>Password</label>
              <input 
                type={showPassword ? 'text' : 'password'} 
                className="form-control" 
                value={password} 
                onChange={(e) => setPassword(e.target.value)} 
                placeholder="••••••••" 
                required 
              />
              <button 
                type="button" 
                className="toggle-password" 
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? '🙈' : '👁'}
              </button>
            </div>
            <div style={{ margin: '12px 0' }}>
              <Link to="/forgot-password" style={{ color: 'var(--accent)', fontSize: '0.8rem', textDecoration: 'underline' }}>
                Forgot Password?
              </Link>
            </div>
            <ProgressButton type="submit" className="btn btn--gold btn--full btn--lg" loading={loading} loadingText="Signing in...">Sign In</ProgressButton>
          </form>
          <p className="text-center mt-40" style={{ color: 'var(--text-dim)', fontSize: '0.9rem', marginTop: 24 }}>
            Don't have an account? <Link to="/signup" style={{ color: 'var(--accent)' }}>Create one</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
