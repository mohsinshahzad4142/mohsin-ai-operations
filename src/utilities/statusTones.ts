import type { SemanticTone } from '../components/ui/StatusIndicator';
import type { InventoryTransactionType, OrderStatus } from '../types';

export function getOrderStatusTone(status: OrderStatus | string): SemanticTone {
  switch (status) {
    case 'Delivered':
    case 'Processed':
      return 'success';
    case 'Confirmed':
    case 'Processing':
    case 'Shipped':
      return 'info';
    case 'Pending':
    case 'Awaiting Approval':
      return 'warning';
    case 'Cancelled':
      return 'danger';
    case 'Draft':
    default:
      return 'neutral';
  }
}

export function getInventoryTxTone(type: InventoryTransactionType): SemanticTone {
  switch (type) {
    case 'Stock In':
    case 'Reservation Release':
      return 'success';
    case 'Order Reservation':
      return 'warning';
    case 'Stock Out':
      return 'danger';
    case 'Adjustment':
    default:
      return 'info';
  }
}
