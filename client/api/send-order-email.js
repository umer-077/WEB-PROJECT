/**
 * Branded Order Confirmation & Google Maps Review Email Endpoint
 * POST /api/send-order-email
 *
 * Delivery priority:
 *  1. Resend API (`RESEND_API_KEY`, optional `EMAIL_FROM`)
 *  2. Brevo SMTP API (`BREVO_API_KEY`, optional `EMAIL_FROM`)
 *  3. Graceful Preview Mode (returns branded HTML so checkout never breaks & demos can preview the email live)
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX = 15;
const rateBuckets = new Map();

const DEFAULT_GOOGLE_REVIEW_URL =
  'https://www.google.com/maps/search/?api=1&query=Brew+House+Cafe+MM+Alam+Road+Gulberg+III+Lahore';

function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return String(req?.socket?.remoteAddress || 'unknown');
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now - entry.firstAt > RATE_WINDOW_MS) {
    if (rateBuckets.size >= 500) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest) rateBuckets.delete(oldest);
    }
    rateBuckets.set(ip, { count: 1, firstAt: now });
    return true;
  }
  if (entry.count >= RATE_MAX) return false;
  entry.count += 1;
  return true;
}

function escHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPkr(amount) {
  const n = Math.round(Number(amount) || 0);
  return `Rs ${n.toLocaleString('en-PK')}`;
}

function buildOrderConfirmationHtml({
  customerName,
  orderNumber,
  tableNumber,
  items,
  subtotal,
  tax,
  total,
  paymentMethod,
  orderUrl,
  googleReviewUrl,
}) {
  const safeName = escHtml(customerName || 'Guest');
  const safeOrderNum = escHtml(orderNumber || 'BH-ORDER');
  const safeTable = tableNumber ? `Table #${String(tableNumber).padStart(2, '0')}` : 'Brew House Cafe';
  const safePay = escHtml(
    String(paymentMethod || 'Counter').toLowerCase() === 'counter'
      ? 'Cash at Counter (16% PRA GST)'
      : String(paymentMethod || '').toLowerCase() === 'raast'
        ? 'Raast / Digital QR (5% PRA GST)'
        : 'Card (5% PRA GST)'
  );
  const safeOrderUrl = escHtml(orderUrl || 'https://brew-house-cafe-sigma.vercel.app');
  const safeReviewUrl = escHtml(googleReviewUrl || DEFAULT_GOOGLE_REVIEW_URL);

  const itemRows = (Array.isArray(items) ? items : []).slice(0, 30).map((item) => {
    const qty = Math.max(1, Number(item?.quantity) || 1);
    const unit = Number(item?.unitPrice ?? item?.price ?? 0);
    const lineTotal = Number(item?.lineTotal) || unit * qty;
    const opts = item?.options || {};
    const mod = item?.modifier && item.modifier !== 'Standard'
      ? item.modifier
      : [opts.size, opts.milk && opts.milk !== 'Regular' && `${opts.milk} milk`, opts.extraShot && '+1 shot', opts.syrup && opts.syrup !== 'None' && opts.syrup, opts.addOn && opts.addOn !== 'None' && opts.addOn]
        .filter(Boolean)
        .join(' · ');

    return `
      <tr>
        <td style="padding:10px 0;border-bottom:1px dashed #E2D5C5;color:#2C1810;font-size:14px;">
          <strong>${qty}× ${escHtml(item?.name || 'Menu Item')}</strong>
          ${mod ? `<div style="font-size:12px;color:#6E5245;margin-top:2px;">${escHtml(mod)}</div>` : ''}
        </td>
        <td align="right" style="padding:10px 0;border-bottom:1px dashed #E2D5C5;color:#2C1810;font-size:14px;font-weight:700;white-space:nowrap;">
          ${formatPkr(lineTotal)}
        </td>
      </tr>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#FBF4E8;font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#2C1810;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FBF4E8;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFDF9;border:2px solid #3B2117;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="background:#B83A2E;padding:22px 24px;text-align:center;color:#FBF4E8;">
              <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;font-weight:700;opacity:0.9;">Brew House Cafe · Gulberg III, Lahore</div>
              <h1 style="margin:6px 0 4px;font-size:24px;line-height:1.2;color:#FFFFFF;">Your Order Is Placed!</h1>
              <div style="font-size:13px;color:#FDE8E5;">Order <strong>${safeOrderNum}</strong> · ${safeTable}</div>
            </td>
          </tr>

          <tr>
            <td style="padding:22px 24px;">
              <p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#2C1810;">
                Salam <strong>${safeName}</strong>, thank you for ordering with <strong>Brew House Cafe</strong>! Our baristas have received your ticket and are preparing your order fresh.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:12px 0 16px;">
                ${itemRows}
                <tr>
                  <td style="padding:10px 0 4px;font-size:13px;color:#6E5245;">Subtotal</td>
                  <td align="right" style="padding:10px 0 4px;font-size:13px;color:#2C1810;font-weight:600;">${formatPkr(subtotal)}</td>
                </tr>
                <tr>
                  <td style="padding:3px 0;font-size:13px;color:#6E5245;">PRA GST (${safePay})</td>
                  <td align="right" style="padding:3px 0;font-size:13px;color:#2C1810;font-weight:600;">${formatPkr(tax)}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0 0;font-size:16px;font-weight:800;color:#2C1810;border-top:2px solid #3B2117;">Total</td>
                  <td align="right" style="padding:8px 0 0;font-size:16px;font-weight:800;color:#B83A2E;border-top:2px solid #3B2117;">${formatPkr(total)}</td>
                </tr>
              </table>

              <div style="text-align:center;margin:20px 0;">
                <a href="${safeOrderUrl}" style="display:inline-block;padding:12px 24px;background:#3B2117;color:#FBF4E8;text-decoration:none;border-radius:999px;font-weight:700;font-size:14px;">
                  Track Your Order Live →
                </a>
              </div>

              <div style="margin-top:22px;padding:18px;background:#FEF6E4;border:1.5px solid #D99B16;border-radius:14px;text-align:center;">
                <div style="font-size:18px;letter-spacing:2px;color:#D99B16;margin-bottom:4px;">★★★★★</div>
                <h2 style="margin:0 0 6px;font-size:16px;color:#2C1810;">Enjoying your cup at Brew House?</h2>
                <p style="margin:0 0 14px;font-size:13px;line-height:1.45;color:#5C4033;">
                  We&rsquo;d love to hear your thoughts! Leaving a quick review on Google Maps takes 15 seconds and helps our local Lahore café grow.
                </p>
                <a href="${safeReviewUrl}" style="display:inline-block;padding:11px 22px;background:#B83A2E;color:#FFFFFF;text-decoration:none;border-radius:999px;font-weight:700;font-size:13.5px;">
                  ★ Leave a Google Maps Review →
                </a>
              </div>
            </td>
          </tr>

          <tr>
            <td style="background:#3B2117;padding:14px 24px;text-align:center;font-size:11.5px;color:#D8C7B4;">
              Brew House Cafe · MM Alam Road, Gulberg III, Lahore · Open Daily 8:00 AM – 11:30 PM
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  if (!checkRateLimit(getClientIp(req))) {
    res.status(429).json({ ok: false, error: 'Too many email requests. Please wait a few minutes.' });
    return;
  }

  let body = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body || '{}');
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid JSON request body.' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }

  const to = String(body.to || body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(to)) {
    res.status(400).json({ ok: false, error: 'Please provide a valid email address.' });
    return;
  }

  const customerName = String(body.customerName || 'Guest').trim().slice(0, 80);
  const orderNumber = String(body.orderNumber || 'BH-ORDER').trim().slice(0, 32);
  const tableNumber = Number(body.tableNumber) || 0;
  const items = Array.isArray(body.items) ? body.items.slice(0, 30) : [];
  const subtotal = Number(body.subtotal) || 0;
  const tax = Number(body.tax) || 0;
  const total = Number(body.total) || subtotal + tax;
  const paymentMethod = String(body.paymentMethod || 'counter').trim();
  const origin = req.headers?.origin && /^https?:\/\//i.test(req.headers.origin)
    ? req.headers.origin
    : 'https://brew-house-cafe-sigma.vercel.app';
  const orderUrl = String(body.orderUrl || '').startsWith('http')
    ? body.orderUrl
    : `${origin}/order/${encodeURIComponent(String(body.orderId || ''))}`;
  const googleReviewUrl = String(process.env.GOOGLE_REVIEW_URL || body.googleReviewUrl || DEFAULT_GOOGLE_REVIEW_URL).trim();

  const subject = `Brew House Cafe — Order ${orderNumber} Confirmed!`;
  const html = buildOrderConfirmationHtml({
    customerName,
    orderNumber,
    tableNumber,
    items,
    subtotal,
    tax,
    total,
    paymentMethod,
    orderUrl,
    googleReviewUrl,
  });

  // Provider 1: Resend API
  const resendKey = String(process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    try {
      const fromAddress = String(process.env.EMAIL_FROM || 'Brew House Cafe <onboarding@resend.dev>').trim();
      const upstream = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [to],
          subject,
          html,
        }),
      });
      const data = await upstream.json().catch(() => ({}));
      if (upstream.ok) {
        res.status(200).json({
          ok: true,
          delivered: true,
          provider: 'resend',
          messageId: data?.id || null,
          to,
          subject,
          previewHtml: html,
        });
        return;
      }
      console.warn('[send-order-email] Resend returned error:', upstream.status, data);
    } catch (err) {
      console.warn('[send-order-email] Resend fetch failed:', err?.message || err);
    }
  }

  // Provider 2: Brevo Transactional Email API
  const brevoKey = String(process.env.BREVO_API_KEY || '').trim();
  if (brevoKey) {
    try {
      const senderEmail = String(process.env.EMAIL_FROM_ADDRESS || 'hello@brewhouse.pk').trim();
      const upstream = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'Brew House Cafe', email: senderEmail },
          to: [{ email: to, name: customerName }],
          subject,
          htmlContent: html,
        }),
      });
      const data = await upstream.json().catch(() => ({}));
      if (upstream.ok) {
        res.status(200).json({
          ok: true,
          delivered: true,
          provider: 'brevo',
          messageId: data?.messageId || null,
          to,
          subject,
          previewHtml: html,
        });
        return;
      }
      console.warn('[send-order-email] Brevo returned error:', upstream.status, data);
    } catch (err) {
      console.warn('[send-order-email] Brevo fetch failed:', err?.message || err);
    }
  }

  // Graceful preview mode when no external SMTP/Resend key is configured yet
  res.status(200).json({
    ok: true,
    delivered: false,
    provider: 'preview',
    to,
    subject,
    previewHtml: html,
    hint: 'Add RESEND_API_KEY or BREVO_API_KEY in Vercel Environment Variables to deliver real inbox emails.',
  });
}
