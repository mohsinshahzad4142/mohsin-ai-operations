import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { AdjustInventoryInput, Product } from '../../types';

interface StockAdjustmentModalProps {
  open: boolean;
  product: Product | null;
  defaultType?: 'Stock In' | 'Adjustment';
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (input: AdjustInventoryInput) => Promise<void>;
}

export function StockAdjustmentModal({
  open,
  product,
  defaultType = 'Stock In',
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: StockAdjustmentModalProps) {
  const [transactionType, setTransactionType] = useState<'Stock In' | 'Adjustment'>(defaultType);
  const [quantityInput, setQuantityInput] = useState('10');
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTransactionType(defaultType);
    setQuantityInput(defaultType === 'Stock In' ? '10' : '0');
    setReason('');
    setValidationError(null);
  }, [open, defaultType, product]);

  if (!open || !product) return null;

  const parsedDelta = Number(quantityInput);
  const validInteger = Number.isInteger(parsedDelta);
  const resultingStock = validInteger ? product.stock_quantity + parsedDelta : product.stock_quantity;
  const resultingAvailable = resultingStock - product.reserved_quantity;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!Number.isInteger(parsedDelta) || parsedDelta === 0) {
      setValidationError('Enter a non-zero integer quantity.');
      return;
    }
    if (transactionType === 'Stock In' && parsedDelta <= 0) {
      setValidationError('Stock In quantity must be greater than zero.');
      return;
    }
    if (resultingStock < 0) {
      setValidationError('Adjustment cannot reduce physical stock below zero.');
      return;
    }
    if (resultingStock < product.reserved_quantity) {
      setValidationError(
        `Physical stock cannot drop below reserved units (${product.reserved_quantity}).`
      );
      return;
    }
    if (reason.trim().length < 3) {
      setValidationError('Provide an operational reason (at least 3 characters).');
      return;
    }

    setValidationError(null);
    await onSubmit({
      productId: product.id,
      transactionType,
      quantityDelta: parsedDelta,
      reason: reason.trim(),
    });
  };

  const displayError = validationError ?? serverError;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-modal-title"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={() => !isSubmitting && onClose()}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg rounded-xl border border-slate-800 bg-[#0D1424] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <div>
            <h2 id="stock-modal-title" className="text-lg font-semibold text-slate-50">
              Adjust Inventory
            </h2>
            <p className="mt-0.5 font-mono text-xs text-slate-400">
              {product.sku} · {product.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-slate-800 bg-[#070B14] p-3 text-center">
          <div>
            <p className="text-[11px] text-slate-400">Physical Stock</p>
            <p className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
              {product.stock_quantity} {product.unit}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">Reserved</p>
            <p className="mt-1 font-mono text-sm font-semibold text-amber-300 tabular-nums">
              {product.reserved_quantity} {product.unit}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">Projected Available</p>
            <p
              className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                resultingAvailable < 0 ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {resultingAvailable} {product.unit}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {displayError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {displayError}
            </div>
          )}

          <div>
            <label htmlFor="adj-type" className="block text-xs font-medium text-slate-300">
              Operation Type
            </label>
            <select
              id="adj-type"
              value={transactionType}
              onChange={(e) => {
                const next = e.target.value as 'Stock In' | 'Adjustment';
                setTransactionType(next);
                if (next === 'Stock In' && Number(quantityInput) <= 0) {
                  setQuantityInput('10');
                }
              }}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="Stock In">Stock In (Supplier Receiving / Replenishment)</option>
              <option value="Adjustment">Adjustment (+/- Cycle Count / Shrinkage)</option>
            </select>
          </div>

          <div>
            <label htmlFor="adj-delta" className="block text-xs font-medium text-slate-300">
              {transactionType === 'Stock In'
                ? `Quantity Received (${product.unit}) *`
                : `Stock Delta (+ or - ${product.unit}) *`}
            </label>
            <input
              id="adj-delta"
              type="number"
              step="1"
              min={transactionType === 'Stock In' ? 1 : undefined}
              required
              value={quantityInput}
              onChange={(e) => setQuantityInput(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {transactionType === 'Adjustment'
                ? 'Use positive integers to add stock or negative integers (e.g., -5) to deduct damaged/lost units.'
                : 'Positive integer added directly to physical warehouse inventory.'}
            </p>
          </div>

          <div>
            <label htmlFor="adj-reason" className="block text-xs font-medium text-slate-300">
              Audit Reason *
            </label>
            <input
              id="adj-reason"
              type="text"
              required
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                transactionType === 'Stock In'
                  ? 'PO #8841 vendor delivery received at Dock A'
                  : 'Q4 warehouse cycle count reconciliation'
              }
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-800/80 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="inline-flex h-10 items-center rounded-lg border border-slate-800 bg-[#070B14] px-4 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {isSubmitting ? 'Applying...' : 'Confirm Stock Update'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
