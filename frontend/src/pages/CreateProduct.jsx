import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { API, showToast } from '../lib/api';
import ProgressButton from '../components/ProgressButton.jsx';

const PRODUCT_TYPES = ['E-books', 'AI Tools', 'Design', 'Templates', 'Business', 'Free Resources', 'Other'];

export default function CreateProduct() {
  const token = localStorage.getItem('mt_admin_token');
  const navigate = useNavigate();
  const [type, setType] = useState('');
  const [customType, setCustomType] = useState('');
  const [form, setForm] = useState({
    name: '', productId: '', shortDesc: '', description: '', image: '', sampleFile: null, downloadFile: null,
    price: 0, currency: 'INR', badge: '', features: '', keywords: '', category: '',
    gstPercent: 0, platformChargePercent: 0, published: false, qaStatus: 'draft',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!token) navigate('/admin-login'); }, [token, navigate]);

  const set = (k, v) => setForm(prev => ({ ...prev, [k]: v }));

  const handleFile = (field) => (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => set(field, { data: reader.result.split(',')[1], mimeType: f.type, name: f.name });
    reader.readAsDataURL(f);
  };

  const gstAmount = (form.price * form.gstPercent) / 100;
  const platformAmount = (form.price * form.platformChargePercent) / 100;
  const totalPayable = form.price + gstAmount + platformAmount;

  const handleSubmit = async (e, overrides = {}) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!type) { showToast('Select product type', 'danger'); return; }
    if (!form.name || !form.price) { showToast('Name and price required', 'danger'); return; }
    setSaving(true);
    try {
      const body = {
        name: form.name,
        productId: form.productId || undefined,
        type: type === 'Other' ? customType : type,
        category: form.category || type,
        price: parseFloat(form.price),
        currency: form.currency,
        description: form.description,
        shortDesc: form.shortDesc,
        image: form.image,
        badge: form.badge || null,
        features: form.features.split(',').map(s => s.trim()).filter(Boolean),
        keywords: form.keywords,
        sampleFile: form.sampleFile,
        downloadFile: form.downloadFile,
        published: overrides.published !== undefined ? overrides.published : form.published,
        qaStatus: overrides.qaStatus !== undefined ? overrides.qaStatus : form.qaStatus,
        gstPercent: parseFloat(form.gstPercent || 0),
        platformChargePercent: parseFloat(form.platformChargePercent || 0),
      };
      await API.createProduct(token, body);
      showToast('Product saved ✓');
      navigate('/admin');
    } catch (err) { showToast(err.message, 'danger'); }
    finally { setSaving(false); }
  };

  return (
    <section className="section">
      <div className="container">
        <div className="admin-header">
          <h2>Create Product</h2>
          <Link to="/admin" className="btn btn--outline btn--sm">← Back</Link>
        </div>

        <div className="card" style={{ marginBottom: 24 }}>
          <h3 style={{ marginBottom: 16 }}>1. Select Product Type</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {PRODUCT_TYPES.map(t => (
              <button key={t} type="button" className={'btn btn--' + (type === t ? 'gold' : 'outline') + ' btn--sm'} onClick={() => setType(t)}>{t}</button>
            ))}
          </div>
          {type === 'Other' && (
            <div className="form-group" style={{ marginTop: 16 }}>
              <label>Custom Category Name</label>
              <input className="form-control" value={customType} onChange={e => setCustomType(e.target.value)} placeholder="Custom category" />
            </div>
          )}
        </div>

        {type && (
          <form onSubmit={handleSubmit}>
            <div className="card" style={{ marginBottom: 24 }}>
              <h3 style={{ marginBottom: 16 }}>Basic Information</h3>
              <div className="form-group"><label>Product Name</label><input className="form-control" value={form.name} onChange={e => set('name', e.target.value)} required /></div>
              <div className="form-group"><label>Product ID (optional)</label><input className="form-control" value={form.productId} onChange={e => set('productId', e.target.value)} placeholder="Auto-generated if empty" /></div>
              <div className="form-group"><label>Short Description</label><input className="form-control" value={form.shortDesc} onChange={e => set('shortDesc', e.target.value)} /></div>
              <div className="form-group"><label>Full Description</label><textarea className="form-control" rows={4} value={form.description} onChange={e => set('description', e.target.value)} /></div>
              <div className="form-group"><label>Cover Image URL</label><input className="form-control" value={form.image} onChange={e => set('image', e.target.value)} placeholder="https://..." /></div>
              <div className="form-group"><label>Sample PDF</label><input type="file" className="form-control" accept="application/pdf" onChange={handleFile('sampleFile')} /></div>
              <div className="form-group"><label>Complete Download PDF</label><input type="file" className="form-control" accept="application/pdf" onChange={handleFile('downloadFile')} /></div>
              <div className="form-group"><label>Badge (NEW, HOT, FREE...)</label><input className="form-control" value={form.badge} onChange={e => set('badge', e.target.value)} /></div>
              <div className="form-group"><label>Features (comma separated)</label><input className="form-control" value={form.features} onChange={e => set('features', e.target.value)} /></div>
              <div className="form-group"><label>Keywords (comma separated)</label><input className="form-control" value={form.keywords} onChange={e => set('keywords', e.target.value)} /></div>
              <div className="form-group"><label>Category</label><input className="form-control" value={form.category} onChange={e => set('category', e.target.value)} placeholder={type} /></div>
            </div>

            <div className="card" style={{ marginBottom: 24 }}>
              <h3 style={{ marginBottom: 16 }}>Pricing Information</h3>
              <div className="form-group"><label>Base Price (₹)</label><input type="number" className="form-control" value={form.price} onChange={e => set('price', parseFloat(e.target.value) || 0)} required /></div>
              <div className="form-group"><label>GST Percentage (%)</label><input type="number" className="form-control" value={form.gstPercent} onChange={e => set('gstPercent', parseFloat(e.target.value) || 0)} /></div>
              <div className="form-group"><label>Platform Charge Percentage (%)</label><input type="number" className="form-control" value={form.platformChargePercent} onChange={e => set('platformChargePercent', parseFloat(e.target.value) || 0)} /></div>
              <div style={{ background: 'var(--bg-elev)', padding: 16, borderRadius: 8, marginTop: 12 }}>
                <div className="row" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}><span>Base Price</span><span>₹{form.price.toFixed(2)}</span></div>
                <div className="row" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}><span>GST ({form.gstPercent}%)</span><span>₹{gstAmount.toFixed(2)}</span></div>
                <div className="row" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}><span>Platform Charge ({form.platformChargePercent}%)</span><span>₹{platformAmount.toFixed(2)}</span></div>
                <div className="row" style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: 'var(--gold)', paddingTop: 8, borderTop: '1px solid var(--border)' }}><span>Total Payable</span><span>₹{totalPayable.toFixed(2)}</span></div>
              </div>
            </div>

            <div className="card" style={{ marginBottom: 24 }}>
              <h3 style={{ marginBottom: 16 }}>Publishing</h3>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}><input type="checkbox" checked={form.published} onChange={e => set('published', e.target.checked)} /> Publish immediately</label>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12 }}>
              <ProgressButton type="submit" className="btn btn--gold btn--lg btn--full" loading={saving} loadingText="Saving...">Save Product</ProgressButton>
              <ProgressButton type="button" className="btn btn--outline btn--lg btn--full" loading={saving} loadingText="Submitting..." onClick={() => { set('qaStatus', 'submitted'); set('published', false); handleSubmit(null, { qaStatus: 'submitted', published: false }); }}>Submit for Testing</ProgressButton>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
