import { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Boxes,
  CheckCircle2,
  GitBranch,
  Info,
  PackageSearch,
  RefreshCw,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { StatusIndicator, type SemanticTone } from '../ui/StatusIndicator';
import type {
  ValidationIssueSeverity,
  WorkflowStage,
  WorkflowStepStatus,
  WorkflowValidationBundleResponse,
} from '../../types';
import { formatDateTime, formatNumber } from '../../utilities/formatters';

interface ValidationReportPanelProps {
  bundle: WorkflowValidationBundleResponse | null;
  isLoading: boolean;
  isRunningValidation: boolean;
  canOperate: boolean;
  extractionReady: boolean;
  onRunValidation: (forceRerun: boolean) => void;
  onRetryExecution?: (executionId: string) => void;
  onSubmitForApproval?: (documentId: string) => void;
  isSubmittingApproval?: boolean;
  submittedApprovalId?: string | null;
  onOpenApprovals?: () => void;
}

export function getWorkflowStageTone(stage: WorkflowStage): SemanticTone {
  switch (stage) {
    case 'Validated':
      return 'success';
    case 'Needs Review':
      return 'warning';
    case 'Rejected':
    case 'Failed':
      return 'danger';
    case 'Validating':
    case 'Extraction Ready':
    case 'Received':
      return 'info';
  }
}

function getSeverityTone(severity: ValidationIssueSeverity): SemanticTone {
  switch (severity) {
    case 'Critical':
      return 'danger';
    case 'Warning':
      return 'warning';
    case 'Informational':
      return 'info';
  }
}

function getStepTone(status: WorkflowStepStatus): SemanticTone {
  switch (status) {
    case 'Completed':
      return 'success';
    case 'Warning':
      return 'warning';
    case 'Failed':
      return 'danger';
    case 'Started':
      return 'info';
    case 'Skipped':
      return 'neutral';
  }
}

export function ValidationReportPanel({
  bundle,
  isLoading,
  isRunningValidation,
  canOperate,
  extractionReady,
  onRunValidation,
  onRetryExecution,
  onSubmitForApproval,
  isSubmittingApproval = false,
  submittedApprovalId = null,
  onOpenApprovals,
}: ValidationReportPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<'All' | ValidationIssueSeverity>('All');

  if (isLoading) {
    return (
      <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-6 text-xs text-slate-400">
        Loading validation workflow history and deterministic report...
      </div>
    );
  }

  const execution = bundle?.execution ?? null;
  const reportRecord = bundle?.report ?? null;
  const report = reportRecord?.report_data ?? null;
  const steps = bundle?.steps ?? [];

  if (!execution && !report) {
    return (
      <div className="rounded-lg border border-dashed border-slate-800 bg-[#0A101E] p-6 text-center space-y-3">
        <GitBranch className="mx-auto h-7 w-7 text-blue-400" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-100">
            Validation Workflow Not Run Yet
          </p>
          <p className="mx-auto max-w-lg text-xs text-slate-400">
            Run Part 7 AI Order Validation to cross-check extracted customer identity, catalog SKUs,
            pricing, currency, and live stock availability against your organization database, then
            generate a Gemini advisory review summary.
          </p>
        </div>
        {canOperate && extractionReady && (
          <button
            type="button"
            disabled={isRunningValidation}
            onClick={() => onRunValidation(false)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRunningValidation ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRunningValidation ? 'Validating Order...' : 'Run Validation Workflow'}</span>
          </button>
        )}
        {!extractionReady && (
          <p className="text-[11px] text-amber-300">
            Document must reach Extracted or Needs Review status before validation can run.
          </p>
        )}
      </div>
    );
  }

  const filteredIssues = (report?.issues ?? []).filter(
    (issue) => severityFilter === 'All' || issue.severity === severityFilter
  );

  return (
    <div className="space-y-5">
      {/* Workflow Execution Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#0A101E] p-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            {execution && (
              <StatusIndicator
                label={`Workflow: ${execution.status}`}
                tone={getWorkflowStageTone(execution.status)}
              />
            )}
            {execution && (
              <span className="font-mono text-[11px] text-slate-400">
                Attempt #{execution.attempt_number} · Extraction v{execution.extraction_version}
              </span>
            )}
            {bundle?.idempotentReplay && (
              <span className="text-[11px] text-blue-300">
                Cached matching run (no duplicate execution)
              </span>
            )}
          </div>
          {execution?.completed_at && (
            <p className="text-[11px] text-slate-400">
              Completed {formatDateTime(execution.completed_at)}
            </p>
          )}
        </div>

        {canOperate && (
          <div className="flex flex-wrap items-center gap-2">
            {execution?.status === 'Failed' && onRetryExecution ? (
              <button
                type="button"
                disabled={isRunningValidation}
                onClick={() => onRetryExecution(execution.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-1.5 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-950/50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRunningValidation ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isRunningValidation ? 'Retrying...' : 'Retry Failed Validation'}</span>
              </button>
            ) : (
              extractionReady && (
                <button
                  type="button"
                  disabled={isRunningValidation}
                  onClick={() => onRunValidation(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/20 px-3 py-1.5 text-xs font-medium text-blue-200 transition-colors hover:bg-blue-600/30 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRunningValidation ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isRunningValidation ? 'Re-validating...' : 'Re-run Validation'}</span>
                </button>
              )
            )}
            {report && onSubmitForApproval && execution?.document_id && (
              submittedApprovalId && onOpenApprovals ? (
                <button
                  type="button"
                  onClick={onOpenApprovals}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open in Approvals</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isSubmittingApproval}
                  onClick={() => onSubmitForApproval(execution.document_id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSubmittingApproval ? 'Submitting...' : 'Submit for Approval'}</span>
                </button>
              )
            )}
          </div>
        )}
      </div>

      {execution?.status === 'Failed' && execution.failure_message && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/35 bg-rose-950/25 p-3.5 text-xs text-rose-100"
        >
          <p className="font-semibold text-rose-200">
            Workflow Execution Failed{execution.failure_code ? ` (${execution.failure_code})` : ''}
          </p>
          <p className="mt-1 text-rose-100/85">{execution.failure_message}</p>
        </div>
      )}

      {report && (
        <>
          {/* Distinction Banner & Severity Summary Strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3">
              <p className="text-[11px] text-slate-400">Validation Verdict</p>
              <div className="mt-1">
                <StatusIndicator
                  label={report.overall_status}
                  tone={getWorkflowStageTone(report.overall_status)}
                />
              </div>
            </div>
            <div className="rounded-lg border border-rose-500/25 bg-rose-950/15 p-3">
              <p className="text-[11px] text-rose-300/85">Critical Issues</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-rose-300">
                {report.issue_counts.critical}
              </p>
            </div>
            <div className="rounded-lg border border-amber-500/25 bg-amber-950/15 p-3">
              <p className="text-[11px] text-amber-300/85">Warnings</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-300">
                {report.issue_counts.warning}
              </p>
            </div>
            <div className="rounded-lg border border-blue-500/25 bg-blue-950/15 p-3">
              <p className="text-[11px] text-blue-300/85">Informational</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-blue-300">
                {report.issue_counts.informational}
              </p>
            </div>
          </div>

          {/* Layer B: Gemini AI Summary & Suggested Resolutions */}
          {report.ai_analysis && (
            <div className="rounded-lg border border-violet-500/30 bg-[#0C1326] p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-violet-200">
                  <Bot className="h-4 w-4 text-violet-400" aria-hidden="true" />
                  <span>AI-Generated Order Summary & Advisory Review</span>
                </div>
                <span className="font-mono text-[11px] text-slate-400">
                  Layer B ({report.ai_analysis_status}
                  {report.ai_model_name ? ` · ${report.ai_model_name}` : ''}) · Advisory Only
                </span>
              </div>

              <div className="space-y-2 text-slate-200">
                <p className="leading-relaxed">{report.ai_analysis.order_summary}</p>
                <p className="leading-relaxed text-slate-300">
                  {report.ai_analysis.validation_explanation}
                </p>
              </div>

              {report.ai_analysis.suggested_resolutions.length > 0 && (
                <div className="border-t border-slate-800/80 pt-3">
                  <p className="font-medium text-violet-200">
                    Suggested Human Resolutions (Unverified Recommendations)
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
                    {report.ai_analysis.suggested_resolutions.map((res, idx) => (
                      <li key={idx}>{res}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-[11px] text-slate-400 italic">
                {report.ai_analysis.disclaimer}
              </p>
            </div>
          )}

          {/* Layer A: Customer Validation (Extracted vs Verified Database vs Unresolved) */}
          <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                <UserCheck className="h-4 w-4 text-blue-400" aria-hidden="true" />
                <span>Customer Matching (Deterministic Database Check)</span>
              </div>
              <StatusIndicator
                label={report.customer_validation.status}
                tone={
                  report.customer_validation.status === 'Exact Match'
                    ? 'success'
                    : 'danger'
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded border border-slate-800/70 bg-[#070B14] p-3 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Extracted Customer Info
                </p>
                <p className="text-slate-100">
                  {report.customer_validation.extracted_company_name ?? 'No company extracted'}
                </p>
                {report.customer_validation.extracted_customer_reference && (
                  <p className="font-mono text-slate-300">
                    Ref: {report.customer_validation.extracted_customer_reference}
                  </p>
                )}
                {report.customer_validation.extracted_email && (
                  <p className="font-mono text-slate-300">
                    Email: {report.customer_validation.extracted_email}
                  </p>
                )}
                {report.customer_validation.source_snippet && (
                  <p className="text-[11px] text-slate-400">
                    Source: “{report.customer_validation.source_snippet}”
                  </p>
                )}
              </div>

              <div className="rounded border border-slate-800/70 bg-[#070B14] p-3 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Database-Verified Record
                </p>
                {report.customer_validation.matched_customer ? (
                  <>
                    <p className="font-medium text-emerald-300">
                      {report.customer_validation.matched_customer.company_name} (
                      {report.customer_validation.matched_customer.customer_code})
                    </p>
                    <p className="text-slate-300">
                      Basis: {report.customer_validation.matched_customer.match_reason}
                    </p>
                    {report.customer_validation.matched_customer.email && (
                      <p className="font-mono text-slate-400">
                        {report.customer_validation.matched_customer.email}
                      </p>
                    )}
                    {report.customer_validation.matched_customer.is_archived && (
                      <p className="text-rose-300">
                        Account is archived in Customers — review required.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-amber-300">
                      Unresolved — no automatic assignment performed.
                    </p>
                    {report.customer_validation.candidate_matches.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] text-slate-400">
                          Candidate matches for human review:
                        </p>
                        {report.customer_validation.candidate_matches.map((cand) => (
                          <p key={cand.id} className="text-[11px] text-slate-300">
                            • <span className="font-mono">{cand.customer_code}</span> —{' '}
                            {cand.company_name} ({cand.match_reason})
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Layer A: Product, Price, Currency & Inventory Line Validation Table */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-200">
                <PackageSearch className="h-4 w-4 text-blue-400" aria-hidden="true" />
                <span>Product, Pricing & Live Inventory Check</span>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Boxes className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Availability check only — stock not reserved
                </span>
              </div>
            </div>

            {report.product_validation.lines.length === 0 ? (
              <div className="rounded-lg border border-rose-500/30 bg-rose-950/15 p-4 text-xs text-rose-200">
                No line items were present to validate against the product catalog.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-800/80 bg-[#0A101E]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-slate-400">
                      <th className="px-3 py-2.5 font-medium">Extracted Line</th>
                      <th className="px-3 py-2.5 font-medium">Catalog Verification</th>
                      <th className="px-3 py-2.5 text-right font-medium">Qty</th>
                      <th className="px-3 py-2.5 text-right font-medium">Extracted vs Catalog Price</th>
                      <th className="px-3 py-2.5 font-medium">Live Stock Availability</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {report.product_validation.lines.map((pLine, idx) => {
                      const qLine = report.quantity_validation.lines[idx];
                      const prLine = report.price_currency_validation.lines[idx];
                      const invLine = report.inventory_validation.lines[idx];
                      const matched = pLine.matched_product;

                      return (
                        <tr key={idx} className="align-top">
                          <td className="px-3 py-2.5 max-w-[220px]">
                            <p className="font-medium text-slate-100">
                              {pLine.extracted_product_name ?? 'Unspecified item'}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                              SKU: {pLine.extracted_sku ?? 'Not stated'}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-500">
                              {pLine.page_number ? `P.${pLine.page_number} · ` : ''}“
                              {pLine.source_text}”
                            </p>
                          </td>

                          <td className="px-3 py-2.5">
                            <StatusIndicator
                              label={pLine.status}
                              tone={
                                pLine.status === 'Exact SKU Match'
                                  ? 'success'
                                  : pLine.status === 'Exact Name Match'
                                    ? 'warning'
                                    : 'danger'
                              }
                            />
                            {matched ? (
                              <p className="mt-1 text-[11px] text-slate-300">
                                <span className="font-mono text-slate-200">{matched.sku}</span> ·{' '}
                                {matched.name}
                              </p>
                            ) : pLine.suggested_matches.length > 0 ? (
                              <div className="mt-1 space-y-0.5 text-[11px] text-amber-200/90">
                                <p className="text-slate-400">Unverified suggestions:</p>
                                {pLine.suggested_matches.map((sug) => (
                                  <p key={sug.id}>
                                    • <span className="font-mono">{sug.sku}</span> — {sug.name}
                                  </p>
                                ))}
                              </div>
                            ) : (
                              <p className="mt-1 text-[11px] text-rose-300">
                                Unresolved — no catalog match
                              </p>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <p className="text-slate-100">
                              {qLine?.extracted_quantity !== null &&
                              qLine?.extracted_quantity !== undefined
                                ? `${formatNumber(qLine.extracted_quantity)} ${
                                    qLine.extracted_unit ?? ''
                                  }`.trim()
                                : 'Missing'}
                            </p>
                            {qLine && qLine.status !== 'Valid' && (
                              <p className="mt-0.5 font-sans text-[11px] text-amber-300">
                                {qLine.status}
                              </p>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            <p className="text-slate-100">
                              Ext:{' '}
                              {prLine?.extracted_unit_price !== null &&
                              prLine?.extracted_unit_price !== undefined
                                ? `${prLine.extracted_currency ? `${prLine.extracted_currency} ` : ''}${prLine.extracted_unit_price.toFixed(2)}`
                                : 'Missing'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              Cat:{' '}
                              {prLine?.catalog_unit_price !== null &&
                              prLine?.catalog_unit_price !== undefined
                                ? `${prLine.catalog_currency ?? ''} ${prLine.catalog_unit_price.toFixed(2)}`
                                : '—'}
                            </p>
                            {prLine && prLine.status !== 'Aligned' && (
                              <p className="mt-0.5 font-sans text-[11px] text-amber-300">
                                {prLine.status}
                              </p>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            {invLine ? (
                              <div className="space-y-1">
                                <StatusIndicator
                                  label={invLine.availability_status}
                                  tone={
                                    invLine.availability_status === 'Sufficient'
                                      ? 'success'
                                      : invLine.availability_status === 'Low Stock'
                                        ? 'warning'
                                        : invLine.availability_status === 'Insufficient Stock'
                                          ? 'danger'
                                          : 'neutral'
                                  }
                                />
                                {invLine.available_quantity !== null && (
                                  <p className="font-mono text-[11px] tabular-nums text-slate-300">
                                    Avail: {formatNumber(invLine.available_quantity)} (On hand:{' '}
                                    {formatNumber(invLine.stock_quantity ?? 0)}, Reserved:{' '}
                                    {formatNumber(invLine.reserved_quantity ?? 0)})
                                  </p>
                                )}
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Structured Validation Issue List */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-200">
                Validation Issues ({report.issues.length})
              </h3>
              <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0A101E] p-1 text-[11px]">
                {(['All', 'Critical', 'Warning', 'Informational'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => setSeverityFilter(sev)}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      severityFilter === sev
                        ? 'bg-[#17233B] text-blue-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            {filteredIssues.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-3.5 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>
                  {report.issues.length === 0
                    ? 'No validation issues detected across deterministic rules.'
                    : `No ${severityFilter} issues in this validation report.`}
                </span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3.5 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <StatusIndicator
                          label={issue.severity}
                          tone={getSeverityTone(issue.severity)}
                        />
                        <span className="font-semibold text-slate-100">{issue.category}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {issue.code}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {issue.requires_human_review ? 'Human review required' : 'Informational'}
                      </span>
                    </div>

                    <p className="text-slate-200">{issue.description}</p>

                    <div className="grid grid-cols-1 gap-2 rounded border border-slate-800/70 bg-[#070B14] p-2.5 text-[11px] sm:grid-cols-2">
                      <div>
                        <span className="text-slate-400">Extracted ({issue.affected_field}): </span>
                        <span className="font-mono text-slate-200">
                          {issue.extracted_value ?? '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Verified DB Value: </span>
                        <span className="font-mono text-slate-200">
                          {issue.verified_database_value ?? 'Unmatched / None'}
                        </span>
                      </div>
                      {issue.source_evidence && (
                        <div className="sm:col-span-2 text-slate-400">
                          Source Evidence: {issue.source_evidence}
                        </div>
                      )}
                      {issue.catalog_or_inventory_evidence && (
                        <div className="sm:col-span-2 text-slate-400">
                          Database Evidence: {issue.catalog_or_inventory_evidence}
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-blue-300">
                      Suggested Action: {issue.suggested_action}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Agent Workflow Step History */}
      {steps.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <GitBranch className="h-4 w-4 text-blue-400" aria-hidden="true" />
            <span>Workflow Agent Execution History ({steps.length})</span>
          </div>
          <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800/80 bg-[#0A101E]">
            {steps.map((step) => (
              <div
                key={step.id}
                className="flex flex-col gap-1.5 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusIndicator
                      label={step.step_status}
                      tone={getStepTone(step.step_status)}
                    />
                    <span className="font-semibold text-slate-100">{step.stage}</span>
                    <span className="font-mono text-[11px] text-violet-300">
                      {step.agent_name}
                    </span>
                  </div>
                  <p className="text-slate-300">{step.summary}</p>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400 shrink-0">
                  {step.duration_ms !== null && <span>{step.duration_ms}ms</span>}
                  <span>{formatDateTime(step.created_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Safety Notice */}
      <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-[#0A101E] p-3 text-[11px] text-slate-400">
        {report?.overall_status === 'Validated' ? (
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
        ) : (
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
        )}
        <span>
          Deterministic validation checks extracted proposals against live database records before
          human review. Order creation and stock reservation occur only after explicit approval in
          the Approvals Center.
        </span>
      </div>
    </div>
  );
}
