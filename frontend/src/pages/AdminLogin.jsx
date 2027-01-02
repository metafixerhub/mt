import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { API, showToast } from '../lib/api';
import ProgressButton from '../components/ProgressButton.jsx';

export default function AdminLogin() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const data = await API.adminLogin(username, password);
      if (data.success) {
        localStorage.setItem('mt_admin_token', data.token);
        showToast('Admin login successful ✓');
        navigate('/admin');
      }
    } catch (err) {
      if (err.message.includes('Locked')) setLocked(true);
      showToast(err.message || 'Login failed', 'danger');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="section" style={{ minHeight: '80vh', display: 'flex', alignItems: 'center' }}>
      <div className="container">
        <div className="glass-card" style={{ maxWidth: 420, margin: '0 auto' }}>
          <div style={{ textAlign: 'center', marginBottom: 24 }}>
            <div style={{ fontSize: '3rem' }}>🔐</div>
            <h2 style={{ margin: '12px 0 4px' }}>Admin Login</h2>
            <p style={{ color: 'var(--grey-soft)', fontSize: '0.85rem' }}>MY-Thought™ Admin Portal</p>
          </div>
          {locked && <div style={{ background: 'rgba(248,113,113,0.1)', border: '1px solid var(--danger)', color: 'var(--danger)', padding: 12, borderRadius: 8, marginBottom: 16, fontSize: '0.85rem' }}>🔒 Too many failed attempts. Account locked for 1 hour.</div>}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="form-group"><label>Username</label><input type="text" className="form-control" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Admin username" required /></div>
            <div className="form-group"><label>Password</label><input type="password" className="form-control" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required /></div>
            <ProgressButton type="submit" className="btn btn--gold btn--full btn--lg" loading={loading} loadingText="Signing in...">Sign In</ProgressButton>
          </form>
          <p className="text-center mt-40" style={{ color: 'var(--grey-soft)', fontSize: '0.85rem', marginTop: 24 }}>
            <Link to="/" style={{ color: 'var(--gold)' }}>Back to site</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
