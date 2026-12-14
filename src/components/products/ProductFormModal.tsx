import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { CreateProductInput, Product } from '../../types';
import {
  COMMON_CURRENCIES,
  COMMON_UNITS,
  validateProductInput,
} from '../../utilities/businessValidation';

interface ProductFormModalProps {
  open: boolean;
  product?: Product | null;
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (input: CreateProductInput) => Promise<void>;
}

export function ProductFormModal({
  open,
  product,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: ProductFormModalProps) {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('General');
  const [unit, setUnit] = useState('unit');
  const [currency, setCurrency] = useState('USD');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [stockQuantity, setStockQuantity] = useState('0');
  const [minimumStockLevel, setMinimumStockLevel] = useState('10');
  const [isActive, setIsActive] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSku(product?.sku ?? '');
    setName(product?.name ?? '');
    setDescription(product?.description ?? '');
    setCategory(product?.category ?? 'General');
    setUnit(product?.unit ?? 'unit');
    setCurrency(product?.currency ?? 'USD');
    setPurchasePrice(product ? String(product.purchase_price) : '0');
    setSellingPrice(product ? String(product.selling_price) : '0');
    setStockQuantity(product ? String(product.stock_quantity) : '0');
    setMinimumStockLevel(product ? String(product.minimum_stock_level) : '10');
    setIsActive(product?.is_active ?? true);
    setValidationError(null);
  }, [open, product]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedPurchase = Number(purchasePrice);
    const parsedSelling = Number(sellingPrice);
    const parsedStock = product ? product.stock_quantity : Number(stockQuantity);
    const parsedMin = Number(minimumStockLevel);

    const input: CreateProductInput = {
      sku: sku.trim(),
      name: name.trim(),
      description: description.trim() || undefined,
      category: category.trim() || 'General',
      unit: unit.trim() || 'unit',
      currency: currency.trim().toUpperCase(),
      purchasePrice: parsedPurchase,
      sellingPrice: parsedSelling,
      stockQuantity: parsedStock,
      minimumStockLevel: parsedMin,
      isActive,
    };

    const err = validateProductInput(input);
    if (err) {
      setValidationError(err);
      return;
    }

    setValidationError(null);
    await onSubmit(input);
  };

  const displayError = validationError ?? serverError;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={() => !isSubmitting && onClose()}
        aria-hidden="true"
      />
      <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-800 bg-[#0D1424] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <div>
            <h2 id="product-modal-title" className="text-lg font-semibold text-slate-50">
              {product ? 'Edit Product' : 'Add Product'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {product
                ? 'Update SKU pricing, category, and reorder thresholds. Stock quantities are adjusted via the Inventory ledger.'
                : 'Add a product SKU to your organization catalog and optionally record opening inventory.'}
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

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {displayError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {displayError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prod-sku" className="block text-xs font-medium text-slate-300">
                SKU *
              </label>
              <input
                id="prod-sku"
                type="text"
                required
                maxLength={60}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="SKU-IND-400"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prod-name" className="block text-xs font-medium text-slate-300">
                Product Name *
              </label>
              <input
                id="prod-name"
                type="text"
                required
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Heavy-Duty Pallet Wrap 18in"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prod-category" className="block text-xs font-medium text-slate-300">
                Category *
              </label>
              <input
                id="prod-category"
                type="text"
                required
                maxLength={80}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Packaging & Fulfillment"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="prod-unit" className="block text-xs font-medium text-slate-300">
                  Unit *
                </label>
                <select
                  id="prod-unit"
                  value={COMMON_UNITS.includes(unit as (typeof COMMON_UNITS)[number]) ? unit : 'unit'}
                  onChange={(e) => setUnit(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  {COMMON_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="prod-currency" className="block text-xs font-medium text-slate-300">
                  Currency *
                </label>
                <select
                  id="prod-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  {COMMON_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="prod-purchase" className="block text-xs font-medium text-slate-300">
                Purchase Price ({currency}) *
              </label>
              <input
                id="prod-purchase"
                type="number"
                step="0.01"
                min="0"
                required
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prod-selling" className="block text-xs font-medium text-slate-300">
                Selling Price ({currency}) *
              </label>
              <input
                id="prod-selling"
                type="number"
                step="0.01"
                min="0"
                required
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>

            {!product && (
              <div>
                <label htmlFor="prod-stock" className="block text-xs font-medium text-slate-300">
                  Opening Stock Quantity
                </label>
                <input
                  id="prod-stock"
                  type="number"
                  step="1"
                  min="0"
                  required
                  value={stockQuantity}
                  onChange={(e) => setStockQuantity(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="prod-min-stock" className="block text-xs font-medium text-slate-300">
                Minimum Stock Level (Alert Threshold) *
              </label>
              <input
                id="prod-min-stock"
                type="number"
                step="1"
                min="0"
                required
                value={minimumStockLevel}
                onChange={(e) => setMinimumStockLevel(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prod-description" className="block text-xs font-medium text-slate-300">
              Description
            </label>
            <textarea
              id="prod-description"
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Packaging specs, dimensions, or supplier notes..."
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-700 bg-[#070B14] text-blue-600 focus:ring-blue-500"
            />
            <span>Active in catalog (available for selection on new orders)</span>
          </label>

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
              {isSubmitting ? 'Saving...' : product ? 'Save Changes' : 'Create Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
