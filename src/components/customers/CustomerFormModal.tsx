import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { CreateCustomerInput, Customer } from '../../types';
import { validateCustomerInput } from '../../utilities/businessValidation';

interface CustomerFormModalProps {
  open: boolean;
  customer?: Customer | null;
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (input: CreateCustomerInput) => Promise<void>;
}

export function CustomerFormModal({
  open,
  customer,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: CustomerFormModalProps) {
  const [customerCode, setCustomerCode] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCustomerCode(customer?.customer_code ?? '');
    setCompanyName(customer?.company_name ?? '');
    setContactName(customer?.contact_name ?? '');
    setEmail(customer?.email ?? '');
    setPhone(customer?.phone ?? '');
    setTaxNumber(customer?.tax_number ?? '');
    setBillingAddress(customer?.billing_address ?? '');
    setShippingAddress(customer?.shipping_address ?? '');
    setNotes(customer?.notes ?? '');
    setValidationError(null);
  }, [open, customer]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const input: CreateCustomerInput = {
      customerCode: customerCode.trim(),
      companyName: companyName.trim(),
      contactName: contactName.trim() || undefined,
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      taxNumber: taxNumber.trim() || undefined,
      billingAddress: billingAddress.trim() || undefined,
      shippingAddress: shippingAddress.trim() || undefined,
      notes: notes.trim() || undefined,
    };

    const err = validateCustomerInput(input);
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
      aria-labelledby="customer-modal-title"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={() => !isSubmitting && onClose()}
        aria-hidden="true"
      />
      <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-800 bg-[#0D1424] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <div>
            <h2 id="customer-modal-title" className="text-lg font-semibold text-slate-50">
              {customer ? 'Edit Customer' : 'Add Customer'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {customer
                ? 'Update buyer contact details, billing/shipping addresses, and tax information.'
                : 'Register a new B2B customer account scoped to your active organization.'}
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
              <label htmlFor="cust-code" className="block text-xs font-medium text-slate-300">
                Customer Code *
              </label>
              <input
                id="cust-code"
                type="text"
                required
                maxLength={40}
                value={customerCode}
                onChange={(e) => setCustomerCode(e.target.value)}
                placeholder="CUST-1001"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cust-company" className="block text-xs font-medium text-slate-300">
                Company Name *
              </label>
              <input
                id="cust-company"
                type="text"
                required
                maxLength={150}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Apex Wholesale Supply Co."
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cust-contact" className="block text-xs font-medium text-slate-300">
                Primary Contact Name
              </label>
              <input
                id="cust-contact"
                type="text"
                maxLength={120}
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Jordan Blake"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cust-email" className="block text-xs font-medium text-slate-300">
                Email Address
              </label>
              <input
                id="cust-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="purchasing@apexwholesale.com"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cust-phone" className="block text-xs font-medium text-slate-300">
                Phone Number
              </label>
              <input
                id="cust-phone"
                type="text"
                maxLength={50}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 (555) 234-8910"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cust-tax" className="block text-xs font-medium text-slate-300">
                Tax / VAT Number
              </label>
              <input
                id="cust-tax"
                type="text"
                maxLength={80}
                value={taxNumber}
                onChange={(e) => setTaxNumber(e.target.value)}
                placeholder="US-94-2819402"
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cust-billing" className="block text-xs font-medium text-slate-300">
                Billing Address
              </label>
              <textarea
                id="cust-billing"
                rows={2}
                maxLength={400}
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                placeholder="450 Commerce Pkwy, Suite 300, Chicago, IL 60601"
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="cust-shipping" className="block text-xs font-medium text-slate-300">
                Shipping Address
              </label>
              <textarea
                id="cust-shipping"
                rows={2}
                maxLength={400}
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="Receiving Dock B, 1200 Freight Way, Joliet, IL 60431"
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cust-notes" className="block text-xs font-medium text-slate-300">
              Account Notes
            </label>
            <textarea
              id="cust-notes"
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Preferred delivery window, payment terms, or special handling instructions..."
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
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
              {isSubmitting ? 'Saving...' : customer ? 'Save Changes' : 'Create Customer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
