import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Loading placeholder. The pulse stops automatically under reduced motion. */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div aria-hidden="true" className={cn("animate-pulse rounded-sm bg-stone-100", className)} {...props} />
  );
}
