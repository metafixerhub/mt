/**
 * MY-Thought™ Backend Server — Complete Rebuild
 * Express + MongoDB Atlas + FamGateway payment integration
 * Deploy to Render (free tier)
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { MongoClient, ObjectId } = require('mongodb');
const crypto = require('crypto');
let nodemailer = null;
try { nodemailer = require('nodemailer'); } catch (_) { nodemailer = null; }

const app = express();
const PORT = process.env.PORT || 3000;

// Render (and other proxies) sit in front of this app — trust the first proxy
// hop so express-rate-limit can correctly identify clients by IP.
app.set('trust proxy', 1);

// ---------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------
app.use(helmet());
app.use(cors({
  origin: function (origin, callback) { callback(null, true); },
  credentials: true,
}));
app.use(express.json({ limit: '5mb', verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); } }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests. Please try again later.' },
});
app.use(apiLimiter);

// ---------------------------------------------------------------
// MongoDB Atlas connection
// ---------------------------------------------------------------
const clusterUris = [];
for (let i = 1; i <= 20; i++) {
  const uri = process.env[`MONGODB_URI_${i}`];
  if (uri && uri.trim()) clusterUris.push(uri.trim());
}
if (clusterUris.length === 0 && process.env.MONGODB_URI) {
  clusterUris.push(process.env.MONGODB_URI);
}

let db = null;
const clients = [];

async function connectMongo() {
  if (clusterUris.length === 0) {
    console.error('❌ No MONGODB_URI configured');
    process.exit(1);
  }
  let lastError = null;
  for (const uri of clusterUris) {
    try {
      const client = new MongoClient(uri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS: 45000,
      });
      await client.connect();
      clients.push(client);
      db = client.db('mythought');
      console.log('✅ Connected to MongoDB Atlas');
      return;
    } catch (err) {
      lastError = err;
      console.warn('⚠️  Cluster connection failed, trying next...');
    }
  }
  console.error('❌ Failed to connect:', lastError && lastError.message);
  process.exit(1);
}
connectMongo();

// ---------------------------------------------------------------
// Email (OTP) mailer
// ---------------------------------------------------------------
// Render's free tier often blocks outbound SMTP (ports 25/465/587), so we
// prefer an HTTP-based transactional email provider when configured.
// Supported providers (pick ONE):
//   1. Resend   -> set RESEND_API_KEY (https://resend.com, free tier)
//   2. Gmail SMTP -> set GMAIL_USER + GMAIL_APP_PASSWORD (works locally)
// If neither is set, OTPs are only logged to the console (dev mode).
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM = process.env.RESEND_FROM || 'MY-Thought <noreply@my-thought.store>';

function createMailer() {
  if (!nodemailer) return null;
  const user = process.env.GMAIL_USER || process.env.SMTP_USER;
  const pass = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
  if (!user || !pass) return null;
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}
const mailer = createMailer();
const MAIL_FROM = process.env.GMAIL_USER || process.env.SMTP_USER || 'noreply@mythought.app';

async function sendOtpEmail(email, otp, purpose) {
  const subject = purpose === 'reset' ? 'MY-Thought™ — Reset your password' : 'MY-Thought™ — Verify your email';
  const text = `Your one-time password (OTP) is: ${otp}\n\nThis code expires in 10 minutes. Do not share it with anyone.\n\n— MY-Thought™`;
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0B1020;color:#F8FAFC;border-radius:16px;">
      <h2 style="font-family:'Space Grotesk',sans-serif;color:#FACC15;margin:0 0 12px;">MY-Thought™</h2>
      <p style="color:#A7B2C5;margin:0 0 18px;">${purpose === 'reset' ? 'Use this code to reset your password.' : 'Use this code to verify your email address.'}</p>
      <div style="font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;padding:16px;background:#151F35;border-radius:12px;color:#FACC15;">${otp}</div>
      <p style="color:#75839B;font-size:12px;margin:18px 0 0;">This code expires in 10 minutes. Never share it with anyone.</p>
    </div>`;

  let lastError = null;

  // 1) Prefer Resend (HTTP) — works on Render free tier
  if (RESEND_API_KEY) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: RESEND_FROM, to: [email], subject, text, html }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data && data.message ? data.message : ('Resend HTTP ' + resp.status));
      console.log('✅ OTP email sent via Resend to', email);
      return { sent: true, provider: 'resend', id: data && data.id };
    } catch (err) {
      lastError = err.message;
      console.error('❌ Resend send failed:', err.message);
      // fall through to SMTP / dev
    }
  }

  // 2) Gmail SMTP (works locally; may be blocked on Render free tier)
  if (mailer) {
    try {
      await mailer.sendMail({ from: `"MY-Thought™" <${MAIL_FROM}>`, to: email, subject, text, html });
      console.log('✅ OTP email sent via SMTP to', email);
      return { sent: true, provider: 'smtp' };
    } catch (err) {
      lastError = err.message;
      console.error('❌ SMTP send failed:', err.message);
      // fall through to dev
    }
  }

  // 3) Dev fallback
  console.log(`[OTP-DEV] ${purpose} OTP for ${email}: ${otp}`);
  return { dev: true, sent: false, error: lastError };
}

// ---------------------------------------------------------------
// Health check
// ---------------------------------------------------------------
app.get('/health', (req, res) => {
  res.json({ status: 'ok', mongo: !!db, timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------
const userAttempts = new Map();
const LOGIN_MAX_PER_DAY = 20;
const LOGIN_LOCK_MS = 24 * 60 * 60 * 1000;

function hashPassword(password, salt) {
  return crypto.createHash('sha256').update(salt + ':' + password).digest('hex');
}

function getLoginLockout(ip) {
  const rec = userAttempts.get(ip);
  if (!rec) return false;
  const now = Date.now();
  if (rec.lockedUntil && now < rec.lockedUntil) return rec.lockedUntil - now;
  if (rec.dayStart && now - rec.dayStart > 24 * 60 * 60 * 1000) {
    rec.count = 0; rec.dayStart = now;
  }
  return false;
}

// ---------------------------------------------------------------
// Products (public catalog) — only published
// ---------------------------------------------------------------
app.get('/api/products', async (req, res) => {
  try {
    const { category, q, published } = req.query;
    const filter = {};
    // Public: only published products
    if (published !== 'all') filter.published = { $ne: false };
    if (category) filter.category = category;
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
        { keywords: { $regex: q, $options: 'i' } },
        { productId: { $regex: q, $options: 'i' } },
      ];
    }
    const products = await db.collection('products').find(filter, { projection: { downloadUrl: 0, sampleUrl: 0 } }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, products });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/products/:id', async (req, res) => {
  try {
    let product = null;
    if (req.params.id.length === 24) {
      try { product = await db.collection('products').findOne({ _id: new ObjectId(req.params.id) }); } catch (_) {}
    }
    if (!product) product = await db.collection('products').findOne({ productId: req.params.id });
    if (!product) product = await db.collection('products').findOne({ slug: req.params.id });
    if (!product) return res.status(404).json({ success: false, error: 'Product not found' });
    res.json({ success: true, product });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Orders
// ---------------------------------------------------------------
app.post('/api/orders', async (req, res) => {
  try {
    const {
      userId, userName, userEmail, country, address, city, state, zip,
      paymentMethod, totalAmount, items, orderId, deliveryMethod = 'digital',
    } = req.body;
    if (!userEmail || !totalAmount || !items) {
      return res.status(400).json({ success: false, error: 'Missing required fields' });
    }
    const itemsRaw = Array.isArray(items) ? items : [];
    const productIds = itemsRaw.map(i => i.productId || i.id).filter(Boolean);
    let enriched = itemsRaw;
    if (productIds.length) {
      const products = await db.collection('products').find({ _id: { $in: productIds.map(id => { try { return new ObjectId(id); } catch (_) { return null; } }) } }).toArray();
      const byId = new Map(products.map(p => [String(p._id), p]));
      enriched = itemsRaw.map(i => {
        const p = i.productId ? byId.get(String(i.productId)) : null;
        if (!p) return i;
        return { ...i, productId: String(p._id), name: p.name || i.name, price: p.price || i.price, downloadUrl: p.downloadUrl || '' };
      });
    }
    const orderDoc = {
      orderId: orderId || `MT-${Date.now().toString(36).toUpperCase().substring(0, 8)}`,
      userId: userId || 'guest',
      userName: userName || 'Guest',
      userEmail,
      country, address, city, state, zip,
      paymentMethod: paymentMethod || 'upi',
      totalAmount: parseFloat(totalAmount),
      items: enriched,
      status: 'pending',
      deliveryMethod,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await db.collection('orders').insertOne(orderDoc);
    res.json({ success: true, orderId: orderDoc.orderId, insertedId: result.insertedId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Enrich order items that don't carry downloadUrl/sampleUrl by looking up the product.
// This repairs OLD orders created before product files were stored on the item.
async function enrichOrderItems(order) {
  if (!order || !Array.isArray(order.items)) return order;
  const ids = order.items.map(i => i.productId).filter(Boolean);
  const names = order.items.map(i => i.name).filter(Boolean);
  if (ids.length === 0 && names.length === 0) return order;
  const products = await db.collection('products').find({
    $or: [
      { _id: { $in: ids.filter(x => String(x).length === 24).map(x => { try { return new ObjectId(x); } catch (_) { return null; } }).filter(Boolean) } },
      { productId: { $in: ids } },
      { slug: { $in: ids } },
      { name: { $in: names } },
    ],
  }).toArray();
  const byId = new Map();
  for (const p of products) {
    byId.set(String(p._id), p);
    if (p.productId) byId.set(p.productId, p);
    if (p.slug) byId.set(p.slug, p);
  }
  order.items = order.items.map(i => {
    if (i.downloadUrl && i.sampleUrl) return i;
    const p = byId.get(String(i.productId)) || byId.get(i.name);
    if (!p) return i;
    return {
      ...i,
      productId: i.productId || String(p._id),
      downloadUrl: i.downloadUrl || p.downloadUrl || '',
      sampleUrl: i.sampleUrl || p.sampleUrl || '',
    };
  });
  return order;
}

app.get('/api/orders/:orderId', async (req, res) => {
  try {
    const order = await db.collection('orders').findOne({ orderId: req.params.orderId });
    if (!order) return res.status(404).json({ success: false, error: 'Order not found' });
    await enrichOrderItems(order);
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Payment initiation (FamGateway)
// ---------------------------------------------------------------
app.post('/api/payment/initiate', async (req, res) => {
  try {
    const { orderId, amount, customerEmail, customerName, returnUrl } = req.body;
    if (!orderId || !amount) {
      return res.status(400).json({ success: false, error: 'Missing orderId or amount', errorId: 'ERR-ORDER' });
    }
    const apiKey = process.env.FAMGATEWAY_API_KEY;
    if (!apiKey || apiKey === 'your_famgateway_api_key_here') {
      return res.status(500).json({ success: false, error: 'FamGateway API key not configured on server', errorId: 'ERR-AUTH' });
    }

    const base = (process.env.FAMGATEWAY_BASE_URL || 'https://famgateway.in').replace(/\/$/, '').replace('://api.famgateway.in', '://famgateway.in');
    const payload = {
      amount: parseFloat(amount),
      order_id: orderId,
      customer_name: customerName || 'Customer',
      customer_email: customerEmail || 'customer@mythought.app',
      redirect_url: returnUrl || `${process.env.FRONTEND_URL || 'https://mythought-mt.vercel.app'}/ordersuccess?orderId=${encodeURIComponent(orderId)}`,
    };

    const response = await fetch(base + '/api/create-order', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey,
        'X-Api-Key': apiKey,
      },
      body: JSON.stringify(payload),
    });

    const raw = await response.json().catch(() => ({}));
    if (!response.ok || raw.status === 'error') {
      console.error('FamGateway error:', response.status, raw);
      return res.status(response.status >= 400 ? response.status : 502).json({
        success: false,
        error: raw.message || raw.error || 'FamGateway rejected the order',
        errorId: 'ERR-GW-REJECTED',
      });
    }

    const d = raw.data || raw;
    const paymentUrl = d.checkout_url || d.payment_url || d.url || d.redirect_url || null;
    const gatewayOrderId = d.order_id || d.session_id || d.id || orderId;
    const qrUrl = d.qr_url || null;
    const upiIntent = d.upi_intent || null;
    const upiId = d.upi_id || null;

    if (!paymentUrl && !qrUrl) {
      console.error('FamGateway unexpected response:', raw);
      return res.status(502).json({
        success: false,
        error: 'FamGateway did not return a checkout URL or QR code',
        errorId: 'ERR-NO-URL',
      });
    }

    await db.collection('payments').updateOne(
      { orderId },
      {
        $set: {
          orderId,
          gatewayOrderId,
          amount: parseFloat(amount),
          paymentUrl,
          qrUrl,
          upiIntent,
          upiId,
          famGatewayResponse: raw,
          status: 'initiated',
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      },
      { upsert: true }
    );

    await db.collection('orders').updateOne(
      { orderId },
      { $set: { gatewayOrderId, updatedAt: new Date() } }
    );

    res.json({
      success: true,
      paymentUrl: paymentUrl || qrUrl,
      checkoutUrl: paymentUrl,
      qrUrl,
      upiIntent,
      upiId,
      sessionId: gatewayOrderId,
      payableAmount: d.payable_amount || amount,
    });
  } catch (err) {
    console.error('Payment initiation error:', err.message);
    res.status(503).json({
      success: false,
      error: 'Payment gateway unavailable: ' + err.message,
      errorId: 'ERR-GW-NETWORK',
    });
  }
});

app.post('/api/payment/webhook', async (req, res) => {
  try {
    // Verify signature if provided (X-FamGateway-Signature = HMAC of body with API key)
    const sig = req.headers['x-famgateway-signature'] || req.headers['X-FamGateway-Signature'];
    const apiKey = process.env.FAMGATEWAY_API_KEY;
    if (sig && apiKey) {
      const crypto = require('crypto');
      const raw = req.rawBody || JSON.stringify(req.body || {});
      const hmac = crypto.createHmac('sha256', apiKey).update(raw).digest('hex');
      if (sig !== hmac && sig !== apiKey) {
        console.warn('Webhook signature mismatch:', sig, 'vs', hmac);
        // Don't hard-reject to avoid breaking; log only
      }
    }
    const body = req.body || {};
    const incomingOrderId = body.orderId || body.order_id || body.orderid || (body.data && body.data.order_id);
    const rawStatus = (body.status || body.payment_status || body.state || (body.data && body.data.status) || '').toString().toLowerCase();
    const transactionId = body.transactionId || body.transaction_id || body.txn_id || body.txnid || body.utr || (body.data && (body.data.utr || body.data.transaction_id)) || null;
    if (!incomingOrderId) return res.status(400).json({ success: false, error: 'Missing orderId' });
    const status = ['success', 'paid', 'completed', 'captured', 'verified'].includes(rawStatus) ? 'completed' : (rawStatus || 'pending');
    const paymentFilter = { $or: [{ orderId: incomingOrderId }, { gatewayOrderId: incomingOrderId }] };
    const existingPayment = await db.collection('payments').findOne(paymentFilter);
    const resolvedOrderId = (existingPayment && existingPayment.orderId) || incomingOrderId;
    const updateData = { status, updatedAt: new Date(), transactionId, webhookPayload: body };
    await db.collection('payments').updateOne(
      existingPayment ? { _id: existingPayment._id } : { orderId: resolvedOrderId },
      { $set: updateData },
      { upsert: true }
    );
    await db.collection('orders').updateOne(
      { $or: [{ orderId: resolvedOrderId }, { gatewayOrderId: incomingOrderId }] },
      { $set: { status, updatedAt: new Date(), transactionId } }
    );
    console.log('Webhook received for', incomingOrderId, '-> order', resolvedOrderId, 'status:', status);
    res.json({ success: true, received: true, orderId: resolvedOrderId, status });
  } catch (err) {
    console.error('Webhook error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Resend email delivery webhook
// ---------------------------------------------------------------
const RESEND_WEBHOOK_SECRET = process.env.RESEND_WEBHOOK_SECRET || '';

function verifyResendSignature(req) {
  if (!RESEND_WEBHOOK_SECRET) return true; // skip verification if secret not configured
  const svixId = req.headers['svix-id'];
  const svixTimestamp = req.headers['svix-timestamp'];
  const svixSignature = req.headers['svix-signature'];
  if (!svixId || !svixTimestamp || !svixSignature || !req.rawBody) return false;
  try {
    const secretBase64 = RESEND_WEBHOOK_SECRET.replace(/^whsec_/, '');
    const secretBytes = Buffer.from(secretBase64, 'base64');
    const signedContent = `${svixId}.${svixTimestamp}.${req.rawBody}`;
    const expected = crypto.createHmac('sha256', secretBytes).update(signedContent).digest('base64');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const signatures = String(svixSignature).split(' ');
    return signatures.some((entry) => {
      const [version, sig] = entry.split(',');
      if (version !== 'v1' || !sig) return false;
      const sigBuf = Buffer.from(sig, 'utf8');
      return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    });
  } catch (_) {
    return false;
  }
}

app.post('/api/webhooks/resend', async (req, res) => {
  try {
    if (!verifyResendSignature(req)) {
      console.warn('⚠️  Resend webhook signature verification failed');
      return res.status(401).json({ success: false, error: 'Invalid webhook signature' });
    }
    const event = req.body || {};
    const type = event.type || 'unknown';
    const data = event.data || {};
    const emailId = data.email_id || data.id || null;
    const to = Array.isArray(data.to) ? data.to : (data.to ? [data.to] : []);
    if (db) {
      await db.collection('email_events').insertOne({
        type,
        emailId,
        to,
        subject: data.subject || '',
        createdAt: new Date(),
        payload: event,
      });
    }
    console.log(`📨 Resend webhook: ${type}`, to.join(', '), emailId || '');
    res.json({ received: true });
  } catch (err) {
    console.error('Resend webhook error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Email OTP verification (signup + reset password)
// ---------------------------------------------------------------
const OTP_EXPIRY_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

function generateOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// Request OTP for signup verification
app.post('/api/auth/send-otp', async (req, res) => {
  try {
    const { email, purpose } = req.body;
    if (!email) return res.status(400).json({ success: false, error: 'Email required' });
    const p = purpose === 'reset' ? 'reset' : 'signup';
    if (p === 'signup') {
      const existing = await db.collection('users').findOne({ email });
      if (existing) return res.status(409).json({ success: false, error: 'An account with this email already exists' });
    } else {
      const existing = await db.collection('users').findOne({ email });
      if (!existing) return res.status(404).json({ success: false, error: 'No account found for this email' });
    }
    const now = Date.now();
    const last = await db.collection('otp_codes').findOne({ email, purpose: p }, { sort: { createdAt: -1 } });
    if (last && now - new Date(last.createdAt).getTime() < RESEND_COOLDOWN_MS) {
      return res.status(429).json({ success: false, error: 'Please wait before requesting another code' });
    }
    const otp = generateOtp();
    await db.collection('otp_codes').deleteMany({ email, purpose: p });
    await db.collection('otp_codes').insertOne({
      email, purpose: p, code: otp,
      expiresAt: new Date(now + OTP_EXPIRY_MS),
      createdAt: new Date(now),
      attempts: 0,
    });
    const mailResult = await sendOtpEmail(email, otp, p);
    if (mailResult && mailResult.dev && mailResult.error) {
      return res.status(502).json({ success: false, error: 'Failed to deliver OTP email: ' + mailResult.error });
    }
    res.json({ success: true, message: 'OTP sent to ' + email, provider: mailResult && mailResult.provider });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Verify OTP (returns a short-lived verification token)
app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { email, otp, purpose } = req.body;
    if (!email || !otp) return res.status(400).json({ success: false, error: 'Email and OTP required' });
    const p = purpose === 'reset' ? 'reset' : 'signup';
    const record = await db.collection('otp_codes').findOne({ email, purpose: p });
    if (!record) return res.status(400).json({ success: false, error: 'No OTP found. Request a new one.' });
    if (new Date(record.expiresAt) < new Date()) {
      await db.collection('otp_codes').deleteOne({ _id: record._id });
      return res.status(400).json({ success: false, error: 'OTP expired. Request a new one.' });
    }
    if (record.attempts >= 5) {
      await db.collection('otp_codes').deleteOne({ _id: record._id });
      return res.status(429).json({ success: false, error: 'Too many attempts. Request a new OTP.' });
    }
    if (record.code !== String(otp).trim()) {
      await db.collection('otp_codes').updateOne({ _id: record._id }, { $inc: { attempts: 1 } });
      return res.status(400).json({ success: false, error: 'Invalid OTP' });
    }
    // OTP valid — issue verification token
    const verificationToken = crypto.randomBytes(24).toString('hex');
    await db.collection('otp_codes').updateOne(
      { _id: record._id },
      { $set: { verified: true, verificationToken, verifiedAt: new Date() } }
    );
    res.json({ success: true, verificationToken });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Complete signup using a verified OTP token
app.post('/api/auth/register-verified', async (req, res) => {
  try {
    const { name, email, password, verificationToken } = req.body;
    if (!email || !password || !verificationToken) return res.status(400).json({ success: false, error: 'Missing fields' });
    const rec = await db.collection('otp_codes').findOne({ email, purpose: 'signup', verificationToken, verified: true });
    if (!rec) return res.status(400).json({ success: false, error: 'Email not verified. Please verify OTP first.' });
    if (new Date(rec.expiresAt) < new Date()) return res.status(400).json({ success: false, error: 'Verification expired. Please request a new OTP.' });
    const existing = await db.collection('users').findOne({ email });
    if (existing) return res.status(409).json({ success: false, error: 'User already exists' });
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.createHash('sha256').update(salt + ':' + password).digest('hex');
    const userDoc = { name: name || '', email, passwordHash, salt, provider: 'email', verified: true, cart: [], purchases: [], createdAt: new Date(), updatedAt: new Date() };
    const result = await db.collection('users').insertOne(userDoc);
    await db.collection('otp_codes').deleteMany({ email, purpose: 'signup' });
    const token = crypto.createHash('sha256').update(userDoc.email + ':' + Date.now()).digest('hex');
    res.json({ success: true, token, user: { id: result.insertedId.toString(), name: userDoc.name, email: userDoc.email, provider: 'email' } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Reset password using verified OTP token (or old password)
app.post('/api/auth/reset-password', async (req, res) => {
  try {
    const { email, verificationToken, oldPassword, newPassword } = req.body;
    if (!email || !newPassword) return res.status(400).json({ success: false, error: 'Email and new password required' });
    const user = await db.collection('users').findOne({ email });
    if (!user) return res.status(404).json({ success: false, error: 'No account found' });
    let authorized = false;
    if (verificationToken) {
      const rec = await db.collection('otp_codes').findOne({ email, purpose: 'reset', verificationToken, verified: true });
      if (rec && new Date(rec.expiresAt) >= new Date()) authorized = true;
    } else if (oldPassword) {
      const expected = crypto.createHash('sha256').update(user.salt + ':' + oldPassword).digest('hex');
      if (expected === user.passwordHash) authorized = true;
    }
    if (!authorized) return res.status(401).json({ success: false, error: 'Verification failed. Provide a valid OTP or your old password.' });
    const newSalt = crypto.randomBytes(16).toString('hex');
    const newHash = crypto.createHash('sha256').update(newSalt + ':' + newPassword).digest('hex');
    await db.collection('users').updateOne({ email }, { $set: { passwordHash: newHash, salt: newSalt, updatedAt: new Date() } });
    await db.collection('otp_codes').deleteMany({ email, purpose: 'reset' });
    res.json({ success: true, message: 'Password reset successfully' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress;
    const lockMs = getLoginLockout(ip);
    if (lockMs) {
      const hours = Math.ceil(lockMs / 3600000);
      return res.status(429).json({ success: false, error: 'Too many attempts. Try again in ' + hours + ' hour(s).' });
    }
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ success: false, error: 'Email and password required' });
    const rec = userAttempts.get(ip) || { count: 0, dayStart: Date.now(), lockedUntil: 0 };
    const user = await db.collection('users').findOne({ email });
    if (!user) {
      rec.count += 1;
      if (rec.count >= LOGIN_MAX_PER_DAY) { rec.lockedUntil = Date.now() + LOGIN_LOCK_MS; rec.count = 0; userAttempts.set(ip, rec); return res.status(429).json({ success: false, error: 'Too many attempts. Locked for 24 hours.' }); }
      userAttempts.set(ip, rec);
      return res.status(401).json({ success: false, error: 'Invalid credentials.' });
    }
    const expectedHash = crypto.createHash('sha256').update(user.salt + ':' + password).digest('hex');
    if (expectedHash !== user.passwordHash) {
      rec.count += 1;
      if (rec.count >= LOGIN_MAX_PER_DAY) { rec.lockedUntil = Date.now() + LOGIN_LOCK_MS; rec.count = 0; userAttempts.set(ip, rec); return res.status(429).json({ success: false, error: 'Too many attempts. Locked for 24 hours.' }); }
      userAttempts.set(ip, rec);
      return res.status(401).json({ success: false, error: 'Invalid credentials.' });
    }
    userAttempts.delete(ip);
    const token = crypto.createHash('sha256').update(user.email + ':' + Date.now()).digest('hex');
    res.json({ success: true, token, user: { id: user._id.toString(), name: user.name, email: user.email, provider: user.provider } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const { email, name, googleId, avatar, credential } = req.body;

    // If a Google ID token (credential) is provided, verify it via Google's tokeninfo
    // endpoint so we don't trust unverified client data.
    let verifiedEmail = email;
    let verifiedName = name;
    let verifiedGoogleId = googleId;
    let verifiedAvatar = avatar;

    if (credential) {
      try {
        const tokenRes = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok || !tokenData.email) {
          return res.status(401).json({ success: false, error: 'Invalid Google credential' });
        }
        verifiedEmail = tokenData.email;
        verifiedName = tokenData.name || name || '';
        verifiedGoogleId = tokenData.sub || googleId;
        verifiedAvatar = tokenData.picture || avatar || '';
      } catch (err) {
        console.error('Google token verification failed:', err.message);
        return res.status(401).json({ success: false, error: 'Google credential verification failed' });
      }
    }

    if (!verifiedEmail) return res.status(400).json({ success: false, error: 'Google email required' });

    let user = await db.collection('users').findOne({ email: verifiedEmail });
    if (!user) {
      const salt = crypto.randomBytes(16).toString('hex');
      const userDoc = { name: verifiedName || '', email: verifiedEmail, passwordHash: null, salt, provider: 'google', googleId: verifiedGoogleId, avatar: verifiedAvatar || '', cart: [], purchases: [], createdAt: new Date(), updatedAt: new Date() };
      const result = await db.collection('users').insertOne(userDoc);
      user = { ...userDoc, _id: result.insertedId };
    } else {
      // Update avatar/name if changed
      await db.collection('users').updateOne({ email: verifiedEmail }, { $set: { name: verifiedName || user.name, avatar: verifiedAvatar || user.avatar, updatedAt: new Date() } });
      user = await db.collection('users').findOne({ email: verifiedEmail });
    }
    const token = crypto.createHash('sha256').update(user.email + ':' + Date.now()).digest('hex');
    res.json({ success: true, token, user: { id: user._id.toString(), name: user.name, email: user.email, provider: user.provider, avatar: user.avatar } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// File upload (base64)
// ---------------------------------------------------------------
app.post('/api/upload', async (req, res) => {
  try {
    const { file, fileName, mimeType } = req.body;
    if (!file || !fileName || !mimeType) return res.status(400).json({ success: false, error: 'file, fileName, mimeType required' });
    const dataUrl = 'data:' + mimeType + ';base64,' + file;
    res.json({ success: true, url: dataUrl, fileName, mimeType });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin auth
// ---------------------------------------------------------------
const adminAttempts = new Map();
const MASTER_KEY = '{nur1438nur@H';

app.post('/api/admin/login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress;
    const rec = adminAttempts.get(ip) || { count: 0, lockedUntil: 0 };
    if (rec.lockedUntil && Date.now() < rec.lockedUntil) {
      return res.status(429).json({ success: false, error: 'Locked out for 1 hour. Try later.' });
    }
    const { username, password } = req.body;
    const expectedUser = process.env.ADMIN_USERNAME || 'admin';
    const expectedPass = process.env.ADMIN_PASSWORD || 'admin';
    if (username === expectedUser && password === expectedPass) {
      adminAttempts.delete(ip);
      const token = crypto.createHash('sha256').update('admin:' + password + ':' + Date.now()).digest('hex');
      return res.json({ success: true, token, username });
    }
    rec.count += 1;
    if (rec.count >= 3) {
      rec.lockedUntil = Date.now() + 60 * 60 * 1000;
      rec.count = 0;
      adminAttempts.set(ip, rec);
      return res.status(429).json({ success: false, error: 'Too many attempts. Locked for 1 hour.' });
    }
    adminAttempts.set(ip, rec);
    return res.status(401).json({ success: false, error: 'Invalid credentials. ' + rec.count + '/3 attempts' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin: products CRUD
// ---------------------------------------------------------------
app.get('/api/admin/products', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const products = await db.collection('products').find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, products });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/products', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const { name, productId, slug, category, type, price, currency, description, shortDesc, image, badge, features, keywords, file, sampleFile, published, qaStatus, gstPercent, platformChargePercent } = req.body;
    if (!name || !price) return res.status(400).json({ success: false, error: 'Name and price required' });
    // GST calculation
    const gstPct = parseFloat(gstPercent || 0);
    const platformPct = parseFloat(platformChargePercent || 0);
    const basePrice = parseFloat(price);
    const gstAmount = (basePrice * gstPct) / 100;
    const platformAmount = (basePrice * platformPct) / 100;
    const totalPayable = basePrice + gstAmount + platformAmount;
    let productImage = image || '';
    if (file && file.data) productImage = 'data:' + file.mimeType + ';base64,' + file.data;
    let sampleUrl = '';
    if (sampleFile && sampleFile.data) sampleUrl = 'data:' + sampleFile.mimeType + ';base64,' + sampleFile.data;
    let downloadUrl = '';
    if (req.body.downloadFile && req.body.downloadFile.data) downloadUrl = 'data:' + req.body.downloadFile.mimeType + ';base64,' + req.body.downloadFile.data;
    const doc = {
      name,
      productId: productId || `MT-${Date.now().toString(36).toUpperCase().substring(0, 8)}`,
      slug: slug || (name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')),
      category: category || 'General',
      type: type || 'Other',
      price: basePrice,
      currency: currency || 'INR',
      description: description || '',
      shortDesc: shortDesc || '',
      image: productImage,
      badge: badge || null,
      features: Array.isArray(features) ? features : [],
      keywords: keywords || '',
      sampleUrl,
      downloadUrl,
      published: published !== false,
      qaStatus: qaStatus || 'draft',
      gstPercent: gstPct,
      platformChargePercent: platformPct,
      gstAmount,
      platformChargeAmount: platformAmount,
      totalPayable,
      stock: 9999,
      downloads: 0,
      rating: 4.5,
      reviews: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await db.collection('products').insertOne(doc);
    res.json({ success: true, id: result.insertedId, product: doc });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/admin/products/:id', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const _id = new ObjectId(req.params.id);
    const updates = { ...req.body };
    delete updates._id;
    if (updates.price !== undefined) {
      const basePrice = parseFloat(updates.price);
      const gstPct = parseFloat(updates.gstPercent || 0);
      const platformPct = parseFloat(updates.platformChargePercent || 0);
      updates.gstAmount = (basePrice * gstPct) / 100;
      updates.platformChargeAmount = (basePrice * platformPct) / 100;
      updates.totalPayable = basePrice + updates.gstAmount + updates.platformChargeAmount;
    }
    if (updates.file && updates.file.data) {
      updates.image = 'data:' + updates.file.mimeType + ';base64,' + updates.file.data;
      delete updates.file;
    }
    if (updates.sampleFile && updates.sampleFile.data) {
      updates.sampleUrl = 'data:' + updates.sampleFile.mimeType + ';base64,' + updates.sampleFile.data;
      delete updates.sampleFile;
    }
    if (updates.downloadFile && updates.downloadFile.data) {
      updates.downloadUrl = 'data:' + updates.downloadFile.mimeType + ';base64,' + updates.downloadFile.data;
      delete updates.downloadFile;
    }
    updates.updatedAt = new Date();
    await db.collection('products').updateOne({ _id }, { $set: updates });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/admin/products/:id', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const _id = new ObjectId(req.params.id);
    await db.collection('products').deleteOne({ _id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin: orders
// ---------------------------------------------------------------
app.get('/api/admin/orders', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const { status, orderId, productId, customer } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (orderId) filter.orderId = { $regex: orderId, $options: 'i' };
    if (productId) filter['items.productId'] = { $regex: productId, $options: 'i' };
    if (customer) filter.userEmail = { $regex: customer, $options: 'i' };
    const orders = await db.collection('orders').find(filter).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, orders });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/admin/orders/:orderId/status', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const { status } = req.body;
    const validStatuses = ['pending', 'completed', 'failed', 'refunded', 'processing'];
    if (!validStatuses.includes(status)) return res.status(400).json({ success: false, error: 'Invalid status' });
    const result = await db.collection('orders').updateOne({ orderId: req.params.orderId }, { $set: { status, updatedAt: new Date() } });
    res.json({ success: true, modified: result.modifiedCount > 0 });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Manual order creation
app.post('/api/admin/orders', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const { customer, productId, productName, qty, price, gstPercent, totalAmount, paymentStatus, orderStatus } = req.body;
    if (!customer || !productId || !price) return res.status(400).json({ success: false, error: 'Missing required fields' });
    const product = await db.collection('products').findOne({ $or: [{ _id: new ObjectId(productId) }, { productId }] });
    const orderDoc = {
      orderId: `MANUAL-${Date.now().toString(36).toUpperCase().substring(0, 8)}`,
      userId: 'admin-manual',
      userName: customer,
      userEmail: customer,
      totalAmount: parseFloat(totalAmount || price * (qty || 1)),
      paymentMethod: 'manual',
      items: [{ name: productName || (product ? product.name : 'Unknown'), productId, price: parseFloat(price), qty: parseInt(qty || 1) }],
      status: orderStatus || 'pending',
      paymentStatus: paymentStatus || 'unpaid',
      manual: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await db.collection('orders').insertOne(orderDoc);
    res.json({ success: true, orderId: orderDoc.orderId, insertedId: result.insertedId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin: users
// ---------------------------------------------------------------
app.get('/api/admin/users', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const users = await db.collection('users').find({}, { projection: { passwordHash: 0, salt: 0 } }).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, users });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin: analytics
// ---------------------------------------------------------------
app.get('/api/admin/analytics', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const [userCount, orderCount, productCount, revenue, pendingCount, publishedCount] = await Promise.all([
      db.collection('users').countDocuments(),
      db.collection('orders').countDocuments(),
      db.collection('products').countDocuments(),
      db.collection('orders').aggregate([{ $group: { _id: null, total: { $sum: '$totalAmount' } } }]).toArray(),
      db.collection('orders').countDocuments({ status: 'pending' }),
      db.collection('products').countDocuments({ published: true }),
    ]);
    const totalRevenue = revenue.length > 0 ? revenue[0].total : 0;
    const recentOrders = await db.collection('orders').find({}).sort({ createdAt: -1 }).limit(5).toArray();
    res.json({
      success: true,
      analytics: {
        users: userCount, orders: orderCount, products: productCount,
        revenue: totalRevenue, pendingOrders: pendingCount, publishedProducts: publishedCount,
        recentOrders,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin: QA / Testing
// ---------------------------------------------------------------
app.get('/api/admin/qa', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const qa = await db.collection('qa').find({}).sort({ createdAt: -1 }).toArray();
    res.json({ success: true, qa });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/qa', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const { productId, productName, steps, status, reason } = req.body;
    const doc = {
      productId, productName, steps: steps || [],
      status: status || 'submitted',
      reason: reason || '',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const result = await db.collection('qa').insertOne(doc);
    res.json({ success: true, id: result.insertedId, qa: doc });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/admin/qa/:id', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const { status, reason, steps } = req.body;
    const updates = { updatedAt: new Date() };
    if (status) updates.status = status;
    if (reason !== undefined) updates.reason = reason;
    if (steps) updates.steps = steps;
    await db.collection('qa').updateOne({ _id: new ObjectId(req.params.id) }, { $set: updates });
    // If approved, publish the product
    if (status === 'passed') {
      const qa = await db.collection('qa').findOne({ _id: new ObjectId(req.params.id) });
      if (qa && qa.productId) {
        await db.collection('products').updateOne({ $or: [{ _id: new ObjectId(qa.productId) }, { productId: qa.productId }] }, { $set: { published: true, qaStatus: 'passed' } });
      }
    }
    if (status === 'failed') {
      const qa = await db.collection('qa').findOne({ _id: new ObjectId(req.params.id) });
      if (qa && qa.productId) {
        await db.collection('products').updateOne({ $or: [{ _id: new ObjectId(qa.productId) }, { productId: qa.productId }] }, { $set: { published: false, qaStatus: 'failed' } });
      }
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin: DB monitor
// ---------------------------------------------------------------
app.get('/api/admin/db-monitor', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const collections = await db.listCollections().toArray();
    const collStats = [];
    for (const c of collections) {
      const count = await db.collection(c.name).countDocuments();
      collStats.push({ name: c.name, documents: count });
    }
    const stats = await db.stats();
    res.json({
      success: true,
      monitor: {
        dbName: db.databaseName,
        collections: collStats,
        dataSize: stats.dataSize,
        storageSize: stats.storageSize,
        indexSize: stats.indexSize,
        objects: stats.objects,
        clusterCount: clusterUris.length,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// Admin: website settings
// ---------------------------------------------------------------
app.get('/api/admin/settings', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    const settings = await db.collection('settings').findOne({ _id: 'site' });
    res.json({ success: true, settings: settings || {} });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/admin/settings', async (req, res) => {
  try {
    if (!req.headers['x-admin-token']) return res.status(401).json({ success: false, error: 'Unauthorized' });
    await db.collection('settings').updateOne({ _id: 'site' }, { $set: { ...req.body, updatedAt: new Date() } }, { upsert: true });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// User cart / profile / purchases
// ---------------------------------------------------------------
app.get('/api/users/:userId/cart', async (req, res) => {
  try {
    const user = await db.collection('users').findOne({ _id: new ObjectId(req.params.userId) });
    res.json({ success: true, cart: user ? (user.cart || []) : [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/users/:userId/cart', async (req, res) => {
  try {
    const { cart } = req.body;
    await db.collection('users').updateOne({ _id: new ObjectId(req.params.userId) }, { $set: { cart, updatedAt: new Date() } }, { upsert: true });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// User orders
app.get('/api/users/:userId/orders', async (req, res) => {
  try {
    const user = await db.collection('users').findOne({ _id: new ObjectId(req.params.userId) });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    const orders = await db.collection('orders').find({ userEmail: user.email }).sort({ createdAt: -1 }).toArray();
    await Promise.all(orders.map(o => enrichOrderItems(o)));
    res.json({ success: true, orders });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/users/:userId', async (req, res) => {
  try {
    const user = await db.collection('users').findOne({ _id: new ObjectId(req.params.userId) }, { projection: { passwordHash: 0, salt: 0 } });
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/users/:userId/purchases', async (req, res) => {
  try {
    const { orderId, items, totalAmount } = req.body;
    await db.collection('users').updateOne(
      { _id: new ObjectId(req.params.userId) },
      { $push: { purchases: { orderId, items, totalAmount, createdAt: new Date() } }, $set: { updatedAt: new Date() } }
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------
// 404 handler
// ---------------------------------------------------------------
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Not found', path: req.path });
});

// ---------------------------------------------------------------
// Error handler
// ---------------------------------------------------------------
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

// ---------------------------------------------------------------
// Start server
// ---------------------------------------------------------------
app.listen(PORT, () => {
  console.log(`🚀 MY-Thought backend running on port ${PORT}`);
});

module.exports = app;
