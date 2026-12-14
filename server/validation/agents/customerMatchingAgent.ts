import type { ExtractedCustomerInformation } from '../../documents/types.ts';
import type {
  CustomerMatchCandidate,
  CustomerValidationResult,
  DbCustomerRecord,
  ValidationIssue,
} from '../types.ts';

function normalizeCompanyToken(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|co|company|limited|gmbh|plc)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toCandidate(customer: DbCustomerRecord, matchReason: string): CustomerMatchCandidate {
  return {
    id: customer.id,
    customer_code: customer.customer_code,
    company_name: customer.company_name,
    contact_name: customer.contact_name,
    email: customer.email,
    is_archived: customer.is_archived,
    match_reason: matchReason,
  };
}

export class CustomerMatchingAgent {
  readonly agentName = 'CustomerMatchingAgent';

  run(params: {
    extractedCustomer: ExtractedCustomerInformation;
    organizationCustomers: DbCustomerRecord[];
  }): {
    result: CustomerValidationResult;
    issues: ValidationIssue[];
  } {
    const ext = params.extractedCustomer;
    const customers = params.organizationCustomers;
    const issues: ValidationIssue[] = [];

    const sourceEvidence = ext.source_snippet
      ? `${ext.page_number ? `Page ${ext.page_number}: ` : ''}"${ext.source_snippet}"`
      : null;

    const hasAnyIdentifier = Boolean(
      ext.company_name || ext.customer_reference || ext.email || ext.contact_name
    );

    if (!hasAnyIdentifier) {
      issues.push({
        id: 'customer-missing',
        category: 'Customer',
        severity: 'Critical',
        code: 'CUSTOMER_MISSING',
        description: 'No customer company name, customer code, or contact email was extracted from the source document.',
        affected_field: 'customer_information',
        item_index: null,
        extracted_value: null,
        verified_database_value: null,
        source_evidence: sourceEvidence,
        catalog_or_inventory_evidence: `${customers.length} organization customers checked`,
        suggested_action: 'Identify the customer manually from source correspondence before creating an order.',
        requires_human_review: true,
        authority: 'Deterministic Rule',
      });

      return {
        result: {
          status: 'Missing',
          match_basis: 'none',
          extracted_company_name: ext.company_name,
          extracted_contact_name: ext.contact_name,
          extracted_email: ext.email,
          extracted_customer_reference: ext.customer_reference,
          source_snippet: ext.source_snippet,
          matched_customer: null,
          candidate_matches: [],
          requires_human_review: true,
        },
        issues,
      };
    }

    // 1. Exact customer_code match via customer_reference
    if (ext.customer_reference) {
      const refNorm = ext.customer_reference.trim().toLowerCase();
      const codeMatches = customers.filter(
        (c) => c.customer_code.trim().toLowerCase() === refNorm
      );
      if (codeMatches.length === 1) {
        return this.finalizeExactMatch(codeMatches[0], 'customer_code', 'Exact customer code match', ext, sourceEvidence, issues);
      }
      if (codeMatches.length > 1) {
        return this.finalizeAmbiguous(
          codeMatches.map((c) => toCandidate(c, 'Multiple customers matched customer_code')),
          ext,
          ext.customer_reference,
          sourceEvidence,
          issues
        );
      }
    }

    // 2. Exact email match
    if (ext.email) {
      const emailNorm = ext.email.trim().toLowerCase();
      const emailMatches = customers.filter(
        (c) => (c.email ?? '').trim().toLowerCase() === emailNorm
      );
      if (emailMatches.length === 1) {
        return this.finalizeExactMatch(emailMatches[0], 'email', 'Exact customer email match', ext, sourceEvidence, issues);
      }
      if (emailMatches.length > 1) {
        return this.finalizeAmbiguous(
          emailMatches.map((c) => toCandidate(c, `Shared email address (${ext.email})`)),
          ext,
          ext.email,
          sourceEvidence,
          issues
        );
      }
    }

    // 3. Exact normalized company name match
    if (ext.company_name) {
      const exactRawNorm = ext.company_name.trim().toLowerCase();
      const companyTokenNorm = normalizeCompanyToken(ext.company_name);

      const exactMatches = customers.filter((c) => {
        const cRaw = c.company_name.trim().toLowerCase();
        const cTok = normalizeCompanyToken(c.company_name);
        return cRaw === exactRawNorm || (companyTokenNorm.length >= 3 && cTok === companyTokenNorm);
      });

      if (exactMatches.length === 1) {
        return this.finalizeExactMatch(
          exactMatches[0],
          'company_name_exact',
          'Exact normalized company name match',
          ext,
          sourceEvidence,
          issues
        );
      }
      if (exactMatches.length > 1) {
        return this.finalizeAmbiguous(
          exactMatches.map((c) => toCandidate(c, 'Multiple customers matched company name')),
          ext,
          ext.company_name,
          sourceEvidence,
          issues
        );
      }
    }

    // 4. Ranked candidate suggestions (never auto-assigned)
    const searchNorm = normalizeCompanyToken(ext.company_name);
    const searchWords = new Set(searchNorm.split(' ').filter((w) => w.length >= 3));
    const scoredCandidates: Array<{ customer: DbCustomerRecord; score: number; reason: string }> = [];

    for (const c of customers) {
      let score = 0;
      const reasons: string[] = [];
      const candNorm = normalizeCompanyToken(c.company_name);

      if (searchNorm && candNorm) {
        if (candNorm.includes(searchNorm) || searchNorm.includes(candNorm)) {
          score += 3;
          reasons.push('Partial company name overlap');
        } else if (searchWords.size > 0) {
          const candWords = candNorm.split(' ').filter((w) => w.length >= 3);
          const overlap = candWords.filter((w) => searchWords.has(w)).length;
          if (overlap > 0) {
            score += overlap;
            reasons.push(`${overlap} shared name keyword(s)`);
          }
        }
      }

      if (
        ext.contact_name &&
        c.contact_name &&
        c.contact_name.trim().toLowerCase() === ext.contact_name.trim().toLowerCase()
      ) {
        score += 2;
        reasons.push('Matching contact name');
      }

      if (score > 0) {
        scoredCandidates.push({
          customer: c,
          score,
          reason: reasons.join('; '),
        });
      }
    }

    scoredCandidates.sort((a, b) => b.score - a.score);
    const candidates = scoredCandidates
      .slice(0, 4)
      .map((entry) => toCandidate(entry.customer, entry.reason));

    const extractedSummary =
      [ext.company_name, ext.customer_reference, ext.email].filter(Boolean).join(' · ') || 'Unknown';

    issues.push({
      id: 'customer-not-found',
      category: 'Customer',
      severity: 'Critical',
      code: 'CUSTOMER_NOT_FOUND',
      description: `No exact customer record matched "${extractedSummary}" in this organization.`,
      affected_field: 'customer_information',
      item_index: null,
      extracted_value: extractedSummary,
      verified_database_value: null,
      source_evidence: sourceEvidence,
      catalog_or_inventory_evidence:
        candidates.length > 0
          ? `${candidates.length} possible candidate(s) found for manual review`
          : `Checked ${customers.length} customer record(s) — 0 matches`,
      suggested_action:
        candidates.length > 0
          ? 'Review candidate customers manually or create a new customer record in Customers.'
          : 'Verify the customer identity or add the customer record before creating an order.',
      requires_human_review: true,
      authority: 'Deterministic Rule',
    });

    return {
      result: {
        status: 'Not Found',
        match_basis: 'none',
        extracted_company_name: ext.company_name,
        extracted_contact_name: ext.contact_name,
        extracted_email: ext.email,
        extracted_customer_reference: ext.customer_reference,
        source_snippet: ext.source_snippet,
        matched_customer: null,
        candidate_matches: candidates,
        requires_human_review: true,
      },
      issues,
    };
  }

  private finalizeExactMatch(
    customer: DbCustomerRecord,
    basis: 'customer_code' | 'email' | 'company_name_exact',
    reason: string,
    ext: ExtractedCustomerInformation,
    sourceEvidence: string | null,
    issues: ValidationIssue[]
  ): { result: CustomerValidationResult; issues: ValidationIssue[] } {
    const candidate = toCandidate(customer, reason);

    if (customer.is_archived) {
      issues.push({
        id: 'customer-archived',
        category: 'Customer',
        severity: 'Critical',
        code: 'CUSTOMER_ARCHIVED',
        description: `Matched customer "${customer.company_name}" (${customer.customer_code}) is archived in the database.`,
        affected_field: 'customer_information',
        item_index: null,
        extracted_value: ext.company_name ?? ext.customer_reference ?? ext.email,
        verified_database_value: `${customer.company_name} (${customer.customer_code}) [Archived]`,
        source_evidence: sourceEvidence,
        catalog_or_inventory_evidence: 'Customer record has is_archived = true',
        suggested_action: 'Confirm whether to unarchive this customer account or assign an active account.',
        requires_human_review: true,
        authority: 'Deterministic Rule',
      });

      return {
        result: {
          status: 'Archived Match',
          match_basis: basis,
          extracted_company_name: ext.company_name,
          extracted_contact_name: ext.contact_name,
          extracted_email: ext.email,
          extracted_customer_reference: ext.customer_reference,
          source_snippet: ext.source_snippet,
          matched_customer: candidate,
          candidate_matches: [],
          requires_human_review: true,
        },
        issues,
      };
    }

    return {
      result: {
        status: 'Exact Match',
        match_basis: basis,
        extracted_company_name: ext.company_name,
        extracted_contact_name: ext.contact_name,
        extracted_email: ext.email,
        extracted_customer_reference: ext.customer_reference,
        source_snippet: ext.source_snippet,
        matched_customer: candidate,
        candidate_matches: [],
        requires_human_review: false,
      },
      issues,
    };
  }

  private finalizeAmbiguous(
    candidates: CustomerMatchCandidate[],
    ext: ExtractedCustomerInformation,
    extractedVal: string,
    sourceEvidence: string | null,
    issues: ValidationIssue[]
  ): { result: CustomerValidationResult; issues: ValidationIssue[] } {
    issues.push({
      id: 'customer-ambiguous',
      category: 'Customer',
      severity: 'Critical',
      code: 'CUSTOMER_AMBIGUOUS',
      description: `Multiple organization customer records (${candidates.length}) matched "${extractedVal}". Automatic assignment was blocked.`,
      affected_field: 'customer_information',
      item_index: null,
      extracted_value: extractedVal,
      verified_database_value: candidates.map((c) => `${c.company_name} (${c.customer_code})`).join(', '),
      source_evidence: sourceEvidence,
      catalog_or_inventory_evidence: `${candidates.length} matching records require disambiguation`,
      suggested_action: 'Select the intended customer account manually during human review.',
      requires_human_review: true,
      authority: 'Deterministic Rule',
    });

    return {
      result: {
        status: 'Ambiguous Match',
        match_basis: 'multiple_candidates',
        extracted_company_name: ext.company_name,
        extracted_contact_name: ext.contact_name,
        extracted_email: ext.email,
        extracted_customer_reference: ext.customer_reference,
        source_snippet: ext.source_snippet,
        matched_customer: null,
        candidate_matches: candidates,
        requires_human_review: true,
      },
      issues,
    };
  }
}

export const defaultCustomerMatchingAgent = new CustomerMatchingAgent();
