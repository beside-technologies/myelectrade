import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ProductVariantRow, VatMode } from '../lib/database.types.ts';
import {
  calculateWholesaleCartTotals,
  type CartSelectionLine,
  type CartTotalsSummary,
} from '../lib/pricing.ts';

const CART_STORAGE_KEY = 'myelectrade_cart_v1';

interface CartContextValue {
  items: CartSelectionLine[];
  summary: CartTotalsSummary;
  setVariantQuantity: (variant: ProductVariantRow, productTitle: string, qty: number) => void;
  removeVariant: (variantId: string) => void;
  clearCart: () => void;
  getVariantQty: (variantId: string) => number;
}

const CartContext = createContext<CartContextValue | null>(null);

function readStoredCart(): CartSelectionLine[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartSelectionLine[]) : [];
  } catch {
    return [];
  }
}

export const CartProvider: React.FC<{ children: React.ReactNode; vatMode?: VatMode }> = ({
  children,
  vatMode = 'standard_7_5',
}) => {
  const [items, setItems] = useState<CartSelectionLine[]>(() => readStoredCart());

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore private storage restrictions
    }
  }, [items]);

  const setVariantQuantity = useCallback(
    (variant: ProductVariantRow, productTitle: string, nextQty: number) => {
      const clamped = Math.max(0, Math.min(Math.floor(nextQty), Math.max(0, variant.available_qty)));
      setItems((prev) => {
        const idx = prev.findIndex((i) => i.variant.id === variant.id);
        if (clamped <= 0) {
          return idx === -1 ? prev : prev.filter((i) => i.variant.id !== variant.id);
        }
        if (idx === -1) {
          return [...prev, { variant, productTitle, qty: clamped }];
        }
        const copy = [...prev];
        copy[idx] = { variant, productTitle, qty: clamped };
        return copy;
      });
    },
    []
  );

  const removeVariant = useCallback((variantId: string) => {
    setItems((prev) => prev.filter((i) => i.variant.id !== variantId));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const getVariantQty = useCallback(
    (variantId: string) => items.find((i) => i.variant.id === variantId)?.qty ?? 0,
    [items]
  );

  const summary = useMemo(
    () => calculateWholesaleCartTotals(items, { vatMode }),
    [items, vatMode]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      summary,
      setVariantQuantity,
      removeVariant,
      clearCart,
      getVariantQty,
    }),
    [items, summary, setVariantQuantity, removeVariant, clearCart, getVariantQty]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
