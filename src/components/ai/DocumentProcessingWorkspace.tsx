import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  FileText,
  Mail,
  RefreshCw,
  Search,
  UploadCloud,
} from 'lucide-react';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { StatusIndicator } from '../ui/StatusIndicator';
import { SurfaceCard } from '../ui/SurfaceCard';
import { useToast } from '../ui/ToastProvider';
import { approvalsService } from '../../services/approvalsService';
import { documentsService } from '../../services/documentsService';
import { validationService } from '../../services/validationService';
import type {
  DocumentDetailResponse,
  DocumentListItem,
  OrganizationRole,
  WorkflowValidationBundleResponse,
} from '../../types';
import { cn, formatDateTime, formatNumber } from '../../utilities/formatters';
import {
  DocumentExtractionReviewPanel,
  getDocumentStatusTone,
} from './DocumentExtractionReviewPanel';

interface DocumentProcessingWorkspaceProps {
  organizationId: string;
  accessToken: string;
  activeRole: OrganizationRole | null;
  aiConfigured: boolean | null;
  onOpenApprovals?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentProcessingWorkspace({
  organizationId,
  accessToken,
  activeRole,
  aiConfigured,
  onOpenApprovals,
}: DocumentProcessingWorkspaceProps) {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canOperate =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [totalDocuments, setTotalDocuments] = useState(0);
  const [maxPdfBytes, setMaxPdfBytes] = useState(10 * 1024 * 1024);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [isDragging, setIsDragging] = useState(false);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [emailSubject, setEmailSubject] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [recipientInfo, setRecipientInfo] = useState('');
  const [receivedAt, setReceivedAt] = useState('');
  const [externalMessageRef, setExternalMessageRef] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [isSubmittingEmail, setIsSubmittingEmail] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<DocumentDetailResponse | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const [validationBundle, setValidationBundle] =
    useState<WorkflowValidationBundleResponse | null>(null);
  const [isValidationLoading, setIsValidationLoading] = useState(false);
  const [isRunningValidation, setIsRunningValidation] = useState(false);
  const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);
  const [submittedApprovalId, setSubmittedApprovalId] = useState<string | null>(null);

  const fetchDocuments = useCallback(async () => {
    if (!organizationId || !accessToken) {
      setIsLoadingList(false);
      return;
    }

    setIsLoadingList(true);
    setListError(null);
    try {
      const response = await documentsService.listDocuments({
        organizationId,
        accessToken,
        pageSize: 25,
        search: searchQuery,
        sourceType: sourceFilter,
        status: statusFilter,
      });
      setDocuments(response.items);
      setTotalDocuments(response.total);
      if (response.limits?.maxPdfUploadBytes) {
        setMaxPdfBytes(response.limits.maxPdfUploadBytes);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load document processing queue.';
      setListError(msg);
    } finally {
      setIsLoadingList(false);
    }
  }, [organizationId, accessToken, searchQuery, sourceFilter, statusFilter]);

  const fetchValidationBundle = useCallback(
    async (documentId: string) => {
      if (!organizationId || !accessToken) return;
      setIsValidationLoading(true);
      try {
        const bundle = await validationService.getDocumentValidation({
          organizationId,
          documentId,
          accessToken,
        });
        setValidationBundle(bundle);
      } catch {
        setValidationBundle(null);
      } finally {
        setIsValidationLoading(false);
      }
    },
    [organizationId, accessToken]
  );

  const fetchDocumentDetail = useCallback(
    async (documentId: string) => {
      if (!organizationId || !accessToken) return;
      setSelectedDocId(documentId);
      setIsLoadingDetail(true);
      setDetailError(null);
      setValidationBundle(null);
      setSubmittedApprovalId(null);
      try {
        const detail = await documentsService.getDocumentDetail({
          organizationId,
          documentId,
          accessToken,
        });
        setSelectedDetail(detail);
        void fetchValidationBundle(documentId);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to load document extraction details.';
        setDetailError(msg);
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [organizationId, accessToken, fetchValidationBundle]
  );

  useEffect(() => {
    setSelectedDocId(null);
    setSelectedDetail(null);
    setValidationBundle(null);
    setSubmittedApprovalId(null);
    void fetchDocuments();
  }, [fetchDocuments]);

  const handlePdfFile = async (file: File) => {
    if (!canOperate || isUploadingPdf) return;
    setUploadError(null);

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setUploadError('Only .pdf files are supported.');
      return;
    }
    if (file.size === 0) {
      setUploadError('The selected PDF file is empty (0 bytes).');
      return;
    }
    if (file.size > maxPdfBytes) {
      setUploadError(`PDF exceeds the ${formatBytes(maxPdfBytes)} limit.`);
      return;
    }

    setIsUploadingPdf(true);
    try {
      const result = await documentsService.uploadPdf({
        organizationId,
        accessToken,
        file,
      });

      setSelectedDocId(result.document.id);
      setValidationBundle(null);
      setSelectedDetail({
        document: result.document,
        emailSource: result.emailSource,
        extraction: result.extraction,
        events: result.events,
        hasDownloadableFile: Boolean(result.document.storage_path),
      });

      showToast({
        title: 'PDF extracted for review',
        description: result.duplicateWarning
          ? `${result.document.original_filename} processed (${result.duplicateWarning})`
          : `${result.document.original_filename} is ready for read-only extraction review.`,
        tone: result.document.processing_status === 'Extracted' ? 'success' : 'warning',
      });
      void fetchDocuments();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF upload & extraction failed.';
      setUploadError(msg);
      showToast({
        title: 'PDF processing did not complete',
        description: msg,
        tone: 'error',
      });
      void fetchDocuments();
    } finally {
      setIsUploadingPdf(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (!canOperate) return;
    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      void handlePdfFile(droppedFile);
    }
  };

  const handleEmailSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canOperate || isSubmittingEmail) return;
    setEmailError(null);

    setIsSubmittingEmail(true);
    try {
      const parsedIsoReceivedAt = receivedAt ? new Date(receivedAt).toISOString() : undefined;
      const result = await documentsService.ingestEmail({
        organizationId,
        accessToken,
        subject: emailSubject,
        senderEmail,
        recipientInformation: recipientInfo,
        emailBody,
        receivedAt: parsedIsoReceivedAt,
        externalMessageRef,
      });

      setSelectedDocId(result.document.id);
      setValidationBundle(null);
      setSelectedDetail({
        document: result.document,
        emailSource: result.emailSource,
        extraction: result.extraction,
        events: result.events,
        hasDownloadableFile: false,
      });

      showToast({
        title: 'Email extracted for review',
        description: `Order fields from "${emailSubject.trim() || 'Pasted Email'}" are ready for read-only review.`,
        tone: result.document.processing_status === 'Extracted' ? 'success' : 'warning',
      });

      setEmailSubject('');
      setSenderEmail('');
      setRecipientInfo('');
      setReceivedAt('');
      setExternalMessageRef('');
      setEmailBody('');
      void fetchDocuments();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Email extraction failed.';
      setEmailError(msg);
      showToast({
        title: 'Email ingestion failed',
        description: msg,
        tone: 'error',
      });
      void fetchDocuments();
    } finally {
      setIsSubmittingEmail(false);
    }
  };

  const handleRetry = async (documentId: string) => {
    if (!canOperate || retryingDocId) return;
    setRetryingDocId(documentId);
    try {
      const result = await documentsService.retryExtraction({
        organizationId,
        documentId,
        accessToken,
      });
      setSelectedDocId(result.document.id);
      setSelectedDetail({
        document: result.document,
        emailSource: result.emailSource,
        extraction: result.extraction,
        events: result.events,
        hasDownloadableFile:
          result.document.source_type === 'pdf' && Boolean(result.document.storage_path),
      });
      showToast({
        title: 'Extraction retried',
        description: `Updated extraction to v${result.extraction?.extraction_version ?? 1}.`,
        tone: 'success',
      });
      void fetchDocuments();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Retry request failed.';
      showToast({
        title: 'Retry failed',
        description: msg,
        tone: 'error',
      });
      void fetchDocuments();
      if (selectedDocId === documentId) {
        void fetchDocumentDetail(documentId);
      }
    } finally {
      setRetryingDocId(null);
    }
  };

  const handleDownloadPdf = async (documentId: string, filename: string) => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      const blob = await documentsService.downloadPdfBlob({
        organizationId,
        documentId,
        accessToken,
      });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to download PDF.';
      showToast({
        title: 'Download failed',
        description: msg,
        tone: 'error',
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleRunValidation = async (documentId: string, forceRerun: boolean) => {
    if (!canOperate || isRunningValidation) return;
    setIsRunningValidation(true);
    try {
      const bundle = await validationService.runDocumentValidation({
        organizationId,
        documentId,
        accessToken,
        forceRerun,
      });
      setValidationBundle(bundle);
      showToast({
        title: `Validation ${bundle.report?.overall_status ?? 'completed'}`,
        description: bundle.report
          ? `Detected ${bundle.report.critical_count} Critical, ${bundle.report.warning_count} Warning issue(s).`
          : 'Validation workflow finished.',
        tone:
          bundle.report?.overall_status === 'Validated'
            ? 'success'
            : bundle.report?.overall_status === 'Rejected'
              ? 'error'
              : 'warning',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to execute validation workflow.';
      showToast({
        title: 'Validation workflow failed',
        description: msg,
        tone: 'error',
      });
      void fetchValidationBundle(documentId);
    } finally {
      setIsRunningValidation(false);
    }
  };

  const handleRetryValidationExecution = async (executionId: string) => {
    if (!canOperate || isRunningValidation) return;
    setIsRunningValidation(true);
    try {
      const bundle = await validationService.retryWorkflowExecution({
        organizationId,
        executionId,
        accessToken,
      });
      setValidationBundle(bundle);
      showToast({
        title: 'Validation retried',
        description: `Workflow status: ${bundle.execution?.status ?? 'Completed'}.`,
        tone: bundle.execution?.status === 'Validated' ? 'success' : 'warning',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to retry validation workflow.';
      showToast({
        title: 'Workflow retry failed',
        description: msg,
        tone: 'error',
      });
    } finally {
      setIsRunningValidation(false);
    }
  };

  const handleSubmitForApproval = async (documentId: string) => {
    if (!organizationId || !accessToken || isSubmittingApproval) return;
    setIsSubmittingApproval(true);
    try {
      const res = await approvalsService.submitForApproval({
        organizationId,
        accessToken,
        documentId,
      });
      setSubmittedApprovalId(res.approval.id);
      showToast({
        title: res.alreadySubmitted
          ? 'Already in Approval Queue'
          : 'Submitted for Human Approval',
        description: res.alreadySubmitted
          ? 'This validated proposal is already queued in the Approval Center.'
          : 'Proposal queued for reviewer decision and controlled order execution.',
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Approval submission failed',
        description: err instanceof Error ? err.message : 'Unable to submit for approval.',
        tone: 'error',
      });
    } finally {
      setIsSubmittingApproval(false);
    }
  };

  const loadSampleOrderEmail = () => {
    setEmailSubject('PO-2026-4418 — Urgent Replenishment Order');
    setSenderEmail('purchasing@abctrading.example');
    setRecipientInfo('orders@mohsinoperations.example');
    setExternalMessageRef('MSG-20261212-4418');
    setEmailBody(
      [
        'Hello Sales Team,',
        '',
        'Please process the following purchase order under PO Reference PO-2026-4418 for ABC Trading (Buyer Ref: CUST-ABC-01):',
        '- 25 boxes of Heavy Duty Shipping Cartons (SKU: PKG-CTN-200) at $18.50 USD each',
        '- 12 rolls of Industrial Pallet Stretch Wrap (SKU: PKG-WRP-050) at $24.00 USD each',
        '',
        'Requested delivery date: 2026-12-20',
        'Delivery instructions: Deliver to Loading Dock B, call warehouse supervisor upon arrival.',
        '',
        'Best regards,',
        'Elena Vance, Procurement Lead',
      ].join('\n')
    );
  };

  const columns: Array<DataTableColumn<DocumentListItem>> = [
    {
      key: 'document',
      header: 'Document / Source',
      render: (row) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {row.source_type === 'email' ? (
              <Mail className="h-3.5 w-3.5 shrink-0 text-violet-400" aria-hidden="true" />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
            )}
            <span className="truncate font-medium text-slate-100">
              {row.email_subject ?? row.original_filename}
            </span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-400">
            {row.source_type.toUpperCase()} ·{' '}
            {row.sender_email ? row.sender_email : formatBytes(row.file_size)}
            {row.page_count ? ` · ${row.page_count}p` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'extractedMeta',
      header: 'Extracted Reference',
      render: (row) => (
        <div className="text-xs">
          <p className="text-slate-200">{row.customer_name ?? '—'}</p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-400">
            {row.order_reference ?? 'No PO ref'}
          </p>
        </div>
      ),
    },
    {
      key: 'items',
      header: 'Items',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-slate-200">
          {row.item_count}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusIndicator
          label={row.processing_status}
          tone={getDocumentStatusTone(row.processing_status)}
        />
      ),
    },
    {
      key: 'created',
      header: 'Ingested',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400">{formatDateTime(row.created_at)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => {
        const eligibleRetry =
          canOperate &&
          row.processing_status !== 'Processing' &&
          row.failure_code !== 'PDF_NO_EXTRACTABLE_TEXT' &&
          row.failure_code !== 'PDF_MALFORMED';
        return (
          <div className="inline-flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void fetchDocumentDetail(row.id)}
              className="rounded-md border border-slate-700 bg-[#131C31] px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white whitespace-nowrap shrink-0"
            >
              Inspect
            </button>
            {eligibleRetry && row.processing_status === 'Failed' && (
              <button
                type="button"
                onClick={() => void handleRetry(row.id)}
                disabled={retryingDocId === row.id}
                className="rounded-md border border-amber-500/40 bg-amber-950/30 px-2.5 py-1 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-950/50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {retryingDocId === row.id ? 'Retrying...' : 'Retry'}
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {!canOperate && (
        <div className="rounded-xl border border-slate-800 bg-[#0D1424] p-4 text-xs text-slate-300">
          Your <span className="font-semibold text-slate-100">{activeRole ?? 'Member'}</span> role
          has read-only access to inspect ingested documents and extraction results. Uploading PDFs
          or submitting emails requires Owner, Admin, or Manager permissions.
        </div>
      )}

      {aiConfigured === false && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-4 text-xs text-amber-100"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div>
              <p className="font-semibold text-amber-200">Gemini AI Not Configured on Server</p>
              <p className="mt-0.5 text-amber-100/85">
                PDF uploads and email sources will fail at the AI structuring step until{' '}
                <code className="font-mono">GEMINI_API_KEY</code> is configured on the server.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <SurfaceCard
          title="PDF Order Ingestion"
          subtitle={`Private organization storage · Text-based PDFs up to ${formatBytes(maxPdfBytes)}`}
        >
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (canOperate) setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={cn(
                'flex flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center transition-colors',
                isDragging
                  ? 'border-blue-400 bg-blue-950/25'
                  : 'border-slate-700/90 bg-[#0A101E]',
                !canOperate && 'opacity-60'
              )}
            >
              <UploadCloud className="h-8 w-8 text-blue-400" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-100">
                Drag and drop a purchase order PDF here
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-400">
                Validated by file extension, MIME type, binary PDF signature, and byte size before
                private storage upload and text extraction.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                disabled={!canOperate || isUploadingPdf}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handlePdfFile(file);
                }}
              />

              <button
                type="button"
                disabled={!canOperate || isUploadingPdf}
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isUploadingPdf ? 'Uploading & Extracting...' : 'Select PDF File'}</span>
              </button>
            </div>

            {uploadError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/35 bg-rose-950/25 p-3 text-xs text-rose-200"
              >
                {uploadError}
              </div>
            )}

            <p className="text-[11px] text-slate-400">
              Note: Only text-based PDFs are supported. Scanned or image-only PDFs with no
              extractable text are detected and reported clearly.
            </p>
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="Email Content Ingestion"
          subtitle="Paste inbound customer order emails (manual ingestion · no Gmail OAuth or auto-sync)"
          headerAction={
            <button
              type="button"
              disabled={!canOperate}
              onClick={loadSampleOrderEmail}
              className="rounded-lg border border-slate-700 bg-[#131C31] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Load Sample PO Email
            </button>
          }
        >
          <form onSubmit={handleEmailSubmit} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="email-subject" className="block text-xs font-medium text-slate-300">
                  Subject (Optional)
                </label>
                <input
                  id="email-subject"
                  type="text"
                  maxLength={300}
                  disabled={!canOperate || isSubmittingEmail}
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  placeholder="PO-2026-4418 — Order Request"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="email-sender" className="block text-xs font-medium text-slate-300">
                  Sender Email (Optional)
                </label>
                <input
                  id="email-sender"
                  type="email"
                  maxLength={254}
                  disabled={!canOperate || isSubmittingEmail}
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="buyer@company.com"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="email-recipient"
                  className="block text-xs font-medium text-slate-300"
                >
                  Recipient (Optional)
                </label>
                <input
                  id="email-recipient"
                  type="text"
                  maxLength={500}
                  disabled={!canOperate || isSubmittingEmail}
                  value={recipientInfo}
                  onChange={(e) => setRecipientInfo(e.target.value)}
                  placeholder="orders@company.com"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="email-received" className="block text-xs font-medium text-slate-300">
                  Received Date (Optional)
                </label>
                <input
                  id="email-received"
                  type="datetime-local"
                  disabled={!canOperate || isSubmittingEmail}
                  value={receivedAt}
                  onChange={(e) => setReceivedAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-2 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="email-ref" className="block text-xs font-medium text-slate-300">
                  Message Ref (Optional)
                </label>
                <input
                  id="email-ref"
                  type="text"
                  maxLength={255}
                  disabled={!canOperate || isSubmittingEmail}
                  value={externalMessageRef}
                  onChange={(e) => setExternalMessageRef(e.target.value)}
                  placeholder="MSG-12345"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="email-body" className="block text-xs font-medium text-slate-300">
                Email Body *
              </label>
              <textarea
                id="email-body"
                rows={4}
                required
                maxLength={50000}
                disabled={!canOperate || isSubmittingEmail}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                placeholder="Paste the full inbound order email content here..."
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            {emailError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/35 bg-rose-950/25 p-3 text-xs text-rose-200"
              >
                {emailError}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!canOperate || isSubmittingEmail || !emailBody.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSubmittingEmail ? 'Extracting Email...' : 'Submit & Extract Order'}</span>
              </button>
            </div>
          </form>
        </SurfaceCard>
      </div>

      <SurfaceCard
        title={`Document Processing History (${totalDocuments})`}
        subtitle="Organization-isolated ingestion queue with processing state and source inspection"
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter filename..."
                aria-label="Filter documents by filename"
                className="w-44 rounded-lg border border-slate-700 bg-[#0A101E] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by source type"
              className="rounded-lg border border-slate-700 bg-[#0A101E] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Sources</option>
              <option value="pdf">PDF Only</option>
              <option value="email">Email Only</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by processing status"
              className="rounded-lg border border-slate-700 bg-[#0A101E] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="Uploaded">Uploaded</option>
              <option value="Pending">Pending</option>
              <option value="Processing">Processing</option>
              <option value="Extracted">Extracted</option>
              <option value="Needs Review">Needs Review</option>
              <option value="Failed">Failed</option>
            </select>
            <button
              type="button"
              onClick={() => void fetchDocuments()}
              disabled={isLoadingList}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', isLoadingList && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        }
        noPadding
      >
        {listError ? (
          <div className="p-5 text-xs text-rose-200">{listError}</div>
        ) : (
          <DataTable
            columns={columns}
            rows={documents}
            rowKey={(row) => row.id}
            isLoading={isLoadingList}
            emptyTitle="No documents ingested yet"
            emptyDescription="Upload a purchase order PDF or submit an email order above to run structured extraction."
          />
        )}
      </SurfaceCard>

      {isLoadingDetail && (
        <SurfaceCard title="Loading Document Extraction...">
          <p className="text-xs text-slate-400">Fetching structured extraction and source trail...</p>
        </SurfaceCard>
      )}

      {detailError && !isLoadingDetail && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-4 text-xs text-rose-200"
        >
          {detailError}
        </div>
      )}

      {selectedDetail && !isLoadingDetail && (
        <DocumentExtractionReviewPanel
          detail={selectedDetail}
          canOperate={canOperate}
          isRetrying={retryingDocId === selectedDetail.document.id}
          isDownloading={isDownloadingPdf}
          onRetry={handleRetry}
          onDownloadPdf={handleDownloadPdf}
          validationBundle={validationBundle}
          isValidationLoading={isValidationLoading}
          isRunningValidation={isRunningValidation}
          onRunValidation={(docId, forceRerun) => void handleRunValidation(docId, forceRerun)}
          onRetryValidationExecution={(execId) => void handleRetryValidationExecution(execId)}
          onSubmitForApproval={(docId) => void handleSubmitForApproval(docId)}
          isSubmittingApproval={isSubmittingApproval}
          submittedApprovalId={submittedApprovalId}
          onOpenApprovals={onOpenApprovals}
        />
      )}
    </div>
  );
}
