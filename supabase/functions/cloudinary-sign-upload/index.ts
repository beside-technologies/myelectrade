// Supabase Edge Function: cloudinary-sign-upload (Self-Contained Single File)
// Issues short-lived signed upload parameters for MyElectrade media (photos, PDFs, 50 MB videos).
// CLOUDINARY_API_SECRET stays strictly server-side in Supabase Edge Function secrets.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

type UploadPurpose =
  | 'product_media'
  | 'payment_proof'
  | 'packing_evidence'
  | 'warranty_evidence'
  | 'kyb_document'
  | 'invoice_pdf'
  | 'receipt_pdf'
  | 'diagnostic_report'
  | 'chat_attachment';

type CloudinaryResourceType = 'image' | 'raw' | 'video';
type CloudinaryDeliveryType = 'upload' | 'authenticated';

interface PurposePolicy {
  maxBytes: number;
  videoMaxBytes?: number;
  deliveryType: CloudinaryDeliveryType;
  allowedMimeTypes: readonly string[];
  allowedFormats: readonly string[];
  requiredStaffPermission?: string;
}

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

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const DOC_MIMES = ['application/pdf'] as const;
const SPREADSHEET_MIMES = [
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;
const VIDEO_MIMES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;

const UPLOAD_PURPOSE_POLICIES: Record<UploadPurpose, PurposePolicy> = {
  product_media: {
    maxBytes: 2 * 1024 * 1024,
    videoMaxBytes: 50 * 1024 * 1024,
    deliveryType: 'upload',
    allowedMimeTypes: [...IMAGE_MIMES, ...VIDEO_MIMES],
    allowedFormats: ['webp', 'jpg', 'jpeg', 'png', 'mp4', 'mov', 'webm'],
    requiredStaffPermission: 'catalog:product:write',
  },
  payment_proof: {
    maxBytes: 10 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
  },
  packing_evidence: {
    maxBytes: 15 * 1024 * 1024,
    videoMaxBytes: 50 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...IMAGE_MIMES, ...VIDEO_MIMES],
    allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'webm'],
    requiredStaffPermission: 'wms:order:pick_pack',
  },
  warranty_evidence: {
    maxBytes: 15 * 1024 * 1024,
    videoMaxBytes: 50 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...IMAGE_MIMES, ...VIDEO_MIMES],
    allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'webm'],
  },
  kyb_document: {
    maxBytes: 10 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
  },
  invoice_pdf: {
    maxBytes: 10 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...DOC_MIMES],
    allowedFormats: ['pdf'],
    requiredStaffPermission: 'finance:payment:confirm',
  },
  receipt_pdf: {
    maxBytes: 10 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...DOC_MIMES],
    allowedFormats: ['pdf'],
    requiredStaffPermission: 'finance:payment:confirm',
  },
  diagnostic_report: {
    maxBytes: 5 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES],
    allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'pdf'],
    requiredStaffPermission: 'wms:grn:write',
  },
  chat_attachment: {
    maxBytes: 10 * 1024 * 1024,
    videoMaxBytes: 50 * 1024 * 1024,
    deliveryType: 'authenticated',
    allowedMimeTypes: [...IMAGE_MIMES, ...DOC_MIMES, ...SPREADSHEET_MIMES, ...VIDEO_MIMES],
    allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'pdf', 'csv', 'xls', 'xlsx', 'mp4', 'mov', 'webm'],
  },
};

function normalizeUploadMimeType(filename: string, rawMimeType: string): string {
  const cleanMime = (rawMimeType ?? '').trim().toLowerCase();
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'webp' && (!cleanMime || cleanMime === 'application/octet-stream')) return 'image/webp';
  if (ext === 'csv' && (!cleanMime || cleanMime === 'text/plain' || cleanMime === 'application/octet-stream')) return 'text/csv';
  if (ext === 'xlsx' && (!cleanMime || cleanMime === 'application/octet-stream')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (ext === 'xls' && (!cleanMime || cleanMime === 'application/octet-stream')) {
    return 'application/vnd.ms-excel';
  }
  if (ext === 'mp4' && (!cleanMime || cleanMime === 'application/octet-stream')) return 'video/mp4';
  if (ext === 'mov' && (!cleanMime || cleanMime === 'application/octet-stream')) return 'video/quicktime';
  if (ext === 'webm' && (!cleanMime || cleanMime === 'application/octet-stream')) return 'video/webm';
  return cleanMime;
}

function resolveCloudinaryResourceType(mimeType: string): CloudinaryResourceType {
  if (mimeType.startsWith('video/')) return 'video';
  if (
    mimeType === 'application/pdf' ||
    (SPREADSHEET_MIMES as readonly string[]).includes(mimeType)
  ) {
    return 'raw';
  }
  return 'image';
}

function validateUploadRequest(input: {
  purpose: UploadPurpose;
  mimeType: string;
  byteSize: number;
  filename: string;
}):
  | {
      ok: true;
      resourceType: CloudinaryResourceType;
      policy: PurposePolicy;
      maxBytes: number;
    }
  | { ok: false; error: string } {
  const policy = UPLOAD_PURPOSE_POLICIES[input.purpose];
  if (!policy) return { ok: false, error: 'Unsupported upload purpose' };
  if (!Number.isInteger(input.byteSize) || input.byteSize <= 0) {
    return { ok: false, error: 'File size must be a positive integer' };
  }

  const effectiveMime = normalizeUploadMimeType(input.filename, input.mimeType);
  if (!policy.allowedMimeTypes.includes(effectiveMime)) {
    return {
      ok: false,
      error: `File type ${effectiveMime || 'unknown'} is not permitted for ${input.purpose}`,
    };
  }

  const ext = input.filename.split('.').pop()?.toLowerCase() ?? '';
  if (!ext || !policy.allowedFormats.includes(ext)) {
    return { ok: false, error: `File extension .${ext || 'unknown'} is not permitted` };
  }

  const resourceType = resolveCloudinaryResourceType(effectiveMime);
  const effectiveMaxBytes =
    resourceType === 'video' && policy.videoMaxBytes ? policy.videoMaxBytes : policy.maxBytes;

  if (input.byteSize > effectiveMaxBytes) {
    const maxMb = Math.round(effectiveMaxBytes / (1024 * 1024));
    return { ok: false, error: `File exceeds the ${maxMb} MB limit for ${input.purpose}` };
  }

  return { ok: true, resourceType, policy, maxBytes: effectiveMaxBytes };
}

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function signCloudinaryParams(
  params: Record<string, string | number | boolean | undefined>,
  apiSecret: string
): Promise<string> {
  if (!apiSecret) throw new Error('Missing CLOUDINARY_API_SECRET');
  const toSign = Object.keys(params)
    .filter((key) => {
      const value = params[key];
      return value !== undefined && value !== null && String(value).length > 0;
    })
    .sort()
    .map((key) => `${key}=${String(params[key])}`)
    .join('&');
  return sha1Hex(`${toSign}${apiSecret}`);
}

async function createSignedUploadPayload(opts: {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  purpose: UploadPurpose;
  recordId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
}) {
  const validation = validateUploadRequest({
    purpose: opts.purpose,
    mimeType: opts.mimeType,
    byteSize: opts.byteSize,
    filename: opts.filename,
  });
  if (!validation.ok) throw new Error(validation.error);

  const timestamp = Math.floor(Date.now() / 1000);
  const safeRecordId = opts.recordId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeRecordId) throw new Error('Invalid record identifier');

  const ext = opts.filename.split('.').pop()?.toLowerCase() ?? 'bin';
  const token = crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '');
  const folder = `myelectrade/${opts.purpose}/${safeRecordId}`;
  const publicId = validation.resourceType === 'raw' ? `${token}.${ext}` : token;

  const allowedFormats =
    validation.resourceType === 'raw'
      ? ''
      : validation.policy.allowedFormats
          .filter((fmt) =>
            validation.resourceType === 'video'
              ? ['mp4', 'mov', 'webm'].includes(fmt)
              : ['jpg', 'jpeg', 'png', 'webp'].includes(fmt)
          )
          .join(',');

  const deliveryType = validation.policy.deliveryType;
  const signature = await signCloudinaryParams(
    {
      allowed_formats: allowedFormats || undefined,
      folder,
      public_id: publicId,
      timestamp,
      type: deliveryType === 'authenticated' ? 'authenticated' : undefined,
    },
    opts.apiSecret
  );

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${opts.cloudName}/${validation.resourceType}/upload`,
    cloudName: opts.cloudName,
    apiKey: opts.apiKey,
    timestamp,
    signature,
    folder,
    publicId,
    resourceType: validation.resourceType,
    type: deliveryType,
    allowedFormats,
    maxBytes: validation.maxBytes,
  };
}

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
