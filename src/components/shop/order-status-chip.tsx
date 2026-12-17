import { AlertCircle, CheckCircle2, CircleDot, CircleSlash, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { type OrderStatusName, STATUS_LABEL, statusTone } from "./order-status";

const TONE = {
  neutral: { cls: "bg-stone-100 text-ink-900", Icon: Clock },
  progress: { cls: "bg-green-50 text-green-800", Icon: CircleDot },
  attention: { cls: "bg-saffron-100 text-saffron-700", Icon: AlertCircle },
  success: { cls: "bg-green-700 text-white", Icon: CheckCircle2 },
  stopped: { cls: "bg-stone-100 text-ink-600", Icon: CircleSlash },
} as const;

/** Order status as text plus icon (never colour alone). */
export function OrderStatusChip({ status, staff = false }: { status: OrderStatusName; staff?: boolean }) {
  const { cls, Icon } = TONE[statusTone(status)];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-medium",
        cls,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {staff && status === "awaiting_customer_approval" ? "Waiting for customer" : STATUS_LABEL[status]}
    </span>
  );
}
