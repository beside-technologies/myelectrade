// IMEI (15-digit Luhn), Serial Number, and Holographic Screw Seal validation

export function normalizeHardwareId(raw: string): string {
  return raw.trim().replace(/[\s-]+/g, '').toUpperCase();
}

export function isValidImei15(raw: string): boolean {
  const digits = raw.trim().replace(/\s+/g, '');
  if (!/^\d{15}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 15; i += 1) {
    let digit = Number(digits[i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function isValidSerialNumber(raw: string): boolean {
  const clean = normalizeHardwareId(raw);
  return clean.length >= 8 && clean.length <= 24 && /^[A-Z0-9]+$/.test(clean);
}

export function isValidSealId(raw: string): boolean {
  const clean = raw.trim().toUpperCase();
  return /^MET-SEAL-\d{6,10}$/.test(clean);
}

export function classifyHardwareIdentifier(raw: string): {
  kind: 'imei' | 'serial' | 'invalid';
  normalized: string;
  error?: string;
} {
  const trimmed = raw.trim();
  const compact = normalizeHardwareId(trimmed);
  if (/^\d{15}$/.test(compact)) {
    if (!isValidImei15(compact)) {
      return {
        kind: 'invalid',
        normalized: compact,
        error: '15-digit IMEI failed Luhn checksum verification.',
      };
    }
    return { kind: 'imei', normalized: compact };
  }
  if (/^\d+$/.test(compact)) {
    return {
      kind: 'invalid',
      normalized: compact,
      error: 'IMEI numbers must be exactly 15 digits.',
    };
  }
  if (isValidSerialNumber(compact)) {
    return { kind: 'serial', normalized: compact };
  }
  return {
    kind: 'invalid',
    normalized: compact,
    error: 'Enter a valid 15-digit IMEI or an 8 to 24 character device serial number.',
  };
}
