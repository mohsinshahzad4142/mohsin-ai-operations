import type { OrderConfirmationEmailDraft, OrderProposalSnapshot } from './types.ts';

export function isEmailProviderConfigured(): boolean {
  const smtpHost = process.env.SMTP_HOST?.trim() ?? '';
  const smtpUser = process.env.SMTP_USER?.trim() ?? '';
  const resendKey = process.env.RESEND_API_KEY?.trim() ?? '';
  const sendgridKey = process.env.SENDGRID_API_KEY?.trim() ?? '';
  return Boolean((smtpHost && smtpUser) || resendKey || sendgridKey);
}

export function buildOrderConfirmationEmailDraft(params: {
  orderNumber: string;
  orderStatus: string;
  currency: string;
  totalAmount: number;
  customerCompany: string;
  customerEmail: string | null;
  orderReference: string | null;
  expectedDeliveryDate: string | null;
  sourceFilename: string | null;
  proposal: OrderProposalSnapshot;
}): OrderConfirmationEmailDraft {
  const providerConfigured = isEmailProviderConfigured();

  const linesSummary = params.proposal.items
    .map((item, idx) => {
      const skuPart = item.sku ? `[${item.sku}] ` : '';
      const unitPart = item.unit ? ` ${item.unit}` : '';
      const pricePart =
        item.unit_price !== null
          ? ` @ ${params.currency} ${item.unit_price.toFixed(2)}`
          : '';
      return `  ${idx + 1}. ${skuPart}${item.product_name} — Qty: ${item.quantity}${unitPart}${pricePart}`;
    })
    .join('\n');

  const subject = `Order Confirmation ${params.orderNumber}${
    params.orderReference ? ` (Ref: ${params.orderReference})` : ''
  } — ${params.customerCompany}`;

  const bodyLines = [
    `Dear ${params.customerCompany} Purchasing Team,`,
    '',
    `Thank you for your order. Your order has been reviewed, validated, and registered in our system under order number ${params.orderNumber}.`,
    '',
    'Order Summary:',
    `- Order Number: ${params.orderNumber}`,
    `- Current Status: ${params.orderStatus}`,
    ...(params.orderReference ? [`- Customer PO Reference: ${params.orderReference}`] : []),
    ...(params.expectedDeliveryDate
      ? [`- Target Delivery Date: ${params.expectedDeliveryDate}`]
      : []),
    ...(params.sourceFilename ? [`- Source Document: ${params.sourceFilename}`] : []),
    `- Total Amount: ${params.currency} ${params.totalAmount.toFixed(2)}`,
    '',
    'Confirmed Line Items:',
    linesSummary,
    '',
    'Please reply to your account representative if any delivery or scheduling adjustments are needed.',
    '',
    'Best regards,',
    'Operations Team',
  ];

  return {
    recipientEmail: params.customerEmail ?? params.proposal.customer_email ?? null,
    recipientName: params.customerCompany,
    subject,
    body: bodyLines.join('\n'),
    generatedAt: new Date().toISOString(),
    providerConfigured,
    providerStatusMessage: providerConfigured
      ? 'Outbound email provider is configured on the server. Explicit user confirmation is required before sending.'
      : 'Email sending is currently unavailable because no SMTP or outbound email provider is configured on the server. Review and copy this draft manually.',
    sendStatus: providerConfigured
      ? 'Ready For Manual Review'
      : 'Draft Only (Provider Not Configured)',
  };
}
