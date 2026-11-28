import React, { createContext, useCallback, useContext, useState } from 'react';
import type { CartItem, Medicine } from '../types';

interface CartContextValue {
  items: CartItem[];
  totalItems: number;
  subtotal: number;
  tax: number;
  shippingFee: number;
  totalAmount: number;
  requiresPrescription: boolean;
  lastAddedMessage: string | null;
  addItem: (medicine: Medicine, quantity?: number) => { ok: boolean; message?: string };
  updateQuantity: (medicineId: number, quantity: number) => void;
  removeItem: (medicineId: number) => void;
  clearCart: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [lastAddedMessage, setLastAddedMessage] = useState<string | null>(null);

  const addItem = useCallback((medicine: Medicine, quantity = 1) => {
    if (medicine.availableQuantity <= 0) {
      return { ok: false, message: 'No non-expired stock currently available.' };
    }
    let result: { ok: boolean; message?: string } = { ok: true };
    setItems((prev) => {
      const existing = prev.find((i) => i.medicine.id === medicine.id);
      const currentQty = existing ? existing.quantity : 0;
      const nextQty = currentQty + quantity;
      if (nextQty > medicine.availableQuantity) {
        result = {
          ok: false,
          message: `Only ${medicine.availableQuantity} non-expired units available in warehouse.`,
        };
        return prev;
      }
      if (existing) {
        return prev.map((i) =>
          i.medicine.id === medicine.id ? { medicine, quantity: nextQty } : i
        );
      }
      return [...prev, { medicine, quantity }];
    });

    if (result.ok) {
      setLastAddedMessage(`Added ${quantity} × ${medicine.name} to cart`);
      setTimeout(() => setLastAddedMessage(null), 2600);
    }
    return result;
  }, []);

  const updateQuantity = useCallback((medicineId: number, quantity: number) => {
    if (quantity <= 0) {
      setItems((prev) => prev.filter((i) => i.medicine.id !== medicineId));
      return;
    }
    setItems((prev) =>
      prev.map((i) => {
        if (i.medicine.id !== medicineId) return i;
        const clamped = Math.min(quantity, Math.max(1, i.medicine.availableQuantity));
        return { ...i, quantity: clamped };
      })
    );
  }, []);

  const removeItem = useCallback((medicineId: number) => {
    setItems((prev) => prev.filter((i) => i.medicine.id !== medicineId));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = Number(items.reduce((sum, i) => sum + i.medicine.unitPrice * i.quantity, 0).toFixed(2));
  const tax = Number((subtotal * 0.05).toFixed(2));
  const shippingFee = subtotal === 0 ? 0 : subtotal >= 100 ? 0 : 8.5;
  const totalAmount = Number((subtotal + tax + shippingFee).toFixed(2));
  const requiresPrescription = items.some((i) => i.medicine.prescriptionRequired);

  return (
    <CartContext.Provider
      value={{
        items,
        totalItems,
        subtotal,
        tax,
        shippingFee,
        totalAmount,
        requiresPrescription,
        lastAddedMessage,
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
