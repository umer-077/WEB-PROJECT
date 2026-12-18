import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

const CartContext = createContext(null);
const storageKey = 'brew-house-basket';

export function buildCartLineKey(itemId, options = {}) {
  const opts = options || {};
  const normSize = String(opts.size || '').trim().toLowerCase();
  const size = (!normSize || normSize === 'regular' || normSize === 'medium') ? '' : normSize;
  const normMilk = String(opts.milk || '').trim().toLowerCase();
  const milk = (!normMilk || normMilk === 'regular' || normMilk === 'whole' || normMilk === 'full cream') ? '' : normMilk;
  const extraShot = opts.extraShot ? '1' : '0';
  const normSyrup = String(opts.syrup || '').trim().toLowerCase();
  const syrup = (!normSyrup || normSyrup === 'none') ? '' : normSyrup;
  const normAddOn = String(opts.addOn || '').trim().toLowerCase();
  const addOn = (!normAddOn || normAddOn === 'none') ? '' : normAddOn;
  const itemNote = String(opts.itemNote || '').trim().toLowerCase();
  return `${String(itemId || '')}::${[size, milk, extraShot, syrup, addOn, itemNote].join('|')}`;
}

function persistCart(next) {
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(next));
  } catch { /* storage may be unavailable */ }
}

function readCart() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
    if (!Array.isArray(raw)) return [];
    // Normalize legacy keys on hydrate and merge any duplicates seamlessly
    const merged = [];
    for (const line of raw) {
      if (!line || !line.id) continue;
      const lineKey = buildCartLineKey(line.id, line.options);
      const existing = merged.find((item) => item.lineKey === lineKey);
      if (existing) {
        existing.quantity += Number(line.quantity || 1);
      } else {
        merged.push({ ...line, lineKey, quantity: Number(line.quantity || 1) });
      }
    }
    return merged;
  } catch {
    return [];
  }
}

export function CartProvider({ children }) {
  const [lines, setLines] = useState(readCart);

  const add = useCallback((line) => {
    const normalizedKey = buildCartLineKey(line.id, line.options);
    const qtyToAdd = Math.max(1, Number(line.quantity || 1));
    const normalizedLine = { ...line, lineKey: normalizedKey, quantity: qtyToAdd };
    setLines((prev) => {
      const matching = prev.find((item) => item.lineKey === normalizedKey);
      const next = matching
        ? prev.map((item) => (
            item.lineKey === normalizedKey
              ? { ...item, quantity: item.quantity + qtyToAdd }
              : item
          ))
        : [...prev, normalizedLine];
      persistCart(next);
      return next;
    });
  }, []);

  const setQuantity = useCallback((lineKey, quantity) => {
    setLines((prev) => {
      const next = quantity < 1
        ? prev.filter((item) => item.lineKey !== lineKey)
        : prev.map((item) => (item.lineKey === lineKey ? { ...item, quantity } : item));
      persistCart(next);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setLines(() => {
      persistCart([]);
      return [];
    });
  }, []);

  const value = useMemo(() => ({ lines, add, setQuantity, clear }), [lines, add, setQuantity, clear]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside CartProvider');
  return context;
}
