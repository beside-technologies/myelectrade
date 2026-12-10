// Supabase Edge Function: send-alert-email
// Sends MyElectrade-branded transactional alert emails via Resend API (strictly server-side).
// Restricted to active authenticated staff to prevent open-relay abuse.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { buildCorsHeaders } from '../_shared/cors.ts';

interface AlertEmailBody {
  recipientUserId: string;
  templateKey: 'kyb_reviewed' | 'payment_reviewed' | 'shipment_pin_ready' | 'warranty_updated' | 'support_message';
  subject: string;
  badgeLabel: string;
  heading: string;
  message: string;
  ctaLabel?: string;
  ctaPath?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderBrandedAlertHtml(input: {
  badgeLabel: string;
  heading: string;
  message: string;
  ctaLabel: string;
  ctaUrl: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(input.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F8FAFC;color:#111318;font-family:'Inter',Arial,Helvetica,sans-serif;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#F8FAFC;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0" width="600" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:10px;overflow:hidden;border:1px solid #E2E8F0;">
            <tr>
              <td style="height:4px;line-height:4px;font-size:0;background-color:#059669;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:26px 36px 20px 36px;border-bottom:1px solid #E2E8F0;background-color:#FFFFFF;">
                <img
                  src="https://res.cloudinary.com/s5rgdbp1/image/upload/f_png,h_108,q_auto/v1796838512/myelectrade_logo_light_transparent.png"
                  alt="MyElectrade"
                  width="178"
                  height="36"
                  style="display:block;height:36px;width:auto;border:0;"
                />
                <div style="margin-top:8px;font-size:12px;color:#475569;">
                  Direct Wholesale Consumer Electronics Supply, Lagos Central Hub
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:34px 36px;">
                <div style="display:inline-block;background-color:#ECFDF5;color:#065F46;border:1px solid #A7F3D0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;padding:4px 10px;border-radius:6px;margin-bottom:16px;">
                  ${escapeHtml(input.badgeLabel)}
                </div>
                <h1 style="margin:0 0 12px 0;font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;font-size:21px;font-weight:700;line-height:1.25;color:#111318;">
                  ${escapeHtml(input.heading)}
                </h1>
                <p style="margin:0 0 24px 0;font-size:14px;line-height:1.65;color:#475569;white-space:pre-line;">
                  ${escapeHtml(input.message)}
                </p>
                <a href="${escapeHtml(input.ctaUrl)}" style="display:inline-block;background-color:#111318;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;padding:12px 22px;border-radius:8px;">
                  ${escapeHtml(input.ctaLabel)}
                </a>
              </td>
            </tr>
            <tr>
              <td style="background-color:#111318;padding:24px 36px;text-align:center;color:#94A3B8;font-size:12px;line-height:1.6;">
                <p style="margin:0 0 4px 0;color:#F8FAFC;font-weight:700;">MyElectrade Direct Wholesale Electronics</p>
                <p style="margin:0;font-size:11px;color:#94A3B8;">You can also review this alert inside your Dealer Portal Notification Center.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req.headers.get('origin'), Deno.env.get('ALLOWED_ORIGINS'));

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Missing bearer token' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const resendKey = Deno.env.get('RESEND_API_KEY') ?? '';
    const fromEmail = Deno.env.get('RESEND_FROM_EMAIL') ?? 'MyElectrade <no-reply@mail.myelectrade.com>';
    const appOrigin = Deno.env.get('APP_PUBLIC_URL') ?? 'https://myelectrade.com';

    if (!supabaseUrl || !supabaseAnonKey || !serviceKey) {
      return new Response(JSON.stringify({ error: 'Alert service not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: authData, error: authErr } = await callerClient.auth.getUser();
    if (authErr || !authData.user) {
      return new Response(JSON.stringify({ error: 'Invalid or expired session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Only active staff can dispatch outbound transactional alert emails
    const { data: staffRow } = await callerClient
      .from('staff')
      .select('id, is_active')
      .eq('user_id', authData.user.id)
      .eq('is_active', true)
      .maybeSingle();

    if (!staffRow) {
      return new Response(JSON.stringify({ error: 'Active staff account required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as Partial<AlertEmailBody>;
    if (!body.recipientUserId || !body.templateKey || !body.subject || !body.heading || !body.message) {
      return new Response(JSON.stringify({ error: 'Missing required alert fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: targetProfile } = await admin
      .from('profiles')
      .select('email')
      .eq('id', body.recipientUserId)
      .maybeSingle();

    const recipientEmail = targetProfile?.email;
    if (!recipientEmail) {
      return new Response(JSON.stringify({ error: 'Recipient profile not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (!resendKey) {
      await admin.from('notification_logs').insert({
        user_id: body.recipientUserId,
        channel: 'email_resend',
        template_key: body.templateKey,
        recipient: recipientEmail,
        status: 'failed',
        error_detail: 'RESEND_API_KEY secret not set yet',
      });
      return new Response(JSON.stringify({ sent: false, reason: 'RESEND_API_KEY not configured' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const safePath = (body.ctaPath ?? '/app/notifications').startsWith('/')
      ? body.ctaPath ?? '/app/notifications'
      : '/app/notifications';

    const html = renderBrandedAlertHtml({
      badgeLabel: body.badgeLabel ?? 'Account Alert',
      heading: body.heading,
      message: body.message,
      ctaLabel: body.ctaLabel ?? 'Open Dealer Portal',
      ctaUrl: `${appOrigin.replace(/\/$/, '')}${safePath}`,
    });

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [recipientEmail],
        subject: body.subject,
        html,
      }),
    });

    const resendJson = (await resendRes.json()) as { id?: string; message?: string };
    const sent = resendRes.ok;

    await admin.from('notification_logs').insert({
      user_id: body.recipientUserId,
      channel: 'email_resend',
      template_key: body.templateKey,
      recipient: recipientEmail,
      status: sent ? 'sent' : 'failed',
      provider_message_id: resendJson.id ?? null,
      error_detail: sent ? null : resendJson.message ?? `HTTP ${resendRes.status}`,
    });

    return new Response(JSON.stringify({ sent, id: resendJson.id ?? null }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to send alert email';
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
