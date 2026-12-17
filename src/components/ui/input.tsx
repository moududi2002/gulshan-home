import type { ComponentProps, ReactNode } from "react";
import { useId } from "react";
import { cn } from "@/lib/utils";

export type InputProps = Omit<ComponentProps<"input">, "prefix"> & {
  label: string;
  hint?: string;
  error?: string;
  /** Fixed text before the value, e.g. `৳` or `+880`. */
  prefix?: ReactNode;
  suffix?: ReactNode;
};

/** Text input with a visible label, hint and accessible error message. */
export function Input({
  label,
  hint,
  error,
  prefix,
  suffix,
  id,
  className,
  disabled,
  readOnly,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="text-body-sm font-medium text-ink-900">
        {label}
      </label>
      <div
        className={cn(
          "flex h-11 items-center gap-2 rounded-sm border bg-white px-3",
          "transition-colors duration-120 ease-enter",
          "focus-within:border-green-600 focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-green-600/25",
          error ? "border-danger-600" : "border-stone-200 hover:border-stone-400",
          (disabled || readOnly) && "bg-stone-100",
          disabled && "opacity-60",
        )}
      >
        {prefix ? <span className="text-body text-ink-600 tabular-nums">{prefix}</span> : null}
        <input
          id={inputId}
          disabled={disabled}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className="h-full min-w-0 flex-1 bg-transparent text-body text-ink-900 outline-none placeholder:text-ink-600/70 focus-visible:outline-none disabled:cursor-not-allowed"
          {...props}
        />
        {suffix ? <span className="text-body-sm text-ink-600">{suffix}</span> : null}
      </div>
      {hint ? (
        <p id={hintId} className="text-caption text-ink-600">
          {hint}
        </p>
      ) : null}
      <p id={errorId} aria-live="polite" className="text-caption text-danger-600 empty:hidden">
        {error}
      </p>
    </div>
  );
}
