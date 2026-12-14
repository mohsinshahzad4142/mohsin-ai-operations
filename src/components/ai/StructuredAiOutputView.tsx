import { AlertTriangle, CheckCircle2, ClipboardCheck, HelpCircle, Info } from 'lucide-react';
import { StatusIndicator, type SemanticTone } from '../ui/StatusIndicator';
import type {
  AiCertaintyClassification,
  AiDescriptiveConfidence,
  AiInventoryInsight,
  StructuredAiBusinessResponse,
} from '../../types';

interface StructuredAiOutputViewProps {
  output: StructuredAiBusinessResponse;
}

function getCertaintyTone(classification: AiCertaintyClassification): SemanticTone {
  switch (classification) {
    case 'Clearly Identified':
      return 'success';
    case 'Inferred':
      return 'info';
    case 'Ambiguous':
    case 'Unverified':
      return 'warning';
    case 'Missing':
      return 'danger';
  }
}

function getConfidenceTone(confidence: AiDescriptiveConfidence): SemanticTone {
  switch (confidence) {
    case 'High Clarity':
      return 'success';
    case 'Moderate Clarity':
      return 'info';
    case 'Low Clarity':
    case 'Unverified':
      return 'warning';
  }
}

function getUrgencyTone(urgency: AiInventoryInsight['urgency']): SemanticTone {
  switch (urgency) {
    case 'Normal':
      return 'success';
    case 'Attention Needed':
      return 'warning';
    case 'Critical':
      return 'danger';
  }
}

function getSkuStatusTone(
  skuStatus: 'Verified Catalog SKU' | 'Possible Match' | 'Unknown SKU'
): SemanticTone {
  switch (skuStatus) {
    case 'Verified Catalog SKU':
      return 'success';
    case 'Possible Match':
      return 'warning';
    case 'Unknown SKU':
      return 'danger';
  }
}

export function StructuredAiOutputView({ output }: StructuredAiOutputViewProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex flex-wrap items-center gap-4">
          <StatusIndicator
            label={output.confidenceLabel}
            tone={getConfidenceTone(output.confidenceLabel)}
          />
          {output.requiresValidation && (
            <StatusIndicator label="Human Verification Required" tone="warning" />
          )}
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          {output.category} · {output.promptVersion}
        </span>
      </div>

      <p className="text-sm leading-relaxed text-slate-100">{output.summary}</p>

      {output.orderProposal && (
        <div className="rounded-lg border border-blue-500/30 bg-blue-950/20 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-300">
              <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Order Intent Extraction ({output.orderProposal.executionMode})</span>
            </div>
            <span className="text-[11px] text-slate-400">
              Read-only proposal · No order or stock record was modified
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-md border border-slate-800/80 bg-[#0A101E] p-3 text-xs sm:grid-cols-3">
            <div>
              <p className="text-slate-400">Customer Reference</p>
              <p className="mt-1 font-medium text-slate-100">
                {output.orderProposal.customerReference.matchedCompanyName ??
                  output.orderProposal.customerReference.rawName ??
                  'Not specified'}
              </p>
              {output.orderProposal.customerReference.matchedCustomerCode && (
                <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                  Code: {output.orderProposal.customerReference.matchedCustomerCode}
                </p>
              )}
              <div className="mt-1.5">
                <StatusIndicator
                  label={output.orderProposal.customerReference.classification}
                  tone={getCertaintyTone(output.orderProposal.customerReference.classification)}
                />
              </div>
            </div>
            <div>
              <p className="text-slate-400">Requested Delivery Date</p>
              <p className="mt-1 font-mono text-slate-200">
                {output.orderProposal.requestedDeliveryDate ?? 'Missing / Unspecified'}
              </p>
            </div>
            <div>
              <p className="text-slate-400">Delivery Instructions</p>
              <p className="mt-1 text-slate-200">
                {output.orderProposal.deliveryInstructions ?? 'None provided'}
              </p>
            </div>
          </div>

          {output.orderProposal.lineItems.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-slate-800/80 bg-[#0A101E]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800/80 text-slate-400">
                    <th className="px-3 py-2 font-medium">Requested Text</th>
                    <th className="px-3 py-2 font-medium">SKU / Match</th>
                    <th className="px-3 py-2 text-right font-medium">Qty</th>
                    <th className="px-3 py-2 font-medium">Catalog Verification</th>
                    <th className="px-3 py-2 font-medium">Stock Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {output.orderProposal.lineItems.map((item, idx) => (
                    <tr key={`${item.rawText}-${idx}`} className="align-top">
                      <td className="px-3 py-2.5 text-slate-200">{item.rawText}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-mono text-slate-100">
                          {item.matchedSku ?? item.requestedSku ?? 'Unresolved'}
                        </p>
                        {item.matchedProductName && (
                          <p className="mt-0.5 text-slate-400">{item.matchedProductName}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-100">
                        {item.quantity !== null ? `${item.quantity} ${item.unit ?? ''}`.trim() : 'Missing'}
                      </td>
                      <td className="px-3 py-2.5 space-y-1">
                        <StatusIndicator
                          label={item.skuStatus}
                          tone={getSkuStatusTone(item.skuStatus)}
                        />
                        <div>
                          <StatusIndicator
                            label={item.classification}
                            tone={getCertaintyTone(item.classification)}
                            showIcon={false}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-300">
                        {item.stockNote ?? 'Verify manually'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {output.productSuggestions.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
            Product Identification Suggestions
          </h4>
          <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800/80 bg-[#0A101E]">
            {output.productSuggestions.map((item, idx) => (
              <div
                key={`${item.queryReference}-${idx}`}
                className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-medium text-slate-100">
                    Query: {item.queryReference}
                    {item.suggestedSku ? (
                      <span className="ml-2 font-mono text-blue-300">
                        → {item.suggestedSku}
                        {item.suggestedProductName ? ` (${item.suggestedProductName})` : ''}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-slate-400">{item.rationale}</p>
                </div>
                <div className="shrink-0">
                  <StatusIndicator
                    label={item.matchedInCatalog ? item.classification : 'Not in Catalog'}
                    tone={
                      item.matchedInCatalog ? getCertaintyTone(item.classification) : 'warning'
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {output.inventoryInsights.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
            Inventory Analysis Insights
          </h4>
          <div className="divide-y divide-slate-800/70 rounded-lg border border-slate-800/80 bg-[#0A101E]">
            {output.inventoryInsights.map((insight, idx) => (
              <div
                key={`${insight.productName}-${idx}`}
                className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-medium text-slate-100">
                    {insight.sku ? (
                      <span className="mr-2 font-mono text-slate-300">{insight.sku}</span>
                    ) : null}
                    {insight.productName}
                  </p>
                  <p className="text-xs text-slate-400">{insight.observation}</p>
                </div>
                <div className="shrink-0">
                  <StatusIndicator label={insight.urgency} tone={getUrgencyTone(insight.urgency)} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {output.classifiedFacts.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold tracking-wide text-slate-300 uppercase">
            Classified Findings
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-800/80 bg-[#0A101E]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-400">
                  <th className="px-3 py-2 font-medium">Field</th>
                  <th className="px-3 py-2 font-medium">Value</th>
                  <th className="px-3 py-2 font-medium">Certainty</th>
                  <th className="px-3 py-2 font-medium">Verification Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {output.classifiedFacts.map((fact, idx) => (
                  <tr key={`${fact.field}-${idx}`} className="align-top">
                    <td className="px-3 py-2 font-medium text-slate-200">{fact.field}</td>
                    <td className="px-3 py-2 text-slate-100">{fact.value}</td>
                    <td className="px-3 py-2">
                      <StatusIndicator
                        label={fact.classification}
                        tone={getCertaintyTone(fact.classification)}
                      />
                    </td>
                    <td className="px-3 py-2 text-slate-400">{fact.verificationNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {(output.warnings.length > 0 ||
        output.missingInformation.length > 0 ||
        output.ambiguousInformation.length > 0 ||
        output.recommendedNextSteps.length > 0) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {output.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Warnings & Unverified Items</span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-amber-100/90">
                {output.warnings.map((warning, idx) => (
                  <li key={idx}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          {output.missingInformation.length > 0 && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Missing Information</span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-rose-100/90">
                {output.missingInformation.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {output.ambiguousInformation.length > 0 && (
            <div className="rounded-lg border border-slate-700/80 bg-[#0A101E] p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-200">
                <Info className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
                <span>Ambiguous Details</span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-300">
                {output.ambiguousInformation.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {output.recommendedNextSteps.length > 0 && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Recommended Next Steps</span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-emerald-100/90">
                {output.recommendedNextSteps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
