// Supabase Edge Function: verify-device
// Public Turnstile-protected, IP rate-limited device authenticity lookup (returns zero buyer PII).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { buildCorsHeaders } from '../_shared/cors.ts';
import { verifyTurnstileToken } from '../_shared/turnstile.ts';

const IP_WINDOW_MS = 60 * 60 * 1000;
const MAX_LOOKUPS_PER_HOUR = 10;
const ipHits = new Map<string, { count: number; resetAt: number }>();

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipHits.set(ip, { count: 1, resetAt: now + IP_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_LOOKUPS_PER_HOUR) {
    return false;
  }
  entry.count += 1;
  return true;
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
    const clientIp =
      req.headers.get('cf-connecting-ip') ??
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      'unknown';

    if (!checkIpRateLimit(clientIp)) {
      return new Response(
        JSON.stringify({ error: 'Rate limit reached (max 10 authenticity lookups per hour).' }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = (await req.json()) as { identifier?: string; turnstileToken?: string };
    const cleanId = (body.identifier ?? '').trim().toUpperCase();

    if (cleanId.length < 8 || cleanId.length > 32 || !/^[A-Z0-9-]+$/.test(cleanId)) {
      return new Response(
        JSON.stringify({ error: 'Enter a valid 15-digit IMEI or full device serial number.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const turnstileSecret = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
    if (turnstileSecret) {
      const check = await verifyTurnstileToken({
        token: body.turnstileToken ?? '',
        secretKey: turnstileSecret,
        remoteIp: clientIp,
      });
      if (!check.success) {
        return new Response(
          JSON.stringify({ error: 'Human verification failed. Please retry the security check.' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ error: 'Verification service not configured.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data, error } = await admin.rpc('verify_public_device', { p_identifier: cleanId });

    if (error) {
      return new Response(JSON.stringify({ error: 'Unable to verify identifier right now.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Malformed verification request.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
