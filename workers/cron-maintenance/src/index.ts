// Cloudflare Scheduled Worker: releases expired 60-minute soft stock holds
// and keeps the Supabase Free database active past the 7-day inactivity threshold.

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY Worker secrets');
    }

    const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/release_expired_stock_holds`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });

    if (!response.ok) {
      const text = await response.text();
      console.error(JSON.stringify({ event: 'hold_cleanup_failed', status: response.status, detail: text }));
      throw new Error(`Hold cleanup RPC failed (${response.status}): ${text}`);
    }

    const result = await response.json().catch(() => ({}));
    console.log(JSON.stringify({ event: 'hold_cleanup_ok', result }));
  },
};
