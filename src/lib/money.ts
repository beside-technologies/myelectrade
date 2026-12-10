// Integer-only kobo and USD cent currency formatting utilities. Zero floating-point currency math.

export function formatNairaFromKobo(kobo: number, options?: { showKobo?: boolean }): string {
  const safe = Math.round(Number.isFinite(kobo) ? kobo : 0);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const wholeNaira = Math.floor(abs / 100);
  const remKobo = abs % 100;
  const formattedWhole = wholeNaira.toLocaleString('en-NG');
  const suffix = options?.showKobo ? `.${String(remKobo).padStart(2, '0')}` : '';
  return `${negative ? '-' : ''}₦${formattedWhole}${suffix}`;
}

export function formatUsdFromCents(cents: number): string {
  const safe = Math.round(Number.isFinite(cents) ? cents : 0);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${negative ? '-' : ''}$${dollars.toLocaleString('en-US')}.${String(rem).padStart(2, '0')}`;
}

export function nairaInputToKobo(input: string): number {
  const cleaned = input.replace(/[^\d.]/g, '');
  if (!cleaned) return 0;
  const [wholePart = '0', fracPart = ''] = cleaned.split('.');
  const whole = parseInt(wholePart || '0', 10);
  const paddedFrac = (fracPart + '00').slice(0, 2);
  const frac = parseInt(paddedFrac, 10);
  if (Number.isNaN(whole) || Number.isNaN(frac)) return 0;
  return whole * 100 + frac;
}
