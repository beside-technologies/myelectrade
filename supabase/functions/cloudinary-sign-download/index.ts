// Supabase Edge Function: cloudinary-sign-download
// Enforces Postgres RLS visibility before returning a short-lived signed Cloudinary download URL.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  buildCloudinaryPrivateDownloadUrl,
  type CloudinaryResourceType,
} from '../_shared/cloudinary.ts';
import { buildCorsHeaders } from '../_shared/cors.ts';

type DownloadSourceTable =
  | 'payment_submissions'
  | 'packing_evidence'
  | 'warranty_claims'
  | 'kyb_submissions'
  | 'invoices'
  | 'receipts'
  | 'support_messages';

const ALLOWED_TABLES: readonly DownloadSourceTable[] = [
  'payment_submissions',
  'packing_evidence',
  'warranty_claims',
  'kyb_submissions',
  'invoices',
  'receipts',
  'support_messages',
];

interface SignDownloadBody {
  table: DownloadSourceTable;
  recordId: string;
  asAttachment?: boolean;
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
    const cloudName = Deno.env.get('CLOUDINARY_CLOUD_NAME') ?? '';
    const apiKey = Deno.env.get('CLOUDINARY_API_KEY') ?? '';
    const apiSecret = Deno.env.get('CLOUDINARY_API_SECRET') ?? '';

    if (!supabaseUrl || !supabaseAnonKey || !cloudName || !apiKey || !apiSecret) {
      return new Response(JSON.stringify({ error: 'Download signing service is not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });

    const { data: authData, error: authErr } = await supabase.auth.getUser();
    if (authErr || !authData.user) {
      return new Response(JSON.stringify({ error: 'Invalid or expired session' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as Partial<SignDownloadBody>;
    if (!body.table || !ALLOWED_TABLES.includes(body.table) || !body.recordId) {
      return new Response(JSON.stringify({ error: 'Invalid file lookup parameters' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const selectCols =
      body.table === 'invoices' || body.table === 'receipts'
        ? 'cloudinary_public_id, cloudinary_resource_type'
        : 'cloudinary_public_id, cloudinary_resource_type, original_filename';

    const { data } = await supabase
      .from(body.table)
      .select(selectCols)
      .eq('id', body.recordId)
      .maybeSingle();

    const row = data as {
      cloudinary_public_id?: string | null;
      cloudinary_resource_type?: CloudinaryResourceType | null;
      original_filename?: string | null;
    } | null;

    if (!row?.cloudinary_public_id) {
      return new Response(JSON.stringify({ error: 'File not found or not accessible' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const signed = await buildCloudinaryPrivateDownloadUrl({
      cloudName,
      apiKey,
      apiSecret,
      publicId: row.cloudinary_public_id,
      resourceType: row.cloudinary_resource_type ?? 'image',
      format: row.original_filename?.split('.').pop()?.toLowerCase(),
      attachment: Boolean(body.asAttachment),
      ttlSeconds: 300,
    });

    return new Response(JSON.stringify(signed), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to sign download URL';
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
