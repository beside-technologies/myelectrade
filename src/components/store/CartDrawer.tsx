import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingBag, Trash2, Users, X } from 'lucide-react';
import { useCart } from '../../context/CartContext.tsx';
import { canCheckoutDirectly, unitsNeededForDirectCheckout } from '../../lib/groupBuy.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { Button } from '../ui/Button.tsx';

export const CartDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { summary, removeVariant } = useCart();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Wholesale Cart">
      <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-accent" />
            <h2 className="text-base font-semibold text-ink">
              Your Order Cart ({summary.totalUnits})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {summary.lines.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface-soft">
                <ShoppingBag className="h-5 w-5 text-ink-muted" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-ink">Your cart is empty</h3>
              <p className="mt-1.5 max-w-xs text-sm text-ink-muted">
                Browse live smartphones, laptops, tablets, and accessories to build a wholesale lot.
              </p>
              <Link to="/catalog" onClick={onClose} className="mt-5">
                <Button size="sm">Shop Live Stock</Button>
              </Link>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {summary.lines.map((line) => (
                <div key={line.variant.id} className="flex items-start justify-between gap-3 py-4">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-ink">{line.productTitle}</div>
                    <div className="mt-0.5 text-xs text-ink-muted">
                      {line.variant.storage_label} · {line.variant.color_label} · {line.variant.grade}
                    </div>
                    <div className="mt-1 font-mono-tabular text-xs font-medium text-accent">
                      {line.qty} × {formatNairaFromKobo(line.effectiveUnitPriceKobo)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono-tabular text-sm font-semibold text-ink">
                      {formatNairaFromKobo(line.lineTotalKobo)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeVariant(line.variant.id)}
                      aria-label={`Remove ${line.variant.sku}`}
                      className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-soft hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {summary.lines.length > 0 && (
          <div className="border-t border-line bg-surface-soft px-5 py-4 space-y-3">
            {!canCheckoutDirectly(summary.totalUnits) && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                <div className="font-semibold">
                  Add {unitsNeededForDirectCheckout(summary.totalUnits)} more{' '}
                  {unitsNeededForDirectCheckout(summary.totalUnits) === 1 ? 'unit' : 'units'} for direct checkout (3-unit minimum)
                </div>
                <p className="mt-1 text-[11px] opacity-85">
                  Mix any products to reach 3 units, or use Group Buy for 1 or 2 units.
                </p>
                {summary.lines.length === 1 && (
                  <Link
                    to={`/group-buy?variant=${summary.lines[0].variant.id}&qty=${Math.min(2, summary.lines[0].qty)}`}
                    onClick={onClose}
                    className="mt-2 inline-flex items-center gap-1.5 font-semibold text-accent hover:underline"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Start Group Buy for this item</span>
                  </Link>
                )}
              </div>
            )}
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-ink-muted">
                <span>Subtotal</span>
                <span className="font-mono-tabular font-medium text-ink">
                  {formatNairaFromKobo(summary.subtotalKobo)}
                </span>
              </div>
              <div className="flex justify-between text-ink-muted">
                <span>VAT (7.5%)</span>
                <span className="font-mono-tabular font-medium text-ink">
                  {formatNairaFromKobo(summary.vatKobo)}
                </span>
              </div>
              <div className="flex justify-between border-t border-line pt-2 text-base font-bold text-ink">
                <span>Estimated Total</span>
                <span className="font-mono-tabular">{formatNairaFromKobo(summary.grandTotalKobo)}</span>
              </div>
            </div>
            <Link to="/app/cart" onClick={onClose} className="block">
              <Button className="w-full" size="lg">
                <span>Proceed to Checkout</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};
