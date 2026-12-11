import type { DeviceGrade, ProductCategory, TrackingMode } from './database.types.ts';

export interface ProductSpecEntry {
  label: string;
  value: string;
}

export interface ParsedProductSummary {
  overview: string;
  specs: ProductSpecEntry[];
}

export const SPEC_BLOCK_MARKER = '[SPECS]';

export const DEFAULT_TRACKING_BY_CATEGORY: Record<ProductCategory, TrackingMode> = {
  smartphones: 'imei_serialized',
  laptops: 'serial_only',
  tablets: 'serial_only',
  accessories: 'quantity_only',
};

export const CATEGORY_SPEC_PRESETS: Record<
  ProductCategory,
  Array<{ label: string; placeholder: string }>
> = {
  smartphones: [
    { label: 'Display', placeholder: 'e.g., 6.7-inch Super Retina XDR OLED, 120Hz' },
    { label: 'Processor / Chip', placeholder: 'e.g., Apple A17 Pro / Snapdragon 8 Gen 3' },
    { label: 'RAM', placeholder: 'e.g., 8GB RAM' },
    { label: 'Camera', placeholder: 'e.g., 48MP Main + 12MP Ultrawide + 12MP 5x Telephoto' },
    { label: 'Battery', placeholder: 'e.g., 4422 mAh (85%+ QA verified health)' },
    { label: 'Operating System', placeholder: 'e.g., iOS 18 / Android 15' },
    { label: 'Connectivity', placeholder: 'e.g., 5G, Wi-Fi 6E, NFC, USB-C' },
  ],
  laptops: [
    { label: 'Display', placeholder: 'e.g., 14.2-inch Liquid Retina XDR, 120Hz' },
    { label: 'Processor (CPU)', placeholder: 'e.g., Apple M3 Pro / Intel Core i7-1370P' },
    { label: 'RAM / Memory', placeholder: 'e.g., 16GB Unified Memory / DDR5' },
    { label: 'Graphics (GPU)', placeholder: 'e.g., 14-Core GPU / Intel Iris Xe' },
    { label: 'Battery', placeholder: 'e.g., Up to 18 hrs (Under 120 cycles)' },
    { label: 'Ports', placeholder: 'e.g., 3x Thunderbolt 4, HDMI, SDXC, MagSafe 3' },
    { label: 'Keyboard & OS', placeholder: 'e.g., Backlit US Keyboard, macOS / Windows 11 Pro' },
  ],
  tablets: [
    { label: 'Display', placeholder: 'e.g., 11-inch Tandem OLED, 120Hz' },
    { label: 'Processor / Chip', placeholder: 'e.g., Apple M4 / Snapdragon 8 Gen 2' },
    { label: 'RAM', placeholder: 'e.g., 8GB RAM' },
    { label: 'Connectivity', placeholder: 'e.g., Wi-Fi 6E + 5G Cellular' },
    { label: 'Battery', placeholder: 'e.g., 8160 mAh (Up to 10 hrs)' },
    { label: 'Accessory Support', placeholder: 'e.g., Apple Pencil Pro & Magic Keyboard' },
    { label: 'Operating System', placeholder: 'e.g., iPadOS 18 / Android 14' },
  ],
  accessories: [
    { label: 'Compatibility', placeholder: 'e.g., iPhone 15/16 series, MacBook Air/Pro, USB-C phones' },
    { label: 'Power Output / Speed', placeholder: 'e.g., 65W GaN PD 3.0 Fast Charge' },
    { label: 'Connector Type', placeholder: 'e.g., Dual USB-C + 1x USB-A' },
    { label: 'Material / Finish', placeholder: 'e.g., Braided nylon / Fireproof PC shell' },
    { label: 'Box Contents', placeholder: 'e.g., Adapter + 2m USB-C to USB-C cable' },
  ],
};

export function createPresetSpecRows(category: ProductCategory): ProductSpecEntry[] {
  return CATEGORY_SPEC_PRESETS[category].map((item) => ({
    label: item.label,
    value: '',
  }));
}

export function serializeProductSummary(overview: string, specs: ProductSpecEntry[]): string {
  const cleanOverview = overview.trim();
  const cleanSpecs = specs
    .map((s) => ({
      label: s.label.replace(/[\r\n:]+/g, ' ').trim(),
      value: s.value.replace(/[\r\n]+/g, ' ').trim(),
    }))
    .filter((s) => s.label.length > 0 && s.value.length > 0);

  if (cleanSpecs.length === 0) {
    return cleanOverview;
  }

  const lines = cleanSpecs.map((s) => `${s.label}: ${s.value}`).join('\n');
  if (!cleanOverview) {
    return `${SPEC_BLOCK_MARKER}\n${lines}`;
  }
  return `${cleanOverview}\n\n${SPEC_BLOCK_MARKER}\n${lines}`;
}

export function parseProductSummary(rawSummary: string | null | undefined): ParsedProductSummary {
  const text = (rawSummary ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) {
    return { overview: '', specs: [] };
  }

  const markerIdx = text.indexOf(SPEC_BLOCK_MARKER);
  if (markerIdx === -1) {
    return { overview: text, specs: [] };
  }

  const overview = text.slice(0, markerIdx).trim();
  const rawSpecBlock = text.slice(markerIdx + SPEC_BLOCK_MARKER.length).trim();
  const specs: ProductSpecEntry[] = [];

  for (const rawLine of rawSpecBlock.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const label = line.slice(0, colonIdx).trim();
    const value = line.slice(colonIdx + 1).trim();
    if (label && value) {
      specs.push({ label, value });
    }
  }

  return { overview, specs };
}

function gradeToShortCode(grade: DeviceGrade): string {
  if (grade === 'Brand New Sealed') return 'BN';
  if (grade === 'Grade A+ (Pristine)') return 'GAP';
  if (grade === 'Grade A (Standard Wholesale)') return 'GA';
  if (grade === 'Grade B (Value Tier)') return 'GB';
  return 'GD';
}

export function suggestSkuCode(input: {
  brand: string;
  title: string;
  storage: string;
  color: string;
  grade: DeviceGrade;
}): string {
  const cleanPart = (val: string, maxLen: number) =>
    val
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, maxLen);

  const brandPart = cleanPart(input.brand, 3) || 'PRD';
  const titleWords = input.title
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[^A-Za-z0-9]/g, '').toUpperCase())
    .filter(Boolean);
  const modelPart =
    titleWords.length >= 2
      ? titleWords
          .map((w) => (/^\d+$/.test(w) ? w : w.slice(0, 2)))
          .join('')
          .slice(0, 7)
      : cleanPart(input.title, 7) || 'MOD';

  const storagePart = cleanPart(input.storage, 6) || 'STD';
  const colorPart = cleanPart(input.color, 3) || 'CLR';
  const gradePart = gradeToShortCode(input.grade);

  return `${brandPart}-${modelPart}-${storagePart}-${colorPart}-${gradePart}`;
}
