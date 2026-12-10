import React, { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ScanBarcode } from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import { classifyHardwareIdentifier, isValidSealId } from '../../lib/imei.ts';
import { nairaInputToKobo } from '../../lib/money.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  PageHeader,
  SectionCard,
  SELECT_CLASS,
} from '../../components/ui/FormControls.tsx';

function playScanTone(success: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = success ? 'sine' : 'sawtooth';
    osc.frequency.value = success ? 880 : 210;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.1 : 0.24));
  } catch {
    // ignore audio errors
  }
}

export const AdminProcurementPage: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  // Supplier + Vault state
  const [supCode, setSupCode] = useState('');
  const [supAlias, setSupAlias] = useState('');
  const [supCountry, setSupCountry] = useState('China (Shenzhen)');
  const [supLegal, setSupLegal] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supWechat, setSupWechat] = useState('');

  // USB-HID GRN Serialized Intake state
  const [variantId, setVariantId] = useState('');
  const [targetWarehouseId, setTargetWarehouseId] = useState('');
  const [binId, setBinId] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [sealInput, setSealInput] = useState('');
  const [batteryPct, setBatteryPct] = useState('92');
  const [estLandedNaira, setEstLandedNaira] = useState('1050000');
  const [unitStatus, setUnitStatus] = useState<'available' | 'intake_qa'>('available');
  const [scanLog, setScanLog] = useState<Array<{ id: string; ok: boolean; detail: string }>>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['admin-procurement-refs'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return { variants: [], bins: [], warehouses: [], suppliers: [] };
      const [varRes, binRes, whRes, supRes] = await Promise.all([
        supabase.from('product_variants').select('id, sku, storage_label, color_label, grade, products(title)'),
        supabase.from('warehouse_bins').select('id, bin_code, warehouse_id, zone_type').order('bin_code'),
        supabase.from('warehouses').select('id, code, name, city, state, is_central_hub').eq('is_active', true).order('is_central_hub', { ascending: false }).order('code'),
        hasPermission('procurement:supplier:read')
          ? supabase.from('suppliers').select('id, supplier_code, display_alias, country, default_currency')
          : Promise.resolve({ data: [] }),
      ]);
      return {
        variants: varRes.data ?? [],
        bins: binRes.data ?? [],
        warehouses: whRes.data ?? [],
        suppliers: supRes.data ?? [],
      };
    },
  });

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    const { data: sup, error: supErr } = await supabase
      .from('suppliers')
      .insert({
        supplier_code: supCode.trim().toUpperCase(),
        display_alias: supAlias.trim(),
        country: supCountry.trim(),
      })
      .select('id')
      .single();

    if (supErr || !sup) {
      setMsg(supErr?.message ?? 'Unable to save supplier.');
      return;
    }

    const { error: vaultErr } = await supabase.from('supplier_vault_contacts').insert({
      supplier_id: sup.id,
      legal_entity_name: supLegal.trim() || supAlias.trim(),
      contact_person: supContact.trim() || 'Primary Desk',
      wechat_or_whatsapp: supWechat.trim() || null,
    });
    if (vaultErr) {
      setMsg(`Supplier created, vault error: ${vaultErr.message}`);
    } else {
      setSupCode('');
      setSupAlias('');
      setSupLegal('');
      setSupContact('');
      setSupWechat('');
      setMsg('Supplier contact saved securely.');
      await queryClient.invalidateQueries({ queryKey: ['admin-procurement-refs'] });
    }
  };

  const handleUsbHidIntake = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = classifyHardwareIdentifier(scanInput);
    const cleanSeal = sealInput.trim().toUpperCase();
    const sealOk = !cleanSeal || isValidSealId(cleanSeal);

    if (!variantId || !binId) {
      playScanTone(false);
      setMsg('Select both target SKU Variant and Warehouse Bin before scanning.');
      return;
    }

    if (parsed.kind === 'invalid' || !sealOk) {
      playScanTone(false);
      setScanLog((prev) => [
        {
          id: scanInput || 'EMPTY',
          ok: false,
          detail: !sealOk
            ? 'Invalid seal format (expected MET-SEAL-XXXXXX).'
            : parsed.error || 'Invalid identifier.',
        },
        ...prev,
      ]);
      setScanInput('');
      scanInputRef.current?.focus();
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase || !user) return;
    const binObj = (data?.bins ?? []).find((b: { id: string; warehouse_id: string }) => b.id === binId);
    const warehouseId = binObj?.warehouse_id ?? data?.warehouses?.[0]?.id;
    if (!warehouseId) {
      setMsg('No active warehouse found.');
      return;
    }

    const { data: unitRow, error: insErr } = await supabase
      .from('serialized_units')
      .insert({
        variant_id: variantId,
        warehouse_id: warehouseId,
        bin_id: binId,
        imei_1: parsed.kind === 'imei' ? parsed.normalized : null,
        serial_no: parsed.kind === 'serial' ? parsed.normalized : null,
        battery_health_pct: Math.min(100, Math.max(0, parseInt(batteryPct || '90', 10))),
        seal_id: cleanSeal || null,
        diagnostic_tool: '3uTools',
        diagnostic_passed: unitStatus === 'available',
        status: unitStatus,
      })
      .select('id')
      .single();

    if (insErr || !unitRow) {
      playScanTone(false);
      setScanLog((prev) => [
        { id: parsed.normalized, ok: false, detail: insErr?.message || 'Duplicate or DB rejection.' },
        ...prev,
      ]);
    } else {
      if (cleanSeal) {
        await supabase.from('unit_seal_history').insert({
          unit_id: unitRow.id,
          seal_id: cleanSeal,
          reason: 'GRN intake initial tamper seal',
          applied_by: user.id,
        });
      }
      if (hasPermission('procurement:po:write') || hasPermission('finance:cogs_pnl:write')) {
        const costKobo = nairaInputToKobo(estLandedNaira);
        await supabase.from('serialized_unit_costs').insert({
          unit_id: unitRow.id,
          estimated_landed_cost_kobo: costKobo,
          landed_cost_kobo: costKobo,
        });
      }
      playScanTone(true);
      setScanLog((prev) => [
        {
          id: parsed.normalized,
          ok: true,
          detail: `Added ${parsed.kind.toUpperCase()} (${unitStatus === 'available' ? 'Ready for Sale' : 'In QA'})${cleanSeal ? ` · ${cleanSeal}` : ''}`,
        },
        ...prev,
      ]);
    }

    setScanInput('');
    setSealInput('');
    scanInputRef.current?.focus();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Procurement & Stock Intake"
        subtitle="Manage supplier contacts and scan incoming device IMEIs directly into any active warehouse bin."
      />

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}

      {/* Confidential Supplier Directory */}
      {hasPermission('procurement:vault:read') ? (
        <SectionCard title={`Supplier Contacts (${data?.suppliers.length ?? 0} Active)`}>
          {hasPermission('procurement:vault:write') && (
            <form onSubmit={handleCreateSupplier} className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                value={supCode}
                onChange={(e) => setSupCode(e.target.value)}
                placeholder="Supplier Code (e.g., SUP-SZ-01)"
                className={`${INPUT_CLASS} font-mono-tabular`}
              />
              <input
                type="text"
                required
                value={supAlias}
                onChange={(e) => setSupAlias(e.target.value)}
                placeholder="Display Name"
                className={INPUT_CLASS}
              />
              <input
                type="text"
                required
                value={supCountry}
                onChange={(e) => setSupCountry(e.target.value)}
                placeholder="Country / Hub"
                className={INPUT_CLASS}
              />
              <input
                type="text"
                required
                value={supLegal}
                onChange={(e) => setSupLegal(e.target.value)}
                placeholder="Company Legal Name"
                className={INPUT_CLASS}
              />
              <input
                type="text"
                required
                value={supContact}
                onChange={(e) => setSupContact(e.target.value)}
                placeholder="Contact Person"
                className={INPUT_CLASS}
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={supWechat}
                  onChange={(e) => setSupWechat(e.target.value)}
                  placeholder="WeChat / WhatsApp"
                  className={INPUT_CLASS}
                />
                <Button type="submit">
                  <Plus className="h-4 w-4" />
                  <span>Save</span>
                </Button>
              </div>
            </form>
          )}
        </SectionCard>
      ) : (
        <FeedbackBanner tone="info">
          Supplier contacts and unit costs are restricted to Owner and Procurement roles.
        </FeedbackBanner>
      )}

      {/* Barcode Scanner Stock Intake */}
      <SectionCard
        title="Barcode Scanner Device Intake"
        description="Choose the receiving warehouse and bin, then scan each device IMEI or serial number. Storefront stock counts update automatically."
      >
        <form onSubmit={handleUsbHidIntake} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <select
              required
              value={variantId}
              onChange={(e) => setVariantId(e.target.value)}
              className={`${SELECT_CLASS} sm:col-span-2`}
            >
              <option value="">Select Product Variant</option>
              {(data?.variants ?? []).map((v: Record<string, unknown>) => (
                <option key={String(v.id)} value={String(v.id)}>
                  {String(v.sku)} ({String(v.storage_label)} · {String(v.color_label)} · {String(v.grade)})
                </option>
              ))}
            </select>
            <select
              required
              value={targetWarehouseId || data?.warehouses?.[0]?.id || ''}
              onChange={(e) => {
                setTargetWarehouseId(e.target.value);
                setBinId('');
              }}
              className={SELECT_CLASS}
            >
              {(data?.warehouses ?? []).map((w: { id: string; name: string; city?: string }) => (
                <option key={w.id} value={w.id}>
                  {w.name}{w.city ? ` (${w.city})` : ''}
                </option>
              ))}
            </select>
            <select
              required
              value={binId}
              onChange={(e) => setBinId(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">Select Bin</option>
              {(data?.bins ?? [])
                .filter(
                  (b: { warehouse_id: string }) =>
                    b.warehouse_id === (targetWarehouseId || data?.warehouses?.[0]?.id || '')
                )
                .map((b: { id: string; bin_code: string }) => (
                  <option key={b.id} value={b.id}>
                    {b.bin_code}
                  </option>
                ))}
            </select>
            <select
              value={unitStatus}
              onChange={(e) => setUnitStatus(e.target.value as 'available' | 'intake_qa')}
              className={SELECT_CLASS}
            >
              <option value="available">QA Passed (Sellable)</option>
              <option value="intake_qa">Hold for QA Check</option>
            </select>
          </div>

          <div className="grid gap-3 sm:grid-cols-5">
            <input
              ref={scanInputRef}
              type="text"
              autoFocus
              required
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              placeholder="Scan 15-Digit IMEI or Serial + Enter"
              className={`${INPUT_CLASS} font-mono-tabular sm:col-span-2`}
            />
            <input
              type="text"
              value={sealInput}
              onChange={(e) => setSealInput(e.target.value)}
              placeholder="Warranty Seal Code"
              className={`${INPUT_CLASS} font-mono-tabular`}
            />
            <input
              type="number"
              min={0}
              max={100}
              value={batteryPct}
              onChange={(e) => setBatteryPct(e.target.value)}
              placeholder="Battery %"
              className={`${INPUT_CLASS} font-mono-tabular`}
            />
            <Button type="submit">
              <ScanBarcode className="h-4 w-4" />
              <span>Add Device</span>
            </Button>
          </div>

          {(hasPermission('procurement:po:write') || hasPermission('finance:cogs_pnl:write')) && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
              <label>Estimated Landed Cost (NGN, private to Finance &amp; Procurement):</label>
              <input
                type="text"
                value={estLandedNaira}
                onChange={(e) => setEstLandedNaira(e.target.value)}
                className={`${INPUT_CLASS} font-mono-tabular w-40`}
              />
            </div>
          )}
        </form>

        {scanLog.length > 0 && (
          <div className="mt-4 max-h-56 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {scanLog.map((row, idx) => (
              <div key={`${row.id}-${idx}`} className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="font-mono-tabular font-semibold text-ink">{row.id}</span>
                <span className={row.ok ? 'font-medium text-accent' : 'font-semibold text-red-600'}>
                  {row.detail}
                </span>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
};
