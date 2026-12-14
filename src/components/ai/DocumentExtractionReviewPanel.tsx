import { useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileText,
  GitBranch,
  HelpCircle,
  Mail,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { StatusIndicator, type SemanticTone } from '../ui/StatusIndicator';
import { SurfaceCard } from '../ui/SurfaceCard';
import { ValidationReportPanel, getWorkflowStageTone } from './ValidationReportPanel';
import type {
  DocumentDetailResponse,
  DocumentProcessingStatus,
  WorkflowValidationBundleResponse,
} from '../../types';
import { formatDateTime, formatNumber } from '../../utilities/formatters';

interface DocumentExtractionReviewPanelProps {
  detail: DocumentDetailResponse;
  canOperate: boolean;
  isRetrying: boolean;
  isDownloading: boolean;
  onRetry: (documentId: string) => void;
  onDownloadPdf: (documentId: string, filename: string) => void;
  validationBundle: WorkflowValidationBundleResponse | null;
  isValidationLoading: boolean;
  isRunningValidation: boolean;
  onRunValidation: (documentId: string, forceRerun: boolean) => void;
  onRetryValidationExecution: (executionId: string) => void;
  onSubmitForApproval?: (documentId: string) => void;
  isSubmittingApproval?: boolean;
  submittedApprovalId?: string | null;
  onOpenApprovals?: () => void;
}

export function getDocumentStatusTone(status: DocumentProcessingStatus): SemanticTone {
  switch (status) {
    case 'Extracted':
      return 'success';
    case 'Needs Review':
      return 'warning';
    case 'Processing':
    case 'Pending':
    case 'Uploaded':
      return 'info';
    case 'Failed':
      return 'danger';
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentExtractionReviewPanel({
  detail,
  canOperate,
  isRetrying,
  isDownloading,
  onRetry,
  onDownloadPdf,
  validationBundle,
  isValidationLoading,
  isRunningValidation,
  onRunValidation,
  onRetryValidationExecution,
  onSubmitForApproval,
  isSubmittingApproval,
  submittedApprovalId,
  onOpenApprovals,
}: DocumentExtractionReviewPanelProps) {
  const [activeSubTab, setActiveSubTab] = useState<
    'structured' | 'validation' | 'source' | 'events'
  >('structured');

  const { document, emailSource, extraction, events, hasDownloadableFile } = detail;
  const extracted = extraction?.extracted_data ?? null;
  const extractionReady =
    Boolean(extracted) &&
    (document.processing_status === 'Extracted' ||
      document.processing_status === 'Needs Review');

  const canRetry =
    canOperate &&
    document.processing_status !== 'Processing' &&
    document.failure_code !== 'PDF_NO_EXTRACTABLE_TEXT' &&
    document.failure_code !== 'PDF_MALFORMED';

  return (
    <SurfaceCard
      title={document.original_filename}
      subtitle={`Source: ${document.source_type.toUpperCase()} · ${formatBytes(document.file_size)}${
        document.page_count ? ` · ${document.page_count} pages` : ''
      } · Uploaded ${formatDateTime(document.created_at)}`}
      headerAction={
        <div className="flex flex-wrap items-center gap-2">
          <StatusIndicator
            label={document.processing_status}
            tone={getDocumentStatusTone(document.processing_status)}
          />
          {validationBundle?.execution && (
            <StatusIndicator
              label={`Validation: ${validationBundle.execution.status}`}
              tone={getWorkflowStageTone(validationBundle.execution.status)}
            />
          )}
          {canOperate && extractionReady && (
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('validation');
                onRunValidation(document.id, Boolean(validationBundle?.execution));
              }}
              disabled={isRunningValidation}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isRunningValidation
                  ? 'Validating...'
                  : validationBundle?.execution
                    ? 'Re-run Validation'
                    : 'Run Validation'}
              </span>
            </button>
          )}
          {hasDownloadableFile && (
            <button
              type="button"
              onClick={() => onDownloadPdf(document.id, document.original_filename)}
              disabled={isDownloading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isDownloading ? 'Downloading...' : 'Download PDF'}</span>
            </button>
          )}
          {canRetry && (
            <button
              type="button"
              onClick={() => onRetry(document.id)}
              disabled={isRetrying}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/20 px-3 py-1.5 text-xs font-medium text-blue-200 transition-colors hover:bg-blue-600/30 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRetrying ? 'Retrying...' : 'Retry Extraction'}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3.5 text-xs text-amber-100/90">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div>
              <p className="font-semibold text-amber-200">
                Read-Only Unverified Extraction Preview
              </p>
              <p className="mt-0.5 text-amber-100/80">
                Extracted customer details, SKUs, quantities, and unit prices are unverified AI
                extractions. Run Validation and submit through the Human Approval Center before
                creating orders or reserving inventory.
              </p>
            </div>
          </div>
        </div>

        {document.processing_status === 'Failed' && document.failure_message && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/35 bg-rose-950/25 p-3.5 text-xs text-rose-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <div>
                <p className="font-semibold text-rose-200">
                  Extraction Failed{document.failure_code ? ` (${document.failure_code})` : ''}
                </p>
                <p className="mt-0.5 text-rose-100/85">{document.failure_message}</p>
              </div>
            </div>
          </div>
        )}

        <div
          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0A101E] p-1"
          role="tablist"
          aria-label="Extraction inspection view"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'structured'}
            onClick={() => setActiveSubTab('structured')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'structured'
                ? 'bg-[#17233B] text-blue-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Extracted Order Data
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'validation'}
            onClick={() => setActiveSubTab('validation')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'validation'
                ? 'bg-[#17233B] text-blue-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Validation & Workflow
            {validationBundle?.report
              ? ` (${validationBundle.report.overall_status})`
              : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'source'}
            onClick={() => setActiveSubTab('source')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'source'
                ? 'bg-[#17233B] text-blue-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Source Content & Traceability
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'events'}
            onClick={() => setActiveSubTab('events')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSubTab === 'events'
                ? 'bg-[#17233B] text-blue-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Processing Timeline ({events.length})
          </button>
        </div>

        {activeSubTab === 'validation' && (
          <ValidationReportPanel
            bundle={validationBundle}
            isLoading={isValidationLoading}
            isRunningValidation={isRunningValidation}
            canOperate={canOperate}
            extractionReady={extractionReady}
            onRunValidation={(forceRerun) => onRunValidation(document.id, forceRerun)}
            onRetryExecution={onRetryValidationExecution}
            onSubmitForApproval={onSubmitForApproval}
            isSubmittingApproval={isSubmittingApproval}
            submittedApprovalId={submittedApprovalId}
            onOpenApprovals={onOpenApprovals}
          />
        )}

        {activeSubTab === 'structured' && extracted && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                Extraction Version{' '}
                <span className="font-mono text-slate-200">v{extraction?.extraction_version}</span>{' '}
                · Model <span className="font-mono text-slate-200">{extraction?.model_name}</span>
              </span>
              <span className="font-mono text-slate-300">{extracted.verification_status}</span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-4 space-y-2 text-xs">
                <h3 className="font-semibold text-slate-200">Extracted Customer Details</h3>
                <dl className="grid grid-cols-3 gap-x-2 gap-y-1.5">
                  <dt className="text-slate-400">Company</dt>
                  <dd className="col-span-2 text-slate-100">
                    {extracted.customer_information.company_name ?? 'Missing'}
                  </dd>
                  <dt className="text-slate-400">Contact</dt>
                  <dd className="col-span-2 text-slate-200">
                    {extracted.customer_information.contact_name ?? '—'}
                  </dd>
                  <dt className="text-slate-400">Email</dt>
                  <dd className="col-span-2 font-mono text-slate-200">
                    {extracted.customer_information.email ?? '—'}
                  </dd>
                  <dt className="text-slate-400">Phone</dt>
                  <dd className="col-span-2 font-mono text-slate-200">
                    {extracted.customer_information.phone ?? '—'}
                  </dd>
                  <dt className="text-slate-400">Customer Ref</dt>
                  <dd className="col-span-2 font-mono text-slate-200">
                    {extracted.customer_information.customer_reference ?? '—'}
                  </dd>
                </dl>
                {extracted.customer_information.source_snippet && (
                  <p className="border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                    Source{extracted.customer_information.page_number ? ` (Page ${extracted.customer_information.page_number})` : ''}:{' '}
                    “{extracted.customer_information.source_snippet}”
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-4 space-y-2 text-xs">
                <h3 className="font-semibold text-slate-200">Order Header & Delivery</h3>
                <dl className="grid grid-cols-3 gap-x-2 gap-y-1.5">
                  <dt className="text-slate-400">Order Ref / PO</dt>
                  <dd className="col-span-2 font-mono text-slate-100">
                    {extracted.order_reference ?? 'Missing'}
                  </dd>
                  <dt className="text-slate-400">Order Date</dt>
                  <dd className="col-span-2 font-mono text-slate-200">
                    {extracted.order_date ?? '—'}
                  </dd>
                  <dt className="text-slate-400">Requested Delivery</dt>
                  <dd className="col-span-2 font-mono text-slate-200">
                    {extracted.requested_delivery_date ?? '—'}
                  </dd>
                  <dt className="text-slate-400">Currency</dt>
                  <dd className="col-span-2 font-mono text-slate-200">
                    {extracted.currency ?? 'Unspecified'}
                  </dd>
                  <dt className="text-slate-400">Discount / Tax</dt>
                  <dd className="col-span-2 text-slate-200">
                    {[extracted.discount_summary, extracted.tax_summary].filter(Boolean).join(' · ') ||
                      '—'}
                  </dd>
                  <dt className="text-slate-400">Delivery Address</dt>
                  <dd className="col-span-2 text-slate-200">
                    {extracted.delivery_address ?? '—'}
                  </dd>
                  <dt className="text-slate-400">Delivery Notes</dt>
                  <dd className="col-span-2 text-slate-200">
                    {extracted.delivery_instructions ?? '—'}
                  </dd>
                </dl>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <h3 className="font-semibold text-slate-200">
                  Extracted Line Items ({extracted.items.length})
                </h3>
                <span className="text-slate-400">Unverified quantities, SKUs & prices</span>
              </div>
              {extracted.items.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800 bg-[#0A101E] p-4 text-xs text-slate-400">
                  No line items were extracted from this source document.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-800/80 bg-[#0A101E]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-slate-400">
                        <th className="px-3 py-2.5 font-medium">Product Description</th>
                        <th className="px-3 py-2.5 font-medium">Extracted SKU</th>
                        <th className="px-3 py-2.5 text-right font-medium">Qty</th>
                        <th className="px-3 py-2.5 text-right font-medium">Unit Price</th>
                        <th className="px-3 py-2.5 font-medium">Discount</th>
                        <th className="px-3 py-2.5 font-medium">Tax</th>
                        <th className="px-3 py-2.5 text-right font-medium">Line Total</th>
                        <th className="px-3 py-2.5 font-medium">Source Reference</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {extracted.items.map((item, idx) => (
                        <tr key={idx} className="align-top">
                          <td className="px-3 py-2.5 text-slate-100">
                            {item.product_name ?? 'Unspecified item'}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-slate-200">
                            {item.sku ?? 'Not stated'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-100">
                            {item.quantity !== null
                              ? `${formatNumber(item.quantity)} ${item.unit ?? ''}`.trim()
                              : 'Missing'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-200">
                            {item.unit_price !== null
                              ? `${extracted.currency ? `${extracted.currency} ` : ''}${item.unit_price.toFixed(2)}`
                              : 'Not stated'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-300">{item.discount ?? '—'}</td>
                          <td className="px-3 py-2.5 text-slate-300">{item.tax ?? '—'}</td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-200">
                            {item.line_total !== null
                              ? `${extracted.currency ? `${extracted.currency} ` : ''}${item.line_total.toFixed(2)}`
                              : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-400 max-w-xs">
                            {item.page_number ? (
                              <span className="font-mono text-slate-300">P.{item.page_number} · </span>
                            ) : null}
                            <span>“{item.source_text}”</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {extracted.field_sources.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-200">
                  Field Traceability & Normalized Values
                </h3>
                <div className="overflow-x-auto rounded-lg border border-slate-800/80 bg-[#0A101E]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-slate-400">
                        <th className="px-3 py-2 font-medium">Field</th>
                        <th className="px-3 py-2 font-medium">Original Value</th>
                        <th className="px-3 py-2 font-medium">Normalized</th>
                        <th className="px-3 py-2 font-medium">Source Snippet</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {extracted.field_sources.map((fs, idx) => (
                        <tr key={`${fs.field_name}-${idx}`} className="align-top">
                          <td className="px-3 py-2 font-medium text-slate-200">{fs.field_name}</td>
                          <td className="px-3 py-2 text-slate-300">{fs.original_value ?? '—'}</td>
                          <td className="px-3 py-2 font-mono text-slate-200">
                            {fs.normalized_value ?? '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-400">
                            {fs.page_number ? (
                              <span className="font-mono text-slate-300">P.{fs.page_number} · </span>
                            ) : null}
                            {fs.source_snippet}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {(extracted.missing_fields.length > 0 || extracted.warnings.length > 0) && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {extracted.missing_fields.length > 0 && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                      <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Missing Fields ({extracted.missing_fields.length})</span>
                    </div>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-rose-100/90">
                      {extracted.missing_fields.map((field, idx) => (
                        <li key={idx}>{field}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {extracted.warnings.length > 0 && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Extraction Warnings ({extracted.warnings.length})</span>
                    </div>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-amber-100/90">
                      {extracted.warnings.map((warning, idx) => (
                        <li key={idx}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {extracted.additional_notes && (
              <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3 text-xs text-slate-300">
                <p className="font-semibold text-slate-200">Additional Notes</p>
                <p className="mt-1">{extracted.additional_notes}</p>
              </div>
            )}
          </div>
        )}

        {activeSubTab === 'structured' && !extracted && (
          <div className="rounded-lg border border-dashed border-slate-800 bg-[#0A101E] p-6 text-center text-xs text-slate-400">
            No structured extraction payload is stored for this document yet.
          </div>
        )}

        {activeSubTab === 'source' && (
          <div className="space-y-4">
            {emailSource && (
              <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-4 text-xs space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-slate-200">
                  <Mail className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                  <span>Ingested Email Headers</span>
                </div>
                <p className="text-slate-300">
                  <span className="text-slate-400">Subject:</span>{' '}
                  {emailSource.subject ?? 'Not provided'}
                </p>
                <p className="font-mono text-slate-300">
                  <span className="font-sans text-slate-400">From:</span>{' '}
                  {emailSource.sender_email ?? 'Not provided'}
                </p>
                {emailSource.recipient_information && (
                  <p className="text-slate-300">
                    <span className="text-slate-400">To:</span> {emailSource.recipient_information}
                  </p>
                )}
                {emailSource.received_at && (
                  <p className="font-mono text-slate-300">
                    <span className="font-sans text-slate-400">Received:</span>{' '}
                    {formatDateTime(emailSource.received_at)}
                  </p>
                )}
                {emailSource.external_message_ref && (
                  <p className="font-mono text-slate-300">
                    <span className="font-sans text-slate-400">Message Ref:</span>{' '}
                    {emailSource.external_message_ref}
                  </p>
                )}
              </div>
            )}

            <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <FileText className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Extracted Raw Source Text</span>
              </div>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded border border-slate-800/60 bg-[#070B14] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                {extraction?.source_text ??
                  emailSource?.email_body ??
                  'Source text unavailable for this document.'}
              </pre>
            </div>
          </div>
        )}

        {activeSubTab === 'events' && (
          <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800/80 bg-[#0A101E]">
            {events.length === 0 ? (
              <p className="p-4 text-xs text-slate-400">No processing events recorded.</p>
            ) : (
              events.map((event) => (
                <div
                  key={event.id}
                  className="flex flex-col gap-1 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-mono font-medium text-slate-200">{event.event_type}</p>
                    {Object.keys(event.event_details ?? {}).length > 0 && (
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {Object.entries(event.event_details)
                          .map(([key, val]) => `${key}: ${String(val)}`)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {formatDateTime(event.created_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </SurfaceCard>
  );
}
