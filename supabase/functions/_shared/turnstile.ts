// Server-side Cloudflare Turnstile Siteverify helper

export async function verifyTurnstileToken(opts: {
  token: string;
  secretKey: string;
  remoteIp?: string | null;
}): Promise<{ success: boolean; errorCodes?: string[] }> {
  if (!opts.secretKey) {
    return { success: false, errorCodes: ['missing-server-secret'] };
  }
  if (!opts.token || opts.token.trim().length < 10) {
    return { success: false, errorCodes: ['missing-input-response'] };
  }

  const form = new URLSearchParams();
  form.set('secret', opts.secretKey);
  form.set('response', opts.token.trim());
  if (opts.remoteIp) {
    form.set('remoteip', opts.remoteIp);
  }

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });

  if (!res.ok) {
    return { success: false, errorCodes: [`http-${res.status}`] };
  }

  const json = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
  return {
    success: Boolean(json.success),
    errorCodes: json['error-codes'],
  };
}
