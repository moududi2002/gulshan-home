"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** Copies a coupon code to the clipboard and says so for a moment. */
export function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-body-sm font-medium text-green-700 hover:bg-green-50"
    >
      {copied ? (
        <Check className="size-4" aria-hidden="true" />
      ) : (
        <Copy className="size-4" aria-hidden="true" />
      )}
      <span aria-live="polite">{copied ? "Copied" : "Copy code"}</span>
      <span className="sr-only"> {code}</span>
    </button>
  );
}
