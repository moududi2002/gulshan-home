"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { type ApiError, api } from "@/components/shop/api";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";

const STATUS_OPTIONS = [
  ["open", "Open"],
  ["in_progress", "In progress"],
  ["pending_customer", "Waiting for customer"],
  ["resolved", "Resolved"],
  ["closed", "Closed"],
] as const;
const PRIORITY_OPTIONS = ["low", "normal", "high", "urgent"] as const;

/** Status, priority and escalation for one ticket. Each change is one PATCH (audited). */
export function TicketControls({
  apiBase,
  status,
  priority,
  escalationLevel,
}: {
  apiBase: string;
  status: string;
  priority: string;
  escalationLevel: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function patch(key: string, body: Record<string, unknown>) {
    setBusy(key);
    setError(null);
    try {
      await api("PATCH", apiBase, body);
      router.refresh();
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3">
        <Select
          label="Status"
          value={status === "escalated" ? "" : status}
          disabled={busy !== null}
          onChange={(e) => patch("status", { status: e.target.value })}
        >
          {status === "escalated" ? <option value="">Escalated</option> : null}
          {STATUS_OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <Select
          label="Priority"
          value={priority}
          disabled={busy !== null}
          onChange={(e) => patch("priority", { priority: e.target.value })}
        >
          {PRIORITY_OPTIONS.map((p) => (
            <option key={p} value={p}>
              {p[0].toUpperCase() + p.slice(1)}
            </option>
          ))}
        </Select>
      </div>
      {status !== "closed" && escalationLevel < 3 ? (
        <Button
          variant="secondary"
          size="sm"
          loading={busy === "escalate"}
          onClick={() => patch("escalate", { escalate: true })}
        >
          Escalate to level {escalationLevel + 1}
        </Button>
      ) : null}
      <p aria-live="polite" className="text-body-sm text-danger-600 empty:hidden">
        {error}
      </p>
    </div>
  );
}
