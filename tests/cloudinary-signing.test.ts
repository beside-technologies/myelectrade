import { describe, expect, it } from 'vitest';
import {
  buildCloudinaryPrivateDownloadUrl,
  createSignedUploadPayload,
  validateUploadRequest,
} from '../supabase/functions/_shared/cloudinary.ts';

describe('Cloudinary signed upload & private download security', () => {
  it('enforces purpose MIME, extension, and byte limits', () => {
    const okWebp = validateUploadRequest({
      purpose: 'product_media',
      mimeType: 'image/webp',
      byteSize: 120_000,
      filename: 'iphone15-tray.webp',
    });
    expect(okWebp.ok).toBe(true);

    const oversizedCatalog = validateUploadRequest({
      purpose: 'product_media',
      mimeType: 'image/jpeg',
      byteSize: 5 * 1024 * 1024,
      filename: 'huge.jpg',
    });
    expect(oversizedCatalog.ok).toBe(false);

    const okProductVideo = validateUploadRequest({
      purpose: 'product_media',
      mimeType: 'video/mp4',
      byteSize: 45 * 1024 * 1024,
      filename: 'iphone-walkaround.mp4',
    });
    expect(okProductVideo.ok).toBe(true);

    const oversizedProductVideo = validateUploadRequest({
      purpose: 'product_media',
      mimeType: 'video/mp4',
      byteSize: 51 * 1024 * 1024,
      filename: 'too-big-walkaround.mp4',
    });
    expect(oversizedProductVideo.ok).toBe(false);

    const badExt = validateUploadRequest({
      purpose: 'payment_proof',
      mimeType: 'application/javascript',
      byteSize: 2048,
      filename: 'payload.js',
    });
    expect(badExt.ok).toBe(false);
  });

  it('creates authenticated upload signatures for private receipts and preserves raw PDF extensions', async () => {
    const signed = await createSignedUploadPayload({
      cloudName: 'demo-cloud',
      apiKey: '123456',
      apiSecret: 'super-secret-value',
      purpose: 'payment_proof',
      recordId: 'ord_9911',
      filename: 'gtbank-receipt.pdf',
      mimeType: 'application/pdf',
      byteSize: 250_000,
      nowSeconds: 1735000000,
      uniqueToken: 'tok_01',
    });

    expect(signed.resourceType).toBe('raw');
    expect(signed.type).toBe('authenticated');
    expect(signed.folder).toBe('myelectrade/payment_proof/ord_9911');
    expect(signed.publicId).toBe('tok_01.pdf');
    expect(signed.signature).toMatch(/^[a-f0-9]{40}$/);
  });

  it('clamps private download URL TTL to 60..900 seconds', async () => {
    const res = await buildCloudinaryPrivateDownloadUrl({
      cloudName: 'demo-cloud',
      apiKey: '123456',
      apiSecret: 'super-secret-value',
      publicId: 'myelectrade/payment_proof/ord_9911/tok_01.pdf',
      resourceType: 'raw',
      ttlSeconds: 99999,
      nowSeconds: 1735000000,
    });

    expect(res.expiresAt).toBe(1735000900);
    expect(res.url).toContain('type=authenticated');
    expect(res.url).toContain('signature=');
  });

  it('validates chat_attachment media uploads (images, PDFs, CSVs, videos up to 50 MB) and blocks executables', async () => {
    const okVideo = validateUploadRequest({
      purpose: 'chat_attachment',
      mimeType: 'video/mp4',
      byteSize: 50 * 1024 * 1024,
      filename: 'unboxing-clip.mp4',
    });
    expect(okVideo.ok).toBe(true);

    const oversizedVideo = validateUploadRequest({
      purpose: 'chat_attachment',
      mimeType: 'video/mp4',
      byteSize: 51 * 1024 * 1024,
      filename: 'too-large.mp4',
    });
    expect(oversizedVideo.ok).toBe(false);

    const okCsv = validateUploadRequest({
      purpose: 'chat_attachment',
      mimeType: 'text/csv',
      byteSize: 512_000,
      filename: 'batch-imei-list.csv',
    });
    expect(okCsv.ok).toBe(true);

    const badExe = validateUploadRequest({
      purpose: 'chat_attachment',
      mimeType: 'application/x-msdownload',
      byteSize: 100_000,
      filename: 'trojan.exe',
    });
    expect(badExe.ok).toBe(false);

    const signedChat = await createSignedUploadPayload({
      cloudName: 'demo-cloud',
      apiKey: '123456',
      apiSecret: 'super-secret-value',
      purpose: 'chat_attachment',
      recordId: 'thr_1234',
      filename: 'damaged-seal.webp',
      mimeType: 'image/webp',
      byteSize: 95_000,
      nowSeconds: 1735000000,
      uniqueToken: 'chat_01',
    });
    expect(signedChat.type).toBe('authenticated');
    expect(signedChat.folder).toBe('myelectrade/chat_attachment/thr_1234');
  });
});
