import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:5173',
  'https://myelectrade.com',
  'https://www.myelectrade.com',
];

function buildCorsHeaders(
  requestOrigin: string | null,
  allowedOriginsEnv?: string
): Record<string, string> {
  const allowedList = (allowedOriginsEnv ?? DEFAULT_ALLOWED_ORIGINS.join(','))
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const origin =
    requestOrigin && allowedList.includes(requestOrigin)
      ? requestOrigin
      : allowedList[0] ?? 'https://myelectrade.com';

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

interface BroadcastRequest {
  campaignId: string;
  mode: 'test' | 'broadcast';
  testEmail?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMarketingHtml(input: {
  recipientName: string;
  subject: string;
  previewText: string;
  bodyText: string;
  ctaLabel: string;
  ctaUrl: string;
  unsubscribeUrl: string;
}): string {
  return `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1.0" /></head>
  <body style="margin:0;padding:0;background-color:#F4F6F8;font-family:Inter,Arial,Helvetica,sans-serif;color:#111318;">
    <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.previewText)}</span>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#F4F6F8;padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" cellpadding="0" cellspacing="0" width="600" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:10px;overflow:hidden;border:1px solid #E2E8F0;">
            <tr><td style="height:4px;background-color:#059669;font-size:0;line-height:4px;">&nbsp;</td></tr>
            <tr>
              <td style="padding:24px 36px 18px;border-bottom:1px solid #E2E8F0;background-color:#FFFFFF;">
                <img
                  src="https://res.cloudinary.com/s5rgdbp1/image/upload/f_png,h_108,q_auto/v1796838512/myelectrade_logo_light_transparent.png"
                  alt="MyElectrade"
                  width="172"
                  height="34"
                  style="display:block;height:34px;width:auto;border:0;"
                />
                <div style="margin-top:6px;font-size:12px;color:#475569;">Direct Wholesale Consumer Electronics Supply</div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px 36px;">
                <p style="margin:0 0 12px 0;font-size:13px;color:#475569;">Hello ${escapeHtml(input.recipientName)},</p>
                <h1 style="margin:0 0 14px 0;font-size:21px;font-weight:700;line-height:1.25;color:#111318;">${escapeHtml(input.subject)}</h1>
                <p style="margin:0 0 24px 0;font-size:14px;line-height:1.68;color:#334155;white-space:pre-line;">${escapeHtml(input.bodyText)}</p>
                <a href="${escapeHtml(input.ctaUrl)}" style="display:inline-block;background-color:#059669;color:#FFFFFF;text-decoration:none;font-size:13px;font-weight:700;padding:12px 24px;border-radius:8px;">
                  ${escapeHtml(input.ctaLabel)}
                </a>
              </td>
            </tr>
            <tr>
              <td style="background-color:#111318;padding:22px 36px;text-align:center;color:#94A3B8;font-size:11px;line-height:1.6;">
                <p style="margin:0 0 4px 0;color:#F8FAFC;font-weight:700;">MyElectrade Wholesale Supply</p>
                <p style="margin:0;">Manage email preferences inside your <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#10B981;text-decoration:underline;">Account Settings</a>.</p>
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
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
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
    const fromEmail = Deno.env.get('RESEND_FROM_EMAIL') ?? 'MyElectrade <updates@mail.myelectrade.com>';
    const appOrigin = (Deno.env.get('APP_PUBLIC_URL') ?? 'https://myelectrade.com').replace(/\/+$/, '');

    if (!supabaseUrl || !supabaseAnonKey || !serviceKey) {
      return new Response(JSON.stringify({ error: 'Broadcast service not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: authData, error: authErr } = await callerClient.auth.getUser();
    if (authErr || !authData.user) {
      return new Response(JSON.stringify({ error: 'Invalid session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceKey);

    // Verify caller holds owner or crm:marketing:manage
    const { data: staffRow } = await adminClient
      .from('staff')
      .select('id, is_active, staff_roles(role_code)')
      .eq('user_id', authData.user.id)
      .eq('is_active', true)
      .maybeSingle();

    const roleCodes = (
      (staffRow as { staff_roles?: Array<{ role_code: string }> } | null)?.staff_roles ?? []
    ).map((r) => r.role_code);

    let allowed = roleCodes.includes('owner');
    if (!allowed && roleCodes.length > 0) {
      const { data: permMatch } = await adminClient
        .from('role_permissions')
        .select('permission_code')
        .in('role_code', roleCodes)
        .eq('permission_code', 'crm:marketing:manage')
        .limit(1)
        .maybeSingle();
      allowed = Boolean(permMatch);
    }

    if (!allowed) {
      return new Response(JSON.stringify({ error: 'FORBIDDEN: crm:marketing:manage required' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as BroadcastRequest;
    const { data: campaign, error: campErr } = await adminClient
      .from('marketing_campaigns')
      .select('*')
      .eq('id', body.campaignId)
      .maybeSingle();

    if (campErr || !campaign) {
      return new Response(JSON.stringify({ error: 'Campaign not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const safePath = String(campaign.cta_path || '/catalog').startsWith('/')
      ? String(campaign.cta_path || '/catalog')
      : '/catalog';
    const ctaUrl = `${appOrigin}${safePath}${safePath.includes('?') ? '&' : '?'}campaign=${campaign.id}`;
    const unsubscribeUrl = `${appOrigin}/app/account`;

    // TEST MODE: send single preview email to caller or chosen test address
    if (body.mode === 'test') {
      const targetEmail = (body.testEmail || authData.user.email || '').trim();
      if (!targetEmail || !resendKey) {
        return new Response(
          JSON.stringify({ sent: false, error: resendKey ? 'Missing test email' : 'Mail relay not configured' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const html = renderMarketingHtml({
        recipientName: 'Preview Recipient',
        subject: `[TEST] ${campaign.subject}`,
        previewText: campaign.preview_text || campaign.subject,
        bodyText: campaign.body_text,
        ctaLabel: campaign.cta_label || 'View Live Stock',
        ctaUrl,
        unsubscribeUrl,
      });

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [targetEmail],
          subject: `[TEST] ${campaign.subject}`,
          html,
        }),
      });

      if (!res.ok) {
        return new Response(JSON.stringify({ sent: false, error: await res.text() }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      return new Response(JSON.stringify({ sent: true, mode: 'test', to: targetEmail }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // BROADCAST MODE: resolve target segment recipients cleanly
    if (campaign.status !== 'draft') {
      return new Response(JSON.stringify({ error: 'Only draft campaigns can be broadcast' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: profiles } = await adminClient
      .from('profiles')
      .select('id, email, full_name, account_type, marketing_opt_in, marketing_bounced, organizations!owner_user_id(kyb_status)')
      .eq('marketing_opt_in', true)
      .eq('marketing_bounced', false)
      .limit(500);

    const { data: orders } = await adminClient
      .from('orders')
      .select('buyer_user_id, paid_kobo, created_at, status')
      .in('status', ['paid', 'partially_fulfilled', 'fulfilled']);

    const { data: waitlists } = await adminClient
      .from('stock_demand_requests')
      .select('user_id')
      .eq('status', 'open');

    const spendByBuyer = new Map<string, number>();
    const lastOrderMsByBuyer = new Map<string, number>();
    for (const o of orders ?? []) {
      const uid = String(o.buyer_user_id);
      spendByBuyer.set(uid, (spendByBuyer.get(uid) ?? 0) + Number(o.paid_kobo || 0));
      const t = new Date(String(o.created_at)).getTime();
      if (t > (lastOrderMsByBuyer.get(uid) ?? 0)) lastOrderMsByBuyer.set(uid, t);
    }
    const waitlistBuyers = new Set((waitlists ?? []).map((w: { user_id: string | null }) => w.user_id).filter(Boolean));
    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;

    const recipients = (profiles ?? []).filter((p: Record<string, unknown>) => {
      const uid = String(p.id);
      const seg = String(campaign.target_segment);
      const orgs = (p.organizations as Array<{ kyb_status: string }> | null) ?? [];
      const isVerified = orgs.some((o) => o.kyb_status === 'verified');
      const spend = spendByBuyer.get(uid) ?? 0;
      const lastMs = lastOrderMsByBuyer.get(uid) ?? 0;

      if (seg === 'all_subscribed') return true;
      if (seg === 'verified_resellers') return isVerified;
      if (seg === 'vip_buyers') return spend >= 500_000_000; // NGN 5,000,000+ paid LTV
      if (seg === 'dormant_30d') return lastMs > 0 && lastMs < thirtyDaysAgoMs;
      if (seg === 'restock_waitlist') return waitlistBuyers.has(uid);
      if (seg === 'account_dealer') return p.account_type === 'dealer';
      if (seg === 'account_corporate') return p.account_type === 'corporate';
      if (seg === 'account_individual') return p.account_type === 'individual';
      return false;
    });

    await adminClient
      .from('marketing_campaigns')
      .update({ status: 'sending', recipient_count: recipients.length, updated_at: new Date().toISOString() })
      .eq('id', campaign.id);

    let sentCount = 0;
    for (const rec of recipients) {
      const uid = String(rec.id);
      const email = String(rec.email);
      let resendId: string | null = null;
      let status: 'sent' | 'failed' = 'sent';

      if (resendKey && email) {
        const html = renderMarketingHtml({
          recipientName: String(rec.full_name || 'Valued Partner'),
          subject: String(campaign.subject),
          previewText: String(campaign.preview_text || campaign.subject),
          bodyText: String(campaign.body_text),
          ctaLabel: String(campaign.cta_label || 'View Live Stock'),
          ctaUrl,
          unsubscribeUrl,
        });

        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: fromEmail,
            to: [email],
            subject: String(campaign.subject),
            html,
          }),
        });
        if (r.ok) {
          const j = (await r.json()) as { id?: string };
          resendId = j.id ?? null;
          sentCount += 1;
        } else {
          status = 'failed';
        }
      }

      await adminClient.from('campaign_recipients').upsert(
        {
          campaign_id: campaign.id,
          user_id: uid,
          email,
          resend_message_id: resendId,
          status,
          sent_at: new Date().toISOString(),
        },
        { onConflict: 'campaign_id,user_id' }
      );

      if (campaign.send_in_app_alert) {
        await adminClient.from('notifications').insert({
          user_id: uid,
          category: 'stock_alert',
          title: String(campaign.subject),
          body: String(campaign.body_text).slice(0, 260),
          link_path: safePath,
        });
      }
    }

    await adminClient
      .from('marketing_campaigns')
      .update({
        status: 'sent',
        recipient_count: recipients.length,
        delivered_count: sentCount,
        sent_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', campaign.id);

    await adminClient.from('audit_log').insert({
      actor_user_id: authData.user.id,
      action: 'marketing_campaign_broadcast',
      entity_table: 'marketing_campaigns',
      entity_id: campaign.id,
      batch_count: recipients.length,
      reason: `Broadcast "${campaign.name}" to ${recipients.length} buyers (${campaign.target_segment})`,
      delta_json: { segment: campaign.target_segment, recipients: recipients.length, emails_sent: sentCount },
    });

    return new Response(
      JSON.stringify({ sent: true, recipients: recipients.length, emailsSent: sentCount }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Broadcast error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
