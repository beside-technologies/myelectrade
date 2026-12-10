import { getSupabaseClient } from './supabase.ts';

export type ClientUploadPurpose =
  | 'product_media'
  | 'payment_proof'
  | 'packing_evidence'
  | 'warranty_evidence'
  | 'kyb_document'
  | 'invoice_pdf'
  | 'receipt_pdf'
  | 'diagnostic_report'
  | 'chat_attachment';

// Browser-side WebP compression (~100 KB target) to preserve Cloudinary Free 25 credits/month
export async function compressImageToWebP(
  file: File,
  opts: { maxDimension?: number; quality?: number } = {}
): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/webp') {
    return file;
  }

  const maxDim = opts.maxDimension ?? 1400;
  const quality = opts.quality ?? 0.82;

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return file;
  }

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', quality)
  );
  if (!blob) return file;

  const baseName = file.name.replace(/\.[^.]+$/, '');
  return new File([blob], `${baseName}.webp`, { type: 'image/webp' });
}

export async function uploadSignedCloudinaryAsset(input: {
  purpose: ClientUploadPurpose;
  recordId: string;
  file: File;
}): Promise<{
  publicId: string;
  secureUrl: string;
  resourceType: 'image' | 'raw' | 'video';
  originalFilename: string;
}> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const preparedFile =
    input.purpose === 'product_media' || input.purpose === 'chat_attachment'
      ? await compressImageToWebP(input.file)
      : input.file;

  const { data: signed, error: signErr } = await supabase.functions.invoke('cloudinary-sign-upload', {
    body: {
      purpose: input.purpose,
      recordId: input.recordId,
      filename: preparedFile.name,
      mimeType: preparedFile.type,
      byteSize: preparedFile.size,
    },
  });

  if (signErr || !signed?.uploadUrl) {
    throw new Error(signErr?.message ?? signed?.error ?? 'Unable to authorize media upload.');
  }

  const form = new FormData();
  form.append('file', preparedFile);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('signature', signed.signature);
  form.append('folder', signed.folder);
  form.append('public_id', signed.publicId);
  if (signed.type === 'authenticated') {
    form.append('type', 'authenticated');
  }
  if (signed.allowedFormats) {
    form.append('allowed_formats', signed.allowedFormats);
  }

  const uploadRes = await fetch(signed.uploadUrl, { method: 'POST', body: form });
  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Cloudinary upload failed: ${errText.slice(0, 180)}`);
  }

  const uploaded = (await uploadRes.json()) as {
    public_id: string;
    secure_url: string;
    resource_type: 'image' | 'raw' | 'video';
  };

  return {
    publicId: uploaded.public_id,
    secureUrl: uploaded.secure_url,
    resourceType: uploaded.resource_type,
    originalFilename: preparedFile.name,
  };
}

export async function fetchSignedPrivateDownloadUrl(input: {
  table:
    | 'payment_submissions'
    | 'packing_evidence'
    | 'warranty_claims'
    | 'kyb_submissions'
    | 'invoices'
    | 'receipts'
    | 'support_messages';
  recordId: string;
  asAttachment?: boolean;
}): Promise<{ url: string; expiresAt: number }> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured yet.');
  }

  const { data, error } = await supabase.functions.invoke('cloudinary-sign-download', {
    body: input,
  });

  if (error || !data?.url) {
    throw new Error(error?.message ?? data?.error ?? 'Unable to generate secure download link.');
  }
  return data as { url: string; expiresAt: number };
}
