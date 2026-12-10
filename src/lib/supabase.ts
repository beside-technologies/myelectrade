import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Strict 2-key frontend allowlist. Never place service_role, Cloudinary, Resend, or Turnstile secrets here.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_URL.startsWith('https://') &&
      SUPABASE_PUBLISHABLE_KEY &&
      SUPABASE_PUBLISHABLE_KEY.length > 20
  );
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL!, SUPABASE_PUBLISHABLE_KEY!, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
      // Zero idle Realtime WebSockets on storefront to protect Supabase Free 200 concurrent limit
      realtime: {
        params: { eventsPerSecond: 2 },
      },
    });
  }
  return cachedClient;
}
