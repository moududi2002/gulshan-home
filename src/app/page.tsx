import { MapPin } from "lucide-react";

const SERVICE_AREAS = ["Gulshan 1", "Gulshan 2", "Banani"];

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-content flex-1 flex-col justify-center px-4 py-16 md:px-8">
      <p className="text-body-sm font-medium tracking-wide text-green-700">Gulshan Home</p>
      <h1 className="mt-4 max-w-2xl font-display text-h1 font-semibold md:text-display">
        Groceries and daily essentials from your neighbourhood stores.
      </h1>
      <p className="mt-4 max-w-xl text-body text-ink-600">
        We are building the store now. Delivery will start in these areas first:
      </p>
      <ul className="mt-6 flex flex-wrap gap-2" aria-label="Service areas">
        {SERVICE_AREAS.map((area) => (
          <li
            key={area}
            className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1.5 text-body-sm"
          >
            <MapPin className="size-4 text-green-700" aria-hidden="true" />
            {area}
          </li>
        ))}
      </ul>
    </main>
  );
}
