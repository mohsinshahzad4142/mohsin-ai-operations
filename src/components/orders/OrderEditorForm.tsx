import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  CreateOrderInput,
  Customer,
  OrderLineItemInput,
  OrderSource,
  Product,
  UpdateDraftOrderInput,
} from '../../types';
import {
  COMMON_CURRENCIES,
  computeOrderLineTotal,
  computeOrderTotals,
  formatMoney,
  validateOrderDraftOrSubmit,
} from '../../utilities/businessValidation';
import { SurfaceCard } from '../ui/SurfaceCard';

interface OrderEditorFormProps {
  mode: 'create' | 'edit-draft';
  customers: Customer[];
  products: Product[];
  initialValues?: {
    customerId: string;
    orderDate: string;
    expectedDeliveryDate: string;
    currency: string;
    source: OrderSource;
    taxAmount: number;
    discountAmount: number;
    notes: string;
    items: OrderLineItemInput[];
  };
  isSubmitting: boolean;
  serverError: string | null;
  onCancel: () => void;
  onSubmitCreate?: (input: CreateOrderInput) => Promise<void>;
  onSubmitEdit?: (input: UpdateDraftOrderInput) => Promise<void>;
}

const DEFAULT_ROW: OrderLineItemInput = {
  productId: '',
  quantity: 1,
  unitPrice: 0,
  discount: 0,
};

export function OrderEditorForm({
  mode,
  customers,
  products,
  initialValues,
  isSubmitting,
  serverError,
  onCancel,
  onSubmitCreate,
  onSubmitEdit,
}: OrderEditorFormProps) {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [customerId, setCustomerId] = useState(initialValues?.customerId ?? '');
  const [orderDate, setOrderDate] = useState(initialValues?.orderDate ?? todayIso);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(
    initialValues?.expectedDeliveryDate ?? ''
  );
  const [currency, setCurrency] = useState(initialValues?.currency ?? 'USD');
  const [source, setSource] = useState<OrderSource>(initialValues?.source ?? 'Manual');
  const [taxAmount, setTaxAmount] = useState(String(initialValues?.taxAmount ?? 0));
  const [discountAmount, setDiscountAmount] = useState(
    String(initialValues?.discountAmount ?? 0)
  );
  const [notes, setNotes] = useState(initialValues?.notes ?? '');
  const [items, setItems] = useState<OrderLineItemInput[]>(
    initialValues?.items?.length ? initialValues.items : [{ ...DEFAULT_ROW }]
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialValues) return;
    setCustomerId(initialValues.customerId);
    setOrderDate(initialValues.orderDate);
    setExpectedDeliveryDate(initialValues.expectedDeliveryDate);
    setCurrency(initialValues.currency);
    setSource(initialValues.source);
    setTaxAmount(String(initialValues.taxAmount));
    setDiscountAmount(String(initialValues.discountAmount));
    setNotes(initialValues.notes);
    setItems(initialValues.items.length ? initialValues.items : [{ ...DEFAULT_ROW }]);
  }, [initialValues]);

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const currencyMatchedProducts = useMemo(
    () => products.filter((p) => p.currency === currency),
    [products, currency]
  );

  const parsedTax = Number(taxAmount || 0);
  const parsedDiscount = Number(discountAmount || 0);
  const totals = useMemo(
    () =>
      computeOrderTotals({
        items,
        taxAmount: Number.isFinite(parsedTax) ? parsedTax : 0,
        discountAmount: Number.isFinite(parsedDiscount) ? parsedDiscount : 0,
      }),
    [items, parsedTax, parsedDiscount]
  );

  const handleAddLine = () => {
    setItems((prev) => [...prev, { ...DEFAULT_ROW }]);
  };

  const handleRemoveLine = (index: number) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  };

  const handleSelectProduct = (index: number, nextProductId: string) => {
    const selected = productMap.get(nextProductId);
    setItems((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        return {
          ...row,
          productId: nextProductId,
          unitPrice: selected ? selected.selling_price : row.unitPrice,
        };
      })
    );
  };

  const handleUpdateRow = (index: number, patch: Partial<OrderLineItemInput>) => {
    setItems((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row))
    );
  };

  const runValidation = () => {
    const err = validateOrderDraftOrSubmit({
      customerId,
      orderDate,
      expectedDeliveryDate: expectedDeliveryDate || null,
      currency,
      taxAmount: parsedTax,
      discountAmount: parsedDiscount,
      notes,
      items,
    });
    if (err) {
      setValidationError(err);
      return false;
    }
    for (let i = 0; i < items.length; i += 1) {
      const p = productMap.get(items[i].productId);
      if (p && p.currency !== currency) {
        setValidationError(
          `Line ${i + 1}: product ${p.sku} is priced in ${p.currency}, which does not match order currency ${currency}.`
        );
        return false;
      }
    }
    setValidationError(null);
    return true;
  };

  const handleSubmit = async (e: FormEvent, targetStatus: 'Draft' | 'Pending') => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!runValidation()) return;

    if (mode === 'create' && onSubmitCreate) {
      await onSubmitCreate({
        customerId,
        status: targetStatus,
        source,
        orderDate,
        expectedDeliveryDate: expectedDeliveryDate || null,
        taxAmount: parsedTax,
        discountAmount: parsedDiscount,
        currency,
        notes: notes.trim() || undefined,
        items,
      });
    } else if (mode === 'edit-draft' && onSubmitEdit) {
      await onSubmitEdit({
        customerId,
        orderDate,
        expectedDeliveryDate: expectedDeliveryDate || null,
        taxAmount: parsedTax,
        discountAmount: parsedDiscount,
        notes: notes.trim() || undefined,
        items,
      });
    }
  };

  const displayError = validationError ?? serverError;

  return (
    <form onSubmit={(e) => void handleSubmit(e, 'Draft')} className="space-y-6">
      {displayError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          {displayError}
        </div>
      )}

      <SurfaceCard
        title="Order Header & Buyer Selection"
        subtitle="Select customer account, dates, currency, and intake source"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="order-customer" className="block text-xs font-medium text-slate-300">
              Customer *
            </label>
            <select
              id="order-customer"
              required
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            >
              <option value="">Select active customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.customer_code} — {c.company_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="order-date" className="block text-xs font-medium text-slate-300">
              Order Date *
            </label>
            <input
              id="order-date"
              type="date"
              required
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="order-delivery" className="block text-xs font-medium text-slate-300">
              Expected Delivery Date
            </label>
            <input
              id="order-delivery"
              type="date"
              value={expectedDeliveryDate}
              onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="order-currency" className="block text-xs font-medium text-slate-300">
              Currency
            </label>
            <select
              id="order-currency"
              disabled={mode === 'edit-draft'}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 disabled:opacity-60 focus:border-blue-500 focus:outline-none"
            >
              {COMMON_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {mode === 'create' && (
            <div>
              <label htmlFor="order-source" className="block text-xs font-medium text-slate-300">
                Intake Source
              </label>
              <select
                id="order-source"
                value={source}
                onChange={(e) => setSource(e.target.value as OrderSource)}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="Manual">Manual</option>
                <option value="Email">Email</option>
                <option value="PDF">PDF</option>
                <option value="API">API</option>
              </select>
            </div>
          )}
        </div>
      </SurfaceCard>

      <SurfaceCard
        title="Order Line Items"
        subtitle={`Showing active products priced in ${currency}`}
        headerAction={
          <button
            type="button"
            onClick={handleAddLine}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 text-xs font-medium text-blue-300 hover:bg-blue-600/25"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Line Item</span>
          </button>
        }
      >
        {currencyMatchedProducts.length === 0 ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
            No active products are priced in {currency}. Add active {currency} products in the
            Products catalog or switch order currency.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="hidden grid-cols-12 gap-3 px-2 text-[11px] font-medium text-slate-400 md:grid">
              <span className="col-span-5">Product (Available Stock)</span>
              <span className="col-span-2 text-right">Quantity</span>
              <span className="col-span-2 text-right">Unit Price</span>
              <span className="col-span-1 text-right">Discount</span>
              <span className="col-span-2 text-right">Line Total</span>
            </div>

            {items.map((row, idx) => {
              const selectedProd = productMap.get(row.productId);
              const available = selectedProd
                ? selectedProd.stock_quantity - selectedProd.reserved_quantity
                : null;
              const lineTotal = computeOrderLineTotal(row);

              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800/90 bg-[#070B14] p-3 md:grid-cols-12 md:items-center"
                >
                  <div className="md:col-span-5">
                    <label className="mb-1 block text-[11px] text-slate-400 md:hidden">
                      Product
                    </label>
                    <select
                      aria-label={`Line ${idx + 1} product`}
                      value={row.productId}
                      onChange={(e) => handleSelectProduct(idx, e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-800 bg-[#0D1424] px-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">Select product SKU...</option>
                      {currencyMatchedProducts.map((p) => {
                        const avail = p.stock_quantity - p.reserved_quantity;
                        return (
                          <option key={p.id} value={p.id}>
                            {p.sku} — {p.name} ({avail} {p.unit} avail)
                          </option>
                        );
                      })}
                    </select>
                    {selectedProd && available !== null && row.quantity > available && (
                      <p className="mt-1 text-[11px] text-amber-300">
                        Exceeds current available stock ({available} {selectedProd.unit}). Confirmation later requires sufficient stock.
                      </p>
                    )}
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] text-slate-400 md:hidden">
                      Quantity
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      aria-label={`Line ${idx + 1} quantity`}
                      value={row.quantity}
                      onChange={(e) =>
                        handleUpdateRow(idx, {
                          quantity: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                        })
                      }
                      className="h-9 w-full rounded-lg border border-slate-800 bg-[#0D1424] px-2.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] text-slate-400 md:hidden">
                      Unit Price ({currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`Line ${idx + 1} unit price`}
                      value={row.unitPrice}
                      onChange={(e) =>
                        handleUpdateRow(idx, {
                          unitPrice: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-9 w-full rounded-lg border border-slate-800 bg-[#0D1424] px-2.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="md:col-span-1">
                    <label className="mb-1 block text-[11px] text-slate-400 md:hidden">
                      Discount
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      aria-label={`Line ${idx + 1} discount`}
                      value={row.discount}
                      onChange={(e) =>
                        handleUpdateRow(idx, {
                          discount: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-9 w-full rounded-lg border border-slate-800 bg-[#0D1424] px-2 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 md:col-span-2 md:justify-end">
                    <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
                      {formatMoney(lineTotal, currency)}
                    </span>
                    <button
                      type="button"
                      disabled={items.length <= 1}
                      onClick={() => handleRemoveLine(idx)}
                      aria-label={`Remove line ${idx + 1}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-800 hover:text-rose-400 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SurfaceCard title="Order Notes & Fulfillment Instructions">
            <textarea
              rows={4}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Delivery dock instructions, PO reference numbers, or warehouse picking notes..."
              className="w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </SurfaceCard>
        </div>

        <SurfaceCard title="Order Financial Summary">
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span>Line Subtotal</span>
              <span className="font-mono font-medium tabular-nums">
                {formatMoney(totals.subtotal, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="order-discount" className="text-slate-400">
                Order Discount ({currency})
              </label>
              <input
                id="order-discount"
                type="number"
                min="0"
                step="0.01"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                className="h-8 w-28 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="order-tax" className="text-slate-400">
                Tax Amount ({currency})
              </label>
              <input
                id="order-tax"
                type="number"
                min="0"
                step="0.01"
                value={taxAmount}
                onChange={(e) => setTaxAmount(e.target.value)}
                className="h-8 w-28 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 pt-3 text-sm font-semibold text-slate-50">
              <span>Grand Total</span>
              <span className="font-mono tabular-nums text-blue-300">
                {formatMoney(totals.totalAmount, currency)}
              </span>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2.5 border-t border-slate-800/80 pt-4">
            {mode === 'create' ? (
              <>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={(e) => void handleSubmit(e, 'Pending')}
                  className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit as Pending Order'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-slate-700 bg-[#070B14] px-4 text-xs font-medium text-slate-200 hover:border-slate-600 disabled:opacity-50"
                >
                  {isSubmitting ? 'Saving...' : 'Save as Draft'}
                </button>
              </>
            ) : (
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {isSubmitting ? 'Saving Draft...' : 'Save Draft Changes'}
              </button>
            )}
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onCancel}
              className="inline-flex h-9 w-full items-center justify-center rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>
        </SurfaceCard>
      </div>
    </form>
  );
}
