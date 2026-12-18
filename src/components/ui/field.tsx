import type { ComponentProps } from "react";
import { useId } from "react";
import { cn } from "@/lib/utils";

const control =
  "w-full rounded-sm border bg-white text-body text-ink-900 outline-none transition-colors duration-120 hover:border-stone-400 focus:border-green-600 focus:outline-2 focus:outline-offset-0 focus:outline-green-600 focus:outline-solid disabled:cursor-not-allowed disabled:bg-stone-100";

type Common = { label: string; hint?: string; error?: string };

function Frame({
  id,
  label,
  hint,
  error,
  className,
  children,
}: Common & { id: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-body-sm font-medium text-ink-900">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-caption text-ink-600">
          {hint}
        </p>
      ) : null}
      <p id={`${id}-error`} aria-live="polite" className="text-caption text-danger-600 empty:hidden">
        {error}
      </p>
    </div>
  );
}

function describedBy(id: string, hint?: string, error?: string) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
}

/** Multi-line text with a visible label, hint and accessible error (same rules as Input). */
export function Textarea({
  label,
  hint,
  error,
  id,
  className,
  ...props
}: Common & ComponentProps<"textarea">) {
  const gen = useId();
  const tid = id ?? gen;
  return (
    <Frame id={tid} label={label} hint={hint} error={error} className={className}>
      <textarea
        id={tid}
        rows={5}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(tid, hint, error)}
        className={cn(control, "p-3", error ? "border-danger-600" : "border-stone-200")}
        {...props}
      />
    </Frame>
  );
}

/** Native select with a visible label. */
export function Select({
  label,
  hint,
  error,
  id,
  className,
  children,
  ...props
}: Common & ComponentProps<"select">) {
  const gen = useId();
  const sid = id ?? gen;
  return (
    <Frame id={sid} label={label} hint={hint} error={error} className={className}>
      <select
        id={sid}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(sid, hint, error)}
        className={cn(control, "h-11 px-3", error ? "border-danger-600" : "border-stone-200")}
        {...props}
      >
        {children}
      </select>
    </Frame>
  );
}
