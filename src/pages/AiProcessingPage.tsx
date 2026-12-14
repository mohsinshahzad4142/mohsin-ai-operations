import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Bot,
  Boxes,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { StructuredAiOutputView } from '../components/ai/StructuredAiOutputView';
import { DocumentProcessingWorkspace } from '../components/ai/DocumentProcessingWorkspace';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import { aiService } from '../services/aiService';
import type {
  AiAnalysisCategory,
  AiAssistantMessage,
  AiConfigurationStatus,
  AiUsageMetadataSummary,
  AppRouteId,
} from '../types';
import { cn, formatDateTime, formatNumber } from '../utilities/formatters';

const ANALYSIS_CATEGORIES: Array<{
  id: AiAnalysisCategory;
  label: string;
  description: string;
}> = [
  {
    id: 'general_assistance',
    label: 'General Assistance',
    description: 'Operational Q&A grounded in organization records',
  },
  {
    id: 'order_extraction',
    label: 'Order Intent Extraction',
    description: 'Parse order text into a read-only proposal with SKU checks',
  },
  {
    id: 'product_identification',
    label: 'Product Identification',
    description: 'Match item descriptions against catalog SKUs',
  },
  {
    id: 'customer_analysis',
    label: 'Customer Analysis',
    description: 'Evaluate buyer references and account context',
  },
  {
    id: 'inventory_analysis',
    label: 'Inventory & Low-Stock',
    description: 'Analyze available stock, reserves, and shortages',
  },
  {
    id: 'operation_summary',
    label: 'Operations Summary',
    description: 'Summarize orders, backlog, and catalog readiness',
  },
];

interface AiProcessingPageProps {
  onNavigate?: (routeId: AppRouteId) => void;
}

const QUICK_PROMPTS: Array<{
  title: string;
  category: AiAnalysisCategory;
  prompt: string;
}> = [
  {
    title: 'Extract Sample Order Intent',
    category: 'order_extraction',
    prompt: 'Please send 20 units of product SKU-100 and 10 units of SKU-200 to ABC Trading.',
  },
  {
    title: 'Low-Stock & Replenishment Check',
    category: 'inventory_analysis',
    prompt:
      'Review current inventory levels, highlight items at or below minimum stock thresholds, and flag items needing immediate human replenishment review.',
  },
  {
    title: 'Operations Readiness Summary',
    category: 'operation_summary',
    prompt:
      'Summarize our current orders, active customer base, and product availability without assuming missing historical metrics.',
  },
  {
    title: 'Product Catalog Matching',
    category: 'product_identification',
    prompt:
      'Identify which active products in our catalog best match industrial packaging cartons and pallet wrap supplies, and flag anything missing.',
  },
];

function createLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function AiProcessingPage({ onNavigate }: AiProcessingPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<'documents' | 'assistant'>('documents');
  const [status, setStatus] = useState<AiConfigurationStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [category, setCategory] = useState<AiAnalysisCategory>('order_extraction');
  const [includeOrganizationContext, setIncludeOrganizationContext] = useState(true);
  const [promptInput, setPromptInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [messages, setMessages] = useState<AiAssistantMessage[]>([]);

  const organizationId = activeOrganization?.id ?? '';
  const accessToken = session?.access_token ?? '';

  const loadAiStatus = useCallback(async () => {
    if (!organizationId || !accessToken) {
      setStatusLoading(false);
      return;
    }

    setStatusLoading(true);
    setStatusError(null);
    try {
      const nextStatus = await aiService.getStatus({
        organizationId,
        accessToken,
      });
      setStatus(nextStatus);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to check server-side AI configuration.';
      setStatusError(message);
    } finally {
      setStatusLoading(false);
    }
  }, [organizationId, accessToken]);

  useEffect(() => {
    setMessages([]);
    void loadAiStatus();
  }, [loadAiStatus]);

  const executePrompt = async (override?: {
    prompt: string;
    category: AiAnalysisCategory;
    mode?: 'chat' | 'extract' | 'inventory';
  }) => {
    if (!organizationId || !accessToken || isSubmitting) return;

    const text = (override?.prompt ?? promptInput).trim();
    const activeCategory = override?.category ?? category;
    if (!text) return;

    const userMessage: AiAssistantMessage = {
      id: createLocalId(),
      role: 'user',
      content: text,
      category: activeCategory,
      timestamp: new Date().toISOString(),
    };

    const priorHistory = messages.slice(-8).map((msg) => ({
      role: msg.role,
      content: msg.content,
    }));

    setMessages((prev) => [...prev, userMessage]);
    if (!override) {
      setPromptInput('');
    }
    setIsSubmitting(true);

    try {
      let response;
      if (override?.mode === 'inventory') {
        response = await aiService.analyzeInventory({
          organizationId,
          accessToken,
          prompt: text,
        });
      } else if (activeCategory === 'order_extraction' && priorHistory.length === 0) {
        response = await aiService.extractOrderIntent({
          organizationId,
          accessToken,
          text,
          includeOrganizationContext,
        });
      } else {
        response = await aiService.chat({
          organizationId,
          accessToken,
          prompt: text,
          category: activeCategory,
          includeOrganizationContext,
          history: priorHistory,
        });
      }

      const assistantMessage: AiAssistantMessage = {
        id: createLocalId(),
        role: 'assistant',
        content: response.result.summary,
        category: response.result.category,
        timestamp: response.usage.timestamp,
        structured: response.result,
        usage: response.usage,
      };

      setMessages((prev) => [...prev, assistantMessage]);
      void loadAiStatus();
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'AI processing failed unexpectedly.';
      const assistantError: AiAssistantMessage = {
        id: createLocalId(),
        role: 'assistant',
        content: errorMessage,
        category: activeCategory,
        timestamp: new Date().toISOString(),
        error: errorMessage,
      };
      setMessages((prev) => [...prev, assistantError]);
      showToast({
        title: 'AI request did not complete',
        description: errorMessage,
        tone: 'error',
      });
      void loadAiStatus();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void executePrompt();
  };

  const handleClearSession = () => {
    setMessages([]);
    showToast({
      title: 'Session cleared',
      description: 'Started a clean Business AI Assistant session.',
      tone: 'info',
    });
  };

  const usageColumns: Array<DataTableColumn<AiUsageMetadataSummary>> = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      render: (row) => (
        <span className="font-mono text-xs text-slate-300">{formatDateTime(row.timestamp)}</span>
      ),
    },
    {
      key: 'requestType',
      header: 'Analysis Type',
      render: (row) => <span className="font-mono text-xs text-slate-200">{row.requestType}</span>,
    },
    {
      key: 'model',
      header: 'Model',
      render: (row) => <span className="font-mono text-xs text-slate-300">{row.model}</span>,
    },
    {
      key: 'tokens',
      header: 'Tokens (In / Out)',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-slate-200">
          {row.tokenCountSource === 'provider_reported'
            ? `${row.inputTokens !== null ? formatNumber(row.inputTokens) : '—'} / ${
                row.outputTokens !== null ? formatNumber(row.outputTokens) : '—'
              }`
            : 'Unavailable'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      align: 'right',
      render: (row) => (
        <StatusIndicator
          label={row.status === 'success' ? 'Completed' : 'Error'}
          tone={row.status === 'success' ? 'success' : 'danger'}
        />
      ),
    },
  ];

  const selectedCategoryMeta = ANALYSIS_CATEGORIES.find((item) => item.id === category);

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Processing"
        description="Server-side Gemini intelligence engine for structured order intent extraction, SKU verification, and operational analysis."
        dataContextLabel={`${activeOrganization?.name ?? 'Organization'} · Role: ${
          activeRole ?? 'Member'
        } · Read-Only Advisory Engine`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                executePrompt({
                  prompt:
                    'Analyze our organization inventory levels, reserved stock, and low-stock products strictly from catalog records.',
                  category: 'inventory_analysis',
                  mode: 'inventory',
                })
              }
              disabled={isSubmitting || !status?.configured}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#131C31] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Boxes className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
              <span>Run Inventory Review</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAiStatus()}
              disabled={statusLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0D1424] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', statusLoading && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Refresh Status</span>
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0D1424] p-1"
          role="tablist"
          aria-label="AI Processing workspace modes"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'documents'}
            onClick={() => setActiveTab('documents')}
            className={cn(
              'rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
              activeTab === 'documents'
                ? 'bg-[#17233B] text-blue-300'
                : 'text-slate-400 hover:text-slate-200'
            )}
          >
            PDF & Email Extraction
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'assistant'}
            onClick={() => setActiveTab('assistant')}
            className={cn(
              'rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
              activeTab === 'assistant'
                ? 'bg-[#17233B] text-blue-300'
                : 'text-slate-400 hover:text-slate-200'
            )}
          >
            Business AI Assistant
          </button>
        </div>
      </div>

      {activeTab === 'documents' ? (
        <DocumentProcessingWorkspace
          organizationId={organizationId}
          accessToken={accessToken}
          activeRole={activeRole}
          aiConfigured={status ? status.configured : null}
          onOpenApprovals={onNavigate ? () => onNavigate('approvals') : undefined}
        />
      ) : (
        <>
          {!statusLoading && status && !status.configured && (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-4 text-sm text-amber-100"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-200">
                    Server-Side Gemini AI Not Configured
                  </p>
                  <p className="text-xs leading-relaxed text-amber-100/85">
                    {status.message} Requests will return a structured{' '}
                    <code className="font-mono">503 GEMINI_NOT_CONFIGURED</code> error until{' '}
                    <code className="font-mono">GEMINI_API_KEY</code> is added to the server runtime
                    environment.
                  </p>
                </div>
              </div>
            </div>
          )}

          {statusError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-4 text-xs text-rose-200"
            >
              {statusError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SurfaceCard className="lg:col-span-2" noPadding>
          <div className="border-b border-slate-800/80 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/10 text-violet-300">
                  <Bot className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">
                    Business AI Assistant
                  </h2>
                  <p className="text-xs text-slate-400">
                    Structured JSON outputs verified against {activeOrganization?.name ?? 'your'}{' '}
                    catalog
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                {status ? (
                  <StatusIndicator
                    label={
                      status.configured
                        ? `Server Active · ${status.model}`
                        : `Unconfigured · ${status.model}`
                    }
                    tone={status.configured ? 'success' : 'warning'}
                  />
                ) : (
                  <StatusIndicator label="Checking AI status..." tone="neutral" />
                )}

                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearSession}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-800 px-2.5 py-1 text-xs text-slate-400 transition-colors hover:border-slate-700 hover:text-slate-200"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-4 p-5">
            {messages.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-[#0A101E] p-6">
                <div className="flex items-start gap-3">
                  <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-violet-400" aria-hidden="true" />
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      Ready for Structured Operational Analysis
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-400">
                      Choose a processing mode below and paste order text, SKU queries, or
                      operational questions. The engine flags unverified SKUs, missing fields, and
                      stock constraints without altering your database.
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {QUICK_PROMPTS.map((starter) => (
                    <button
                      key={starter.title}
                      type="button"
                      onClick={() => {
                        setCategory(starter.category);
                        setPromptInput(starter.prompt);
                      }}
                      className="rounded-lg border border-slate-800/90 bg-[#0D1424] p-3 text-left transition-colors hover:border-blue-500/40 hover:bg-[#131C31]"
                    >
                      <p className="text-xs font-semibold text-slate-100">{starter.title}</p>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-400">
                        {starter.prompt}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4 max-h-[580px] overflow-y-auto pr-1">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={cn(
                      'rounded-xl border p-4',
                      message.role === 'user'
                        ? 'border-blue-500/30 bg-[#121D34]'
                        : message.error
                          ? 'border-rose-500/35 bg-rose-950/20'
                          : 'border-slate-800/90 bg-[#0A101E]'
                    )}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-semibold text-slate-200">
                        {message.role === 'user' ? 'Operator Request' : 'Gemini Structured Engine'}
                      </span>
                      <span className="font-mono">{formatDateTime(message.timestamp)}</span>
                    </div>

                    {message.role === 'user' ? (
                      <p className="whitespace-pre-wrap text-sm text-slate-100">
                        {message.content}
                      </p>
                    ) : message.error ? (
                      <div className="flex items-start gap-2.5 text-xs text-rose-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                        <span>{message.error}</span>
                      </div>
                    ) : message.structured ? (
                      <div className="space-y-3">
                        <StructuredAiOutputView output={message.structured} />
                        {message.usage && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2.5 text-[11px] text-slate-400">
                            <span className="font-mono">
                              Model: {message.usage.model} · Request ID:{' '}
                              {message.usage.requestId.slice(0, 8)}
                            </span>
                            <span className="font-mono tabular-nums">
                              {message.usage.tokenCountSource === 'provider_reported'
                                ? `Tokens: ${message.usage.inputTokens ?? 0} in / ${
                                    message.usage.outputTokens ?? 0
                                  } out`
                                : 'Token usage unavailable from provider'}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-200">{message.content}</p>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3 border-t border-slate-800/80 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="ai-category-select" className="text-xs font-medium text-slate-300">
                    Analysis Mode:
                  </label>
                  <select
                    id="ai-category-select"
                    value={category}
                    onChange={(event) => setCategory(event.target.value as AiAnalysisCategory)}
                    className="rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-1.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                  >
                    {ANALYSIS_CATEGORIES.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={includeOrganizationContext}
                    onChange={(event) => setIncludeOrganizationContext(event.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-700 bg-[#0A101E] text-blue-500 focus:ring-blue-500"
                  />
                  <span>Include Organization Catalog & Orders Context</span>
                </label>
              </div>

              {selectedCategoryMeta && (
                <p className="text-xs text-slate-400">{selectedCategoryMeta.description}</p>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <textarea
                  value={promptInput}
                  onChange={(event) => setPromptInput(event.target.value)}
                  rows={3}
                  maxLength={8000}
                  placeholder="Paste customer order notes, ask about inventory levels, or request SKU verification..."
                  aria-label="Business AI input"
                  className="w-full rounded-lg border border-slate-700/90 bg-[#0A101E] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !promptInput.trim() || !organizationId}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 sm:h-[42px]"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSubmitting ? 'Processing...' : 'Analyze'}</span>
                </button>
              </div>
            </form>
          </div>
        </SurfaceCard>

        <div className="space-y-4">
          <SurfaceCard
            title="Engine Guardrails"
            subtitle="Read-only AI safety & tenant isolation boundaries"
          >
            <ul className="space-y-3 text-xs text-slate-300">
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>
                  <strong className="text-slate-100">Server-Side Only:</strong> All Gemini requests
                  execute strictly on Node.js with server environment keys.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>
                  <strong className="text-slate-100">Organization Scoped:</strong> Only authorized
                  catalog & order summaries for{' '}
                  <span className="text-slate-100">{activeOrganization?.name ?? 'your workspace'}</span>{' '}
                  are included.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>
                  <strong className="text-slate-100">Zero Autonomous Writes:</strong> Extracted order
                  intents are proposals only and require human verification.
                </span>
              </li>
              {status && (
                <li className="border-t border-slate-800/80 pt-3 text-[11px] text-slate-400">
                  Timeout: <span className="font-mono text-slate-200">{status.timeoutMs / 1000}s</span>{' '}
                  · Rate Limit:{' '}
                  <span className="font-mono text-slate-200">{status.rateLimitPerMinute}/min</span>
                </li>
              )}
            </ul>
          </SurfaceCard>

          <SurfaceCard
            title="Recent AI Usage"
            subtitle="Metadata only · Prompts are not stored"
            noPadding
          >
            <DataTable
              columns={usageColumns}
              rows={status?.recentUsage ?? []}
              rowKey={(row) => row.requestId}
              isLoading={statusLoading}
              emptyTitle="No AI requests recorded yet"
              emptyDescription="Metadata for AI runs in this organization will appear here."
            />
          </SurfaceCard>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
