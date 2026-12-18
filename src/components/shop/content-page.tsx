import type { ReactNode } from "react";
import { Container } from "@/components/shop/container";
import { cn } from "@/lib/utils";

/** Frame for text pages (About, FAQ, Privacy, Terms): readable width, one H1, optional date line. */
export function ContentPage({
  title,
  intro,
  meta,
  children,
}: {
  title: string;
  intro?: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Container className="max-w-3xl py-10 md:py-14">
      <h1 className="font-display text-h1 font-semibold text-ink-900">{title}</h1>
      {meta ? <p className="mt-2 text-body-sm text-ink-600">{meta}</p> : null}
      {intro ? <div className="mt-4 text-h3 font-normal text-ink-600">{intro}</div> : null}
      <div className="mt-8 space-y-10">{children}</div>
    </Container>
  );
}

/** A titled section with comfortable reading rhythm for paragraphs and lists inside. */
export function ContentSection({
  id,
  title,
  children,
  className,
}: {
  id?: string;
  title: string;
  children: ReactNode;
  className?: string;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className={cn("scroll-mt-28", className)}>
      <h2 id={headingId} className="text-h2 font-semibold text-ink-900">
        {title}
      </h2>
      <div
        className={cn(
          "mt-3 space-y-3 text-body text-ink-900",
          "[&_a:not([data-button])]:font-medium [&_a:not([data-button])]:text-green-700 [&_a:not([data-button])]:underline [&_a:not([data-button])]:underline-offset-4",
          "[&_li]:pl-1 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5",
        )}
      >
        {children}
      </div>
    </section>
  );
}
