import { SearchX } from "lucide-react";
import { Container } from "@/components/shop/container";
import { EmptyState } from "@/components/shop/empty-state";

/** Shown inside the shop layout when a product, category or order does not exist (or is not yours). */
export default function ShopNotFound() {
  return (
    <Container className="py-12 md:py-16">
      <h1 className="sr-only">Page not found</h1>
      <EmptyState
        icon={<SearchX className="size-8" aria-hidden="true" />}
        title="We could not find that page"
        body="The link may be old, or the item is no longer sold. Everything else is a search away."
        action={{ href: "/shop", label: "Browse all products" }}
      />
    </Container>
  );
}
