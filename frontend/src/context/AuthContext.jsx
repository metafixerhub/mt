import React, { createContext, useContext, useEffect, useState } from 'react';

const AuthContext = createContext(null);

const API_BASE = (window.MT_API_BASE || (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? 'http://localhost:3000' : 'https://mt-servid.onrender.com')).replace(/\/$/, '');
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('mt_user_token');
    const storedUser = localStorage.getItem('mt_user_data');
    if (stored && storedUser) {
      try {
        setToken(stored);
        setUser(JSON.parse(storedUser));
      } catch (_) {}
    }
    setLoading(false);
  }, []);

  async function signIn(email, password) {
    const res = await fetch(API_BASE + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Login failed');
    localStorage.setItem('mt_user_token', data.token);
    localStorage.setItem('mt_user_data', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    return data;
  }

  async function signUp(email, password, name) {
    const res = await fetch(API_BASE + '/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Registration failed');
    // Auto-login after registration
    return signIn(email, password);
  }

  async function signInWithGoogleCredential(credential) {
    const res = await fetch(API_BASE + '/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Google login failed');
    localStorage.setItem('mt_user_token', data.token);
    localStorage.setItem('mt_user_data', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    return data;
  }

  function signInWithGoogle() {
    if (!GOOGLE_CLIENT_ID) {
      alert('Google sign-in is not configured. Please set VITE_GOOGLE_CLIENT_ID in your environment.');
      return;
    }
    // Trigger Google One Tap / popup via GSI if loaded
    if (window.google && window.google.accounts && window.google.accounts.id) {
      window.google.accounts.id.prompt();
    } else {
      // Fallback: redirect to Google OAuth consent (only works with a real client id)
      const googleUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
      const params = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: window.location.origin + '/auth/google/callback',
        response_type: 'token id_token',
        scope: 'email profile openid',
        prompt: 'select_account',
      });
      window.location.href = googleUrl + '?' + params.toString();
    }
  }

  async function handleGoogleCallback() {
    const hash = window.location.hash;
    if (!hash || !hash.includes('access_token')) return null;
    const params = new URLSearchParams(hash.substring(1));
    const accessToken = params.get('access_token');
    if (!accessToken) return null;

    const resp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    const profile = await resp.json();
    if (!profile.email) return null;

    const res = await fetch(API_BASE + '/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: profile.email,
        name: profile.name || '',
        googleId: profile.id,
        avatar: profile.picture || '',
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Google login failed');
    localStorage.setItem('mt_user_token', data.token);
    localStorage.setItem('mt_user_data', JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
    return data;
  }

  async function signOut() {
    localStorage.removeItem('mt_user_token');
    localStorage.removeItem('mt_user_data');
    setToken(null);
    setUser(null);
  }

  // Initialize Google Identity Services once
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return; // not configured
    const init = () => {
      if (!window.google || !window.google.accounts) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response) => {
          try {
            await signInWithGoogleCredential(response.credential);
          } catch (err) {
            console.error('Google sign-in failed:', err.message);
          }
        },
      });
      // Render button into any container with id "google-signin-btn"
      const btn = document.getElementById('google-signin-btn');
      if (btn) {
        window.google.accounts.id.renderButton(btn, { theme: 'outline', size: 'large', width: 320 });
      }
    };
    if (window.google && window.google.accounts) {
      init();
    } else {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = init;
      document.head.appendChild(script);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, loading, signIn, signUp, signInWithGoogle, signInWithGoogleCredential, handleGoogleCallback, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}