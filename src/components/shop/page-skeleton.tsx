import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder for a shop page while its live data (cart, area, stock) loads. */
export function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="mx-auto w-full max-w-content px-4 py-8 md:px-8">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-3 h-5 w-80 max-w-full" />
      <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="aspect-3/4 rounded-lg" />
        ))}
      </div>
    </div>
  );
}
