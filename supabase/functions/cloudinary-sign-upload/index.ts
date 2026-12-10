// Supabase Edge Function: cloudinary-sign-upload
// Issues short-lived signed upload parameters for MyElectrade media.
// CLOUDINARY_API_SECRET stays strictly server-side in Supabase Edge Function secrets.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import {
  createSignedUploadPayload,
  UPLOAD_PURPOSE_POLICIES,
  type UploadPurpose,
} from '../_shared/cloudinary.ts';
import { buildCorsHeaders } from '../_shared/cors.ts';

interface SignUploadBody {
  purpose: UploadPurpose;
  recordId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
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
      return new Response(JSON.stringify({ error: 'Media signing service is not configured' }), {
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

    const body = (await req.json()) as Partial<SignUploadBody>;
    if (
      !body.purpose ||
      !body.recordId ||
      !body.filename ||
      !body.mimeType ||
      typeof body.byteSize !== 'number'
    ) {
      return new Response(JSON.stringify({ error: 'Missing required upload fields' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const policy = UPLOAD_PURPOSE_POLICIES[body.purpose];
    if (!policy) {
      return new Response(JSON.stringify({ error: 'Unsupported upload purpose' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (policy.requiredStaffPermission) {
      const { data: staffRow } = await supabase
        .from('staff')
        .select('id, is_active, staff_roles(role_code)')
        .eq('user_id', authData.user.id)
        .eq('is_active', true)
        .maybeSingle();

      const roleCodes = (
        (staffRow as { staff_roles?: Array<{ role_code: string }> } | null)?.staff_roles ?? []
      ).map((r) => r.role_code);

      if (!staffRow || roleCodes.length === 0) {
        return new Response(JSON.stringify({ error: 'Active staff role required' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }

      if (!roleCodes.includes('owner')) {
        const { data: permMatch } = await supabase
          .from('role_permissions')
          .select('permission_code')
          .in('role_code', roleCodes)
          .eq('permission_code', policy.requiredStaffPermission)
          .limit(1)
          .maybeSingle();

        if (!permMatch) {
          return new Response(
            JSON.stringify({ error: `Missing permission ${policy.requiredStaffPermission}` }),
            {
              status: 403,
              headers: { ...corsHeaders, 'Content-Type': 'application/json' },
            }
          );
        }
      }
    }

    // Verify caller has RLS visibility on parent record before signing
    if (body.purpose === 'kyb_document') {
      const { data } = await supabase.from('organizations').select('id').eq('id', body.recordId).maybeSingle();
      if (!data) {
        return new Response(JSON.stringify({ error: 'Organization not accessible' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } else if (body.purpose === 'payment_proof' || body.purpose === 'invoice_pdf' || body.purpose === 'receipt_pdf') {
      const { data } = await supabase.from('orders').select('id').eq('id', body.recordId).maybeSingle();
      if (!data) {
        return new Response(JSON.stringify({ error: 'Order not accessible' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } else if (body.purpose === 'packing_evidence') {
      const { data } = await supabase.from('shipments').select('id').eq('id', body.recordId).maybeSingle();
      if (!data) {
        return new Response(JSON.stringify({ error: 'Shipment not accessible' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } else if (body.purpose === 'warranty_evidence') {
      const { data } = await supabase.from('orders').select('id').eq('id', body.recordId).maybeSingle();
      if (!data) {
        return new Response(JSON.stringify({ error: 'Order not accessible for warranty evidence' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } else if (body.purpose === 'product_media') {
      const { data } = await supabase.from('products').select('id').eq('id', body.recordId).maybeSingle();
      if (!data) {
        return new Response(JSON.stringify({ error: 'Product not accessible' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } else if (body.purpose === 'chat_attachment') {
      const { data } = await supabase.from('support_threads').select('id').eq('id', body.recordId).maybeSingle();
      if (!data) {
        return new Response(JSON.stringify({ error: 'Support thread not accessible' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const signed = await createSignedUploadPayload({
      cloudName,
      apiKey,
      apiSecret,
      purpose: body.purpose,
      recordId: body.recordId,
      filename: body.filename,
      mimeType: body.mimeType,
      byteSize: body.byteSize,
    });

    return new Response(JSON.stringify(signed), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to sign upload';
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
