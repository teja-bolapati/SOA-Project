import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';

export function StockStatusLabel({
  status,
  available,
}: {
  status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'EXPIRED';
  available: number;
}) {
  if (status === 'IN_STOCK') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 tabular-nums">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        In Stock ({available})
      </span>
    );
  }
  if (status === 'LOW_STOCK') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 tabular-nums">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Low Stock ({available})
      </span>
    );
  }
  if (status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        Expired Batch Quarantined
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700">
      <XCircle className="w-3.5 h-3.5 shrink-0" />
      Out of Stock
    </span>
  );
}

export function OrderStatusLabel({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  if (['CONFIRMED', 'DELIVERED', 'SUCCESS'].includes(normalized)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        {normalized.replace(/_/g, ' ')}
      </span>
    );
  }
  if (['FAILED', 'CANCELLED', 'REFUNDED'].includes(normalized)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        {normalized.replace(/_/g, ' ')}
      </span>
    );
  }
  if (['SHIPPED', 'OUT_FOR_DELIVERY', 'PACKED', 'PROCESSING'].includes(normalized)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#02475B]">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        {normalized.replace(/_/g, ' ')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      {normalized.replace(/_/g, ' ')}
    </span>
  );
}
