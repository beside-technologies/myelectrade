import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifySvixSignature(input: {
  rawBody: string;
  svixId: string;
  svixTimestamp: string;
  svixSignature: string;
  secret: string;
}): Promise<boolean> {
  const tsSeconds = Number(input.svixTimestamp);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsSeconds) || Math.abs(nowSeconds - tsSeconds) > 300) {
    return false;
  }

  const cleanSecret = input.secret.startsWith('whsec_') ? input.secret.slice(6) : input.secret;
  const secretBytes = Uint8Array.from(atob(cleanSecret), (c) => c.charCodeAt(0));
  const signedContent = `${input.svixId}.${input.svixTimestamp}.${input.rawBody}`;
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signedContent));
  const expectedB64 = btoa(String.fromCharCode(...new Uint8Array(sigBuf)));

  const candidates = input.svixSignature
    .split(' ')
    .map((part) => part.split(',')[1])
    .filter(Boolean);

  return candidates.some((sig) => timingSafeEqual(sig, expectedB64));
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  try {
    const webhookSecret = Deno.env.get('RESEND_WEBHOOK_SECRET') ?? '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!webhookSecret || !supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ error: 'Webhook not configured' }), { status: 500 });
    }

    const rawBody = await req.text();
    const svixId = req.headers.get('svix-id') ?? '';
    const svixTimestamp = req.headers.get('svix-timestamp') ?? '';
    const svixSignature = req.headers.get('svix-signature') ?? '';

    if (!svixId || !svixTimestamp || !svixSignature) {
      return new Response(JSON.stringify({ error: 'Missing Svix signature headers' }), { status: 401 });
    }

    const valid = await verifySvixSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature,
      secret: webhookSecret,
    });
    if (!valid) {
      return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), { status: 401 });
    }

    const payload = JSON.parse(rawBody) as { type?: string; data?: { email_id?: string } };
    const eventType = payload.type ?? '';
    const messageId = payload.data?.email_id ?? '';
    if (!messageId) return new Response(JSON.stringify({ ok: true }), { status: 200 });

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: rec } = await admin
      .from('campaign_recipients')
      .select('id, campaign_id, user_id, open_count, click_count')
      .eq('resend_message_id', messageId)
      .maybeSingle();

    if (!rec) return new Response(JSON.stringify({ ok: true }), { status: 200 });

    const nowIso = new Date().toISOString();
    if (eventType === 'email.delivered') {
      await admin
        .from('campaign_recipients')
        .update({ status: 'delivered', delivered_at: nowIso })
        .eq('id', rec.id);
    } else if (eventType === 'email.opened') {
      const firstOpen = (rec.open_count ?? 0) === 0;
      await admin
        .from('campaign_recipients')
        .update({
          open_count: (rec.open_count ?? 0) + 1,
          opened_at: firstOpen ? nowIso : undefined,
        })
        .eq('id', rec.id);

      await admin
        .from('profiles')
        .update({ last_campaign_id: rec.campaign_id })
        .eq('id', rec.user_id);

      if (firstOpen) {
        const { data: camp } = await admin
          .from('marketing_campaigns')
          .select('opened_count')
          .eq('id', rec.campaign_id)
          .maybeSingle();
        await admin
          .from('marketing_campaigns')
          .update({ opened_count: Number(camp?.opened_count ?? 0) + 1 })
          .eq('id', rec.campaign_id);
      }
    } else if (eventType === 'email.clicked') {
      const firstClick = (rec.click_count ?? 0) === 0;
      await admin
        .from('campaign_recipients')
        .update({
          click_count: (rec.click_count ?? 0) + 1,
          clicked_at: firstClick ? nowIso : undefined,
        })
        .eq('id', rec.id);

      await admin
        .from('profiles')
        .update({ last_campaign_id: rec.campaign_id })
        .eq('id', rec.user_id);

      if (firstClick) {
        const { data: camp } = await admin
          .from('marketing_campaigns')
          .select('clicked_count')
          .eq('id', rec.campaign_id)
          .maybeSingle();
        await admin
          .from('marketing_campaigns')
          .update({ clicked_count: Number(camp?.clicked_count ?? 0) + 1 })
          .eq('id', rec.campaign_id);
      }
    } else if (eventType === 'email.bounced' || eventType === 'email.complained') {
      await admin.from('campaign_recipients').update({ status: 'bounced' }).eq('id', rec.id);
      await admin
        .from('profiles')
        .update({ marketing_opt_in: false, marketing_bounced: true, marketing_unsubscribed_at: nowIso })
        .eq('id', rec.user_id);

      const { data: camp } = await admin
        .from('marketing_campaigns')
        .select('bounced_count')
        .eq('id', rec.campaign_id)
        .maybeSingle();
      await admin
        .from('marketing_campaigns')
        .update({ bounced_count: Number(camp?.bounced_count ?? 0) + 1 })
        .eq('id', rec.campaign_id);
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Webhook error' }),
      { status: 500 }
    );
  }
});
