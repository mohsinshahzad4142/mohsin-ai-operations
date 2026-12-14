export type DemoOrderSource = 'Email Attachment' | 'PDF Upload' | 'EDI / Portal' | 'Manual Draft';

export type DemoOrderStatus =
  | 'Pending Extraction'
  | 'Validation Required'
  | 'Awaiting Approval'
  | 'Approved'
  | 'Fulfilled';

export interface OrderRecord {
  id: string;
  poNumber: string;
  customerName: string;
  customerCode: string;
  source: DemoOrderSource;
  lineItemsCount: number;
  totalAmountCents: number;
  currency: 'USD';
  status: DemoOrderStatus;
  receivedAt: string;
  confidencePercent: number;
  isDemoData: true;
}

export type CustomerTier = 'Wholesale Partner' | 'Regional Distributor' | 'Enterprise Account';
export type AccountStanding = 'Active' | 'Credit Review' | 'Hold';

export interface CustomerRecord {
  id: string;
  companyName: string;
  accountCode: string;
  primaryContact: string;
  contactEmail: string;
  tier: CustomerTier;
  paymentTerms: string;
  creditLimitCents: number;
  openOrdersCount: number;
  standing: AccountStanding;
  isDemoData: true;
}

export type StockStatus = 'In Stock' | 'Low Stock' | 'Reorder Triggered' | 'Out of Stock';

export interface InventoryItem {
  sku: string;
  name: string;
  category: string;
  warehouseLocation: string;
  availableUnits: number;
  reservedUnits: number;
  reorderPoint: number;
  unitPriceCents: number;
  status: StockStatus;
  isDemoData: true;
}

export type ExtractionStatus = 'Queued' | 'Extracted' | 'Needs Review' | 'Failed';

export interface AiExtractionJob {
  id: string;
  documentName: string;
  channel: 'Inbound Email' | 'PDF Portal';
  senderDomain: string;
  detectedCustomer: string;
  matchedLineItems: number;
  totalLineItems: number;
  confidencePercent: number;
  status: ExtractionStatus;
  submittedAt: string;
  isDemoData: true;
}

export type WorkflowState = 'Active' | 'Paused' | 'Draft';

export interface AutomationWorkflow {
  id: string;
  name: string;
  triggerType: string;
  actionSummary: string;
  approvalGate: string;
  state: WorkflowState;
  lastDemoRun: string;
  isDemoData: true;
}

export type ApprovalDecisionStatus = 'Pending Review' | 'Approved' | 'Changes Requested';
export type ApprovalPriority = 'Standard' | 'High Value' | 'Inventory Exception';

export interface ApprovalRequest {
  id: string;
  orderId: string;
  poNumber: string;
  customerName: string;
  reason: string;
  priority: ApprovalPriority;
  orderTotalCents: number;
  requestedBy: string;
  requestedAt: string;
  status: ApprovalDecisionStatus;
  isDemoData: true;
}

export type ActivityCategory = 'Order' | 'Inventory' | 'AI Extraction' | 'Workflow' | 'Governance';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  category: ActivityCategory;
  summary: string;
  referenceId: string;
  outcome: 'Completed' | 'Flagged' | 'Recorded';
  isDemoData: true;
}

export interface OperationalNotification {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  targetPage: import('./navigation').NavPageId;
  severity: 'info' | 'warning' | 'critical';
  isDemoData: true;
}

export interface AnalyticsSnapshot {
  monthlyOrderVolume: Array<{
    month: string;
    automatedCount: number;
    manualReviewCount: number;
  }>;
  channelBreakdown: Array<{
    channel: string;
    sharePercent: number;
    orderCount: number;
  }>;
  isDemoData: true;
}
