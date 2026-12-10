import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  CheckCircle2,
  KeyRound,
  Laptop,
  MapPin,
  Plus,
  ScanBarcode,
  Truck,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import { nairaInputToKobo } from '../../lib/money.ts';
import { sendTransactionalAlertEmail } from '../../lib/alertEmailClient.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  LABEL_CLASS,
  PageHeader,
  SectionCard,
  SELECT_CLASS,
  TabBar,
} from '../../components/ui/FormControls.tsx';
import { formatDeliveryMode, formatShipmentStatus } from '../../lib/formatLabels.ts';

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  is_central_hub: boolean;
}

interface BinRow {
  id: string;
  warehouse_id: string;
  bin_code: string;
  zone_type: string;
  description: string | null;
}

interface TransferRow {
  id: string;
  status: string;
  handed_over_at: string;
  received_at: string | null;
  from_warehouse: { code: string; name: string } | Array<{ code: string; name: string }> | null;
  to_warehouse: { code: string; name: string } | Array<{ code: string; name: string }> | null;
  unit: { imei_1: string | null; serial_no: string | null } | Array<{ imei_1: string | null; serial_no: string | null }> | null;
}

export const AdminWmsPage: React.FC = () => {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canPick = hasPermission('wms:order:pick_pack');
  const canDispatch = hasPermission('wms:dispatch:handover') || canPick;
  const canReadInventory = hasPermission('wms:inventory:read');
  const canWriteInventory = hasPermission('wms:inventory:write');
  const canManageAssets = hasPermission('wms:bin:manage') || hasPermission('finance:cogs_pnl:write');

  const [wmsTab, setWmsTab] = useState<'dispatch' | 'bins' | 'transfers' | 'assets' | 'quarantine'>(
    canDispatch ? 'dispatch' : 'bins'
  );
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');

  // Picking & Dispatch state
  const [selectedOrderItemId, setSelectedOrderItemId] = useState('');
  const [selectedShipmentId, setSelectedShipmentId] = useState('');
  const [pickScan, setPickScan] = useState('');
  const [verifyPinShipmentId, setVerifyPinShipmentId] = useState('');
  const [runnerPinInput, setRunnerPinInput] = useState('');
  const [carrierByShipment, setCarrierByShipment] = useState<Record<string, string>>({});
  const [waybillByShipment, setWaybillByShipment] = useState<Record<string, string>>({});

  // New Bin form
  const [newBinCode, setNewBinCode] = useState('');
  const [newBinZone, setNewBinZone] = useState<'vault' | 'qa_bench' | 'repair_bay' | 'dispatch_hold' | 'rma_quarantine' | 'accessories_shelf'>('vault');
  const [newBinDesc, setNewBinDesc] = useState('');

  // Inter-Hub Transfer form
  const [transferScan, setTransferScan] = useState('');
  const [transferDestWhId, setTransferDestWhId] = useState('');
  const [transferDestBinId, setTransferDestBinId] = useState('');
  const [transferInstant, setTransferInstant] = useState(false);

  // Lot Quarantine
  const [grnId, setGrnId] = useState('');
  const [quarantineReason, setQuarantineReason] = useState('');

  // Internal Company Assets
  const [assetTag, setAssetTag] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<'laptop_pc' | 'barcode_scanner' | 'diagnostic_rig' | 'printer_labeler' | 'company_phone' | 'power_inverter' | 'security_cctv' | 'furniture_other'>('barcode_scanner');
  const [assetSerial, setAssetSerial] = useState('');
  const [assetCostNaira, setAssetCostNaira] = useState('0');
  const [assetNotes, setAssetNotes] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['admin-wms-desk'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return { bins: [] as BinRow[], paidOrders: [], shipments: [], warehouses: [] as WarehouseOption[], transfers: [] as TransferRow[], assets: [] };
      const [binRes, ordRes, shpRes, whRes, trRes, assetRes] = await Promise.all([
        supabase
          .from('warehouse_bins')
          .select('id, warehouse_id, bin_code, zone_type, description')
          .eq('is_active', true)
          .order('bin_code'),
        supabase
          .from('orders')
          .select('id, order_number, status, delivery_risk_mode, delivery_address, order_items(id, sku_snapshot, qty, picked_qty)')
          .in('status', ['paid', 'partially_fulfilled'])
          .order('created_at', { ascending: true }),
        supabase
          .from('shipments')
          .select('id, shipment_number, order_id, warehouse_id, status, fulfillment_type, carrier_name, waybill_number, created_at, orders(order_number, buyer_user_id), warehouses(code, name)')
          .in('status', ['picking', 'packed', 'ready_for_pickup', 'dispatched'])
          .order('created_at', { ascending: false }),
        supabase
          .from('warehouses')
          .select('id, code, name, city, state, is_central_hub')
          .eq('is_active', true)
          .order('is_central_hub', { ascending: false })
          .order('code', { ascending: true }),
        supabase
          .from('stock_transfers')
          .select('id, status, handed_over_at, received_at, from_warehouse:warehouses!from_warehouse_id(code, name), to_warehouse:warehouses!to_warehouse_id(code, name), unit:serialized_units!unit_id(imei_1, serial_no)')
          .order('handed_over_at', { ascending: false })
          .limit(30),
        canReadInventory
          ? supabase
              .from('company_assets')
              .select('id, asset_tag, name, category, serial_number, warehouse_id, status, notes, warehouses(name)')
              .order('created_at', { ascending: false })
              .limit(100)
          : Promise.resolve({ data: [] }),
      ]);
      return {
        bins: (binRes.data ?? []) as BinRow[],
        paidOrders: ordRes.data ?? [],
        shipments: shpRes.data ?? [],
        warehouses: (whRes.data ?? []) as WarehouseOption[],
        transfers: (trRes.data ?? []) as unknown as TransferRow[],
        assets: assetRes.data ?? [],
      };
    },
  });

  const activeWarehouseId = selectedWarehouseId || data?.warehouses?.[0]?.id || '';
  const activeWarehouse = (data?.warehouses ?? []).find((w) => w.id === activeWarehouseId) ?? null;

  const visibleBins = useMemo(
    () => (data?.bins ?? []).filter((b) => !activeWarehouseId || b.warehouse_id === activeWarehouseId),
    [data?.bins, activeWarehouseId]
  );

  const destWarehouseBins = useMemo(
    () => (data?.bins ?? []).filter((b) => b.warehouse_id === transferDestWhId),
    [data?.bins, transferDestWhId]
  );

  const handleCreateShipment = async (orderId: string, deliveryRiskMode: string) => {
    const supabase = getSupabaseClient();
    if (!supabase || !activeWarehouseId) return;
    setMsg(null);
    setErrMsg(null);
    const fulfillmentType =
      deliveryRiskMode === 'hub_pickup'
        ? 'hub_pickup'
        : deliveryRiskMode === 'lagos_bonded_delivery'
          ? 'lagos_dispatch'
          : 'interstate_cargo';
    const { data: created, error } = await supabase
      .from('shipments')
      .insert({ order_id: orderId, warehouse_id: activeWarehouseId, fulfillment_type: fulfillmentType })
      .select('id, shipment_number')
      .single();
    if (error) {
      setErrMsg(error.message);
    } else if (created) {
      setSelectedShipmentId(created.id);
      setMsg(`Split shipment ${created.shipment_number} opened at ${activeWarehouse?.name || 'selected hub'} for IMEI picking.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleAtomicPick = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !selectedShipmentId || !selectedOrderItemId) {
      setErrMsg('Select both an active Shipment and an Order Line before scanning.');
      return;
    }
    setMsg(null);
    setErrMsg(null);
    const { data: res, error } = await supabase.rpc('pick_serialized_unit', {
      p_shipment_id: selectedShipmentId,
      p_order_item_id: selectedOrderItemId,
      p_scanned_identifier: pickScan.trim(),
    });
    if (error) {
      setErrMsg(`Pick blocked: ${error.message}`);
    } else {
      setPickScan('');
      setMsg(`Picked unit ${res.imei_1 || res.serial_no} (Seal: ${res.seal_id || 'none'}).`);
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleIssuePickupPin = async (shipment: {
    id: string;
    shipment_number: string;
    order_id: string;
    orders?:
      | { order_number?: string; buyer_user_id?: string }
      | Array<{ order_number?: string; buyer_user_id?: string }>
      | null;
    warehouses?: { name?: string } | Array<{ name?: string }> | null;
  }) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.rpc('issue_shipment_pickup_pin', { p_shipment_id: shipment.id });
    if (error) {
      setErrMsg(error.message);
    } else {
      let emailNotice = '';
      const orderMeta = Array.isArray(shipment.orders) ? shipment.orders[0] : shipment.orders;
      const whMeta = Array.isArray(shipment.warehouses) ? shipment.warehouses[0] : shipment.warehouses;
      const hubLabel = whMeta?.name || 'our pickup hub';
      if (orderMeta?.buyer_user_id) {
        const emailRes = await sendTransactionalAlertEmail({
          recipientUserId: orderMeta.buyer_user_id,
          templateKey: 'shipment_pin_ready',
          subject: `MyElectrade: Hub Pickup PIN Ready (${shipment.shipment_number})`,
          badgeLabel: 'Ready For Pickup',
          heading: `Hub Pickup PIN Issued for ${orderMeta.order_number || shipment.shipment_number}`,
          message: `Your serialized batch is packed and ready for collection at ${hubLabel}. Open your Dealer Portal to view your private 6-digit One-Time Pickup PIN and share it only with your authorized runner.`,
          ctaLabel: 'View Private Pickup PIN',
          ctaPath: `/app/orders/${shipment.order_id}`,
        });
        emailNotice = emailRes.sent ? ' Branded email alert delivered.' : '';
      }
      setMsg(
        `One-Time 6-Digit Hub Pickup PIN issued directly to the buyer portal (hidden from warehouse staff).${emailNotice}`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleVerifyPickupPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !verifyPinShipmentId) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.rpc('verify_shipment_pickup_pin', {
      p_shipment_id: verifyPinShipmentId,
      p_pin: runnerPinInput.trim(),
    });
    if (error) {
      setErrMsg(`PIN verification failed: ${error.message}`);
    } else {
      setRunnerPinInput('');
      setMsg('Pickup PIN verified. Shipment marked delivered and IMEIs marked dispatched.');
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleDispatchWaybill = async (
    shipment: {
      id: string;
      shipment_number: string;
      order_id: string;
      carrier_name?: string | null;
      waybill_number?: string | null;
      orders?:
        | { order_number?: string; buyer_user_id?: string }
        | Array<{ order_number?: string; buyer_user_id?: string }>
        | null;
    },
    nextStatus: 'dispatched' | 'delivered'
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const carrier = (carrierByShipment[shipment.id] ?? shipment.carrier_name ?? '').trim();
    const waybill = (waybillByShipment[shipment.id] ?? shipment.waybill_number ?? '').trim();

    if (nextStatus === 'dispatched' && (!carrier || !waybill)) {
      setErrMsg('Enter both Carrier Name and Waybill Number before marking a shipment dispatched.');
      return;
    }

    setMsg(null);
    setErrMsg(null);
    const updatePayload: Record<string, string | null> = {
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };
    if (carrier) updatePayload.carrier_name = carrier;
    if (waybill) updatePayload.waybill_number = waybill;
    if (nextStatus === 'dispatched') updatePayload.dispatched_at = new Date().toISOString();
    if (nextStatus === 'delivered') updatePayload.delivered_at = new Date().toISOString();

    const { error } = await supabase.from('shipments').update(updatePayload).eq('id', shipment.id);
    if (error) {
      setErrMsg(error.message);
      return;
    }

    const orderMeta = Array.isArray(shipment.orders) ? shipment.orders[0] : shipment.orders;
    if (nextStatus === 'dispatched' && orderMeta?.buyer_user_id) {
      await sendTransactionalAlertEmail({
        recipientUserId: orderMeta.buyer_user_id,
        templateKey: 'shipment_pin_ready',
        subject: `MyElectrade: Shipment Dispatched (${shipment.shipment_number})`,
        badgeLabel: 'Dispatched',
        heading: `Shipment ${shipment.shipment_number} Handed Over to ${carrier}`,
        message: `Order: ${orderMeta.order_number || shipment.shipment_number}\nCarrier: ${carrier}\nWaybill: ${waybill}\n\nTrack your serialized IMEI manifest inside your Dealer Portal.`,
        ctaLabel: 'Open Order & Manifest',
        ctaPath: `/app/orders/${shipment.order_id}`,
      });
    }

    setMsg(
      nextStatus === 'dispatched'
        ? `Shipment ${shipment.shipment_number} marked dispatched via ${carrier} (Waybill: ${waybill}).`
        : `Shipment ${shipment.shipment_number} marked delivered.`
    );
    await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
  };

  const handleAddBin = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !activeWarehouseId || !newBinCode.trim()) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.from('warehouse_bins').insert({
      warehouse_id: activeWarehouseId,
      bin_code: newBinCode.trim().toUpperCase(),
      zone_type: newBinZone,
      description: newBinDesc.trim() || `${activeWarehouse?.name || 'Hub'} ${newBinZone.replace(/_/g, ' ')}`,
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      setNewBinCode('');
      setNewBinDesc('');
      setMsg(`Bin added to ${activeWarehouse?.name || 'warehouse'}.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleTransferUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !transferScan.trim() || !transferDestWhId) return;
    setMsg(null);
    setErrMsg(null);
    const { data: res, error } = await supabase.rpc('transfer_serialized_unit', {
      p_scanned_identifier: transferScan.trim(),
      p_to_warehouse_id: transferDestWhId,
      p_to_bin_id: transferDestBinId || null,
      p_complete_immediately: transferInstant,
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      setTransferScan('');
      const payload = res as { identifier?: string; status?: string } | null;
      setMsg(
        payload?.status === 'completed'
          ? `Device ${payload.identifier || ''} moved immediately to destination warehouse.`
          : `Device ${payload?.identifier || ''} marked In Transit to destination warehouse.`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleReceiveTransfer = async (transferId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.rpc('receive_stock_transfer', { p_transfer_id: transferId });
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg('Inter-warehouse transfer received and device returned to active sellable inventory.');
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleAddCompanyAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !assetTag.trim() || !assetName.trim()) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.from('company_assets').insert({
      asset_tag: assetTag.trim().toUpperCase(),
      name: assetName.trim(),
      category: assetCategory,
      serial_number: assetSerial.trim() || null,
      warehouse_id: activeWarehouseId || null,
      purchase_cost_kobo: nairaInputToKobo(assetCostNaira || '0'),
      status: 'assigned',
      notes: assetNotes.trim() || null,
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      setAssetTag('');
      setAssetName('');
      setAssetSerial('');
      setAssetCostNaira('0');
      setAssetNotes('');
      setMsg('Internal company asset registered separately from sellable inventory.');
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleUpdateAssetStatus = async (assetId: string, nextStatus: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase
      .from('company_assets')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', assetId);
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(`Company asset status updated to ${nextStatus.replace(/_/g, ' ')}.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
    }
  };

  const handleLotQuarantine = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { data: res, error } = await supabase.rpc('quarantine_grn_lot', {
      p_grn_id: grnId.trim(),
      p_reason: quarantineReason.trim(),
    });
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(
        `Lot quarantined: ${res.quarantined_unsold_units} unsold units removed from storefront; ${res.already_dispatched_units} already-dispatched units flagged.`
      );
    }
  };

  const inTransitCount = (data?.transfers ?? []).filter((t) => t.status === 'in_transit').length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Warehouse, Picking & Dispatch"
        subtitle="Operate across all active warehouse locations, scan IMEIs onto paid orders, transfer stock between hubs, and verify pickup PINs."
        actions={
          (data?.warehouses ?? []).length > 0 ? (
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-accent" />
              <select
                aria-label="Active warehouse location"
                value={activeWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                className={`${SELECT_CLASS} w-56`}
              >
                {(data?.warehouses ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.city})
                  </option>
                ))}
              </select>
            </div>
          ) : undefined
        }
      />

      <TabBar
        activeId={wmsTab}
        onChange={(id) => setWmsTab(id as typeof wmsTab)}
        tabs={[
          ...(canDispatch ? [{ id: 'dispatch', label: canPick ? 'Picking & Dispatch' : 'Pickup Counter & Dispatch', badge: data?.shipments.length ?? 0 }] : []),
          ...(canReadInventory ? [{ id: 'bins', label: 'Warehouse Bins', badge: visibleBins.length }] : []),
          ...(canReadInventory ? [{ id: 'transfers', label: 'Inter-Hub Transfers', badge: inTransitCount }] : []),
          ...(canReadInventory ? [{ id: 'assets', label: 'Company Assets', badge: data?.assets.length ?? 0 }] : []),
          ...(canWriteInventory ? [{ id: 'quarantine', label: 'Batch Quarantine' }] : []),
        ]}
      />

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}
      {errMsg && <FeedbackBanner tone="error">{errMsg}</FeedbackBanner>}

      {/* 1. PICKING & DISPATCH */}
      {wmsTab === 'dispatch' && canDispatch && (
        <div className={canPick ? 'grid gap-6 lg:grid-cols-2' : 'space-y-6'}>
          {canPick && (
          <SectionCard
            title={`Paid Orders Ready to Pick (${data?.paidOrders.length ?? 0})`}
            description={`New shipments opened here dispatch from ${activeWarehouse?.name || 'selected warehouse'}.`}
          >
            {(data?.paidOrders ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No paid orders awaiting picking right now.</p>
            ) : (
              <div className="space-y-3">
                {(data?.paidOrders ?? []).map((ord: Record<string, unknown>) => {
                  const items = (ord.order_items as Array<{ id: string; sku_snapshot: string; qty: number; picked_qty: number }>) ?? [];
                  return (
                    <div key={String(ord.id)} className="rounded-xl border border-line bg-surface-soft p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono-tabular text-sm font-bold text-ink">{String(ord.order_number)}</span>
                          {ord.delivery_address ? (
                            <div className="mt-0.5 text-[11px] text-ink-muted">{String(ord.delivery_address)}</div>
                          ) : null}
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleCreateShipment(String(ord.id), String(ord.delivery_risk_mode))}
                        >
                          Open Shipment
                        </Button>
                      </div>
                      <div className="mt-2.5 space-y-1">
                        {items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => setSelectedOrderItemId(it.id)}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left ${
                              selectedOrderItemId === it.id ? 'bg-tint font-bold text-accent' : 'text-ink-muted hover:bg-surface'
                            }`}
                          >
                            <span className="font-mono-tabular">{it.sku_snapshot}</span>
                            <span className="font-mono-tabular">
                              {it.picked_qty} / {it.qty} picked
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
          )}

          <SectionCard title={canPick ? 'IMEI Picker & Pickup PIN Handover' : 'Pickup Counter & Cargo Waybill Handover'}>
            {canPick && (
            <form onSubmit={handleAtomicPick} className="space-y-3">
              <select
                value={selectedShipmentId}
                onChange={(e) => setSelectedShipmentId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">Select Active Shipment</option>
                {(data?.shipments ?? []).map((sh: Record<string, unknown>) => {
                  const wh = Array.isArray(sh.warehouses) ? sh.warehouses[0] : sh.warehouses;
                  return (
                    <option key={String(sh.id)} value={String(sh.id)}>
                      {String(sh.shipment_number)} ({formatShipmentStatus(String(sh.status))}
                      {(wh as { code?: string } | null)?.code ? ` · ${(wh as { code?: string }).code}` : ''})
                    </option>
                  );
                })}
              </select>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={pickScan}
                  onChange={(e) => setPickScan(e.target.value)}
                  placeholder="Scan IMEI / Serial to allocate"
                  className={`${INPUT_CLASS} font-mono-tabular flex-1`}
                />
                <Button type="submit" size="sm">
                  <ScanBarcode className="h-4 w-4" />
                  <span>Pick Unit</span>
                </Button>
              </div>
            </form>
            )}

            <div className={canPick ? 'mt-5 border-t border-line pt-4' : ''}>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                <KeyRound className="h-3.5 w-3.5 text-accent" />
                <span>Hub Pickup PIN &amp; Cargo Handover</span>
              </div>
              <div className="mt-3 space-y-2.5">
                {(data?.shipments ?? []).map((sh) => {
                  const wh = Array.isArray(sh.warehouses) ? sh.warehouses[0] : sh.warehouses;
                  return (
                    <div key={sh.id} className="space-y-2 rounded-xl border border-line p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono-tabular font-semibold text-ink">{sh.shipment_number}</span>
                          <span className="ml-2 text-ink-muted">{formatDeliveryMode(sh.fulfillment_type)}</span>
                          {(wh as { name?: string } | null)?.name && (
                            <span className="ml-2 text-accent">· {(wh as { name?: string }).name}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge tone="info">{formatShipmentStatus(sh.status)}</StatusBadge>
                          {sh.fulfillment_type === 'hub_pickup' && sh.status !== 'ready_for_pickup' && (
                            <Button size="sm" variant="secondary" onClick={() => void handleIssuePickupPin(sh)}>
                              Issue PIN
                            </Button>
                          )}
                        </div>
                      </div>

                      {sh.fulfillment_type !== 'hub_pickup' && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                          <Truck className="h-3.5 w-3.5 text-accent" />
                          <input
                            type="text"
                            value={carrierByShipment[sh.id] ?? sh.carrier_name ?? ''}
                            onChange={(e) =>
                              setCarrierByShipment((prev) => ({ ...prev, [sh.id]: e.target.value }))
                            }
                            placeholder="Carrier (e.g., GIG / Bonded Van)"
                            className="min-w-[140px] flex-1 rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            value={waybillByShipment[sh.id] ?? sh.waybill_number ?? ''}
                            onChange={(e) =>
                              setWaybillByShipment((prev) => ({ ...prev, [sh.id]: e.target.value }))
                            }
                            placeholder="Waybill #"
                            className="font-mono-tabular min-w-[120px] flex-1 rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs"
                          />
                          {sh.status !== 'dispatched' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handleDispatchWaybill(sh, 'dispatched')}
                            >
                              Mark Dispatched
                            </Button>
                          ) : (
                            <Button size="sm" onClick={() => void handleDispatchWaybill(sh, 'delivered')}>
                              Mark Delivered
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleVerifyPickupPin} className="mt-4 flex gap-2">
                <select
                  required
                  value={verifyPinShipmentId}
                  onChange={(e) => setVerifyPinShipmentId(e.target.value)}
                  className={`${SELECT_CLASS} flex-1`}
                >
                  <option value="">Select Shipment Ready for Pickup</option>
                  {(data?.shipments ?? [])
                    .filter((sh: { status: string }) => sh.status === 'ready_for_pickup')
                    .map((sh: { id: string; shipment_number: string }) => (
                      <option key={sh.id} value={sh.id}>
                        {sh.shipment_number}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={runnerPinInput}
                  onChange={(e) => setRunnerPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-Digit PIN"
                  className={`${INPUT_CLASS} font-mono-tabular w-28 text-center font-bold`}
                />
                <Button type="submit" size="sm">
                  Release
                </Button>
              </form>
            </div>
          </SectionCard>
        </div>
      )}

      {/* 2. MULTI-HUB WAREHOUSE BINS */}
      {wmsTab === 'bins' && (
        <div className="space-y-6">
          {hasPermission('wms:bin:manage') && (
            <SectionCard
              title={`Add Storage Bin to ${activeWarehouse?.name || 'Selected Warehouse'}`}
              description="Create dedicated vault safes, QA benches, repair shelves, or dispatch holding bins inside the selected hub."
            >
              <form onSubmit={handleAddBin} className="grid gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  value={newBinCode}
                  onChange={(e) => setNewBinCode(e.target.value)}
                  placeholder="Bin Code (e.g., ABJ-VAULT-B2)"
                  className={`${INPUT_CLASS} font-mono-tabular uppercase`}
                />
                <select
                  value={newBinZone}
                  onChange={(e) => setNewBinZone(e.target.value as typeof newBinZone)}
                  className={SELECT_CLASS}
                >
                  <option value="vault">Device Vault</option>
                  <option value="qa_bench">QA Bench</option>
                  <option value="repair_bay">Repair Bay</option>
                  <option value="dispatch_hold">Dispatch Hold</option>
                  <option value="rma_quarantine">Warranty Quarantine</option>
                  <option value="accessories_shelf">Accessories Shelf</option>
                </select>
                <input
                  type="text"
                  value={newBinDesc}
                  onChange={(e) => setNewBinDesc(e.target.value)}
                  placeholder="Shelf description"
                  className={INPUT_CLASS}
                />
                <Button type="submit">
                  <Plus className="h-4 w-4" />
                  <span>Add Bin</span>
                </Button>
              </form>
            </SectionCard>
          )}

          <SectionCard
            title={`${activeWarehouse?.name || 'Warehouse'} Bins (${visibleBins.length})`}
            description="Switch the hub selector at the top right to inspect bins in another city or warehouse."
          >
            {visibleBins.length === 0 ? (
              <p className="text-sm text-ink-muted">No bins configured for this warehouse yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {visibleBins.map((b) => (
                  <div key={b.id} className="rounded-xl border border-line bg-surface-soft p-3.5">
                    <div className="font-mono-tabular text-xs font-bold text-ink">{b.bin_code}</div>
                    <div className="mt-0.5 text-[11px] font-semibold uppercase text-accent">
                      {b.zone_type.replace(/_/g, ' ')}
                    </div>
                    <div className="mt-1 text-xs text-ink-muted">{b.description || 'Operational shelf'}</div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 3. INTER-HUB STOCK TRANSFERS */}
      {wmsTab === 'transfers' && (
        <div className="space-y-6">
          {hasPermission('wms:inventory:write') && (
            <SectionCard
              title="Move Stock Between Warehouses"
              description="Scan an available device IMEI or serial number to transfer it to another city hub. Choose In Transit to lock it from storefront sale until the receiving hub confirms arrival."
            >
              {(data?.warehouses ?? []).length < 2 ? (
                <FeedbackBanner tone="info">
                  Add a second warehouse under Staff, Warehouses &amp; Settings -&gt; Warehouses to transfer devices between locations.
                </FeedbackBanner>
              ) : (
                <form onSubmit={handleTransferUnit} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className={LABEL_CLASS}>Device IMEI or Serial</label>
                      <input
                        type="text"
                        required
                        value={transferScan}
                        onChange={(e) => setTransferScan(e.target.value)}
                        placeholder="Scan 15-digit IMEI or Serial"
                        className={`${INPUT_CLASS} font-mono-tabular`}
                      />
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>Destination Warehouse</label>
                      <select
                        required
                        value={transferDestWhId}
                        onChange={(e) => {
                          setTransferDestWhId(e.target.value);
                          setTransferDestBinId('');
                        }}
                        className={SELECT_CLASS}
                      >
                        <option value="">Choose Destination Hub</option>
                        {(data?.warehouses ?? []).map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name} ({w.city}, {w.state})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL_CLASS}>Destination Bin (Optional)</label>
                      <select
                        value={transferDestBinId}
                        onChange={(e) => setTransferDestBinId(e.target.value)}
                        className={SELECT_CLASS}
                      >
                        <option value="">Auto-select Default Vault Bin</option>
                        {destWarehouseBins.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.bin_code}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-muted">
                      <input
                        type="checkbox"
                        checked={transferInstant}
                        onChange={(e) => setTransferInstant(e.target.checked)}
                      />
                      <span>Complete immediately (device already physically arrived at destination)</span>
                    </label>
                    <Button type="submit">
                      <ArrowLeftRight className="h-4 w-4" />
                      <span>{transferInstant ? 'Move Device Now' : 'Dispatch Inter-Hub Transfer'}</span>
                    </Button>
                  </div>
                </form>
              )}
            </SectionCard>
          )}

          <SectionCard title={`Recent Inter-Hub Transfers (${data?.transfers.length ?? 0})`}>
            {(data?.transfers ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No warehouse transfers recorded yet.</p>
            ) : (
              <div className="divide-y divide-line text-sm">
                {(data?.transfers ?? []).map((tr) => {
                  const fromWh = Array.isArray(tr.from_warehouse) ? tr.from_warehouse[0] : tr.from_warehouse;
                  const toWh = Array.isArray(tr.to_warehouse) ? tr.to_warehouse[0] : tr.to_warehouse;
                  const unit = Array.isArray(tr.unit) ? tr.unit[0] : tr.unit;
                  return (
                    <div key={tr.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="font-mono-tabular font-semibold text-ink">
                          {unit?.imei_1 || unit?.serial_no || 'Serialized Unit'}
                        </div>
                        <div className="text-xs text-ink-muted">
                          {fromWh?.name || 'Origin'} -&gt; {toWh?.name || 'Destination'} ·{' '}
                          {new Date(tr.handed_over_at).toLocaleString('en-NG')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={tr.status === 'completed' ? 'success' : 'warning'}>
                          {tr.status === 'completed' ? 'Received' : 'In Transit'}
                        </StatusBadge>
                        {tr.status === 'in_transit' && hasPermission('wms:inventory:write') && (
                          <Button size="sm" onClick={() => void handleReceiveTransfer(tr.id)}>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Confirm Received</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 4. INTERNAL COMPANY ASSET REGISTER */}
      {wmsTab === 'assets' && canReadInventory && (
        <div className="space-y-6">
          {canManageAssets && (
            <SectionCard
              title={`Register Internal Equipment (${activeWarehouse?.name || 'Active Hub'})`}
              description="Track laptops, barcode scanners, 3uTools diagnostic PCs, label printers, and company phones separately from sellable wholesale stock."
            >
              <form onSubmit={handleAddCompanyAsset} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <input
                  type="text"
                  required
                  value={assetTag}
                  onChange={(e) => setAssetTag(e.target.value)}
                  placeholder="Asset Tag (MET-AST-01)"
                  className={`${INPUT_CLASS} font-mono-tabular uppercase`}
                />
                <input
                  type="text"
                  required
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="Equipment Name"
                  className={`${INPUT_CLASS} lg:col-span-2`}
                />
                <select
                  value={assetCategory}
                  onChange={(e) => setAssetCategory(e.target.value as typeof assetCategory)}
                  className={SELECT_CLASS}
                >
                  <option value="barcode_scanner">Barcode Scanner</option>
                  <option value="diagnostic_rig">QA Diagnostic PC / Rig</option>
                  <option value="laptop_pc">Staff Laptop / PC</option>
                  <option value="printer_labeler">Seal / Waybill Printer</option>
                  <option value="company_phone">Company Desk Phone</option>
                  <option value="power_inverter">Power / Inverter / Solar</option>
                  <option value="security_cctv">Security / CCTV</option>
                  <option value="furniture_other">Other Equipment</option>
                </select>
                <input
                  type="text"
                  value={assetSerial}
                  onChange={(e) => setAssetSerial(e.target.value)}
                  placeholder="Serial # (Optional)"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
                <Button type="submit">
                  <Plus className="h-4 w-4" />
                  <span>Register Asset</span>
                </Button>
                <input
                  type="text"
                  value={assetNotes}
                  onChange={(e) => setAssetNotes(e.target.value)}
                  placeholder="Assigned staff / custodian note (e.g., Issued to Abuja QA Desk)"
                  className={`${INPUT_CLASS} sm:col-span-2 lg:col-span-4`}
                />
                <input
                  type="text"
                  value={assetCostNaira}
                  onChange={(e) => setAssetCostNaira(e.target.value)}
                  placeholder="Purchase Cost NGN (Optional)"
                  className={`${INPUT_CLASS} font-mono-tabular lg:col-span-2`}
                />
              </form>
            </SectionCard>
          )}

          <SectionCard title={`Internal Company Assets (${data?.assets.length ?? 0})`}>
            {(data?.assets ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No internal company equipment registered yet.</p>
            ) : (
              <div className="divide-y divide-line text-xs">
                {(data?.assets ?? []).map((a: Record<string, unknown>) => {
                  const whRaw = a.warehouses as { name?: string } | Array<{ name?: string }> | null;
                  const wh = Array.isArray(whRaw) ? whRaw[0] : whRaw;
                  return (
                    <div key={String(a.id)} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="flex items-start gap-2.5">
                        <Laptop className="mt-0.5 h-4 w-4 text-accent" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-tabular font-bold text-ink">{String(a.asset_tag)}</span>
                            <span className="text-sm font-semibold text-ink">{String(a.name)}</span>
                            <StatusBadge tone="neutral">{String(a.category).replace(/_/g, ' ')}</StatusBadge>
                          </div>
                          <div className="mt-0.5 text-ink-muted">
                            {wh?.name || 'Head Office'}
                            {a.serial_number ? ` · S/N: ${String(a.serial_number)}` : ''}
                            {a.notes ? ` · ${String(a.notes)}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {canManageAssets ? (
                          <select
                            value={String(a.status)}
                            onChange={(ev) => void handleUpdateAssetStatus(String(a.id), ev.target.value)}
                            className="rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs text-ink"
                          >
                            <option value="assigned">Assigned</option>
                            <option value="spare">Spare</option>
                            <option value="in_repair">In Repair</option>
                            <option value="lost">Lost</option>
                            <option value="retired">Retired</option>
                          </select>
                        ) : (
                          <StatusBadge tone={a.status === 'assigned' ? 'success' : 'warning'}>
                            {String(a.status).replace(/_/g, ' ')}
                          </StatusBadge>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 5. LOT QUARANTINE */}
      {wmsTab === 'quarantine' && (
        <SectionCard
          title="Batch Lot Quarantine"
          description="Remove unsold units from a faulty batch from storefront availability across all hubs and flag already-dispatched units."
        >
          <form onSubmit={handleLotQuarantine} className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              value={grnId}
              onChange={(e) => setGrnId(e.target.value)}
              placeholder="Batch / GRN Reference ID"
              className={`${INPUT_CLASS} font-mono-tabular`}
            />
            <input
              type="text"
              required
              value={quarantineReason}
              onChange={(e) => setQuarantineReason(e.target.value)}
              placeholder="Reason for quarantine"
              className={INPUT_CLASS}
            />
            <Button type="submit" variant="danger">
              Quarantine Unsold Batch
            </Button>
          </form>
        </SectionCard>
      )}
    </div>
  );
};
