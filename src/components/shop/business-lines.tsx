import type { BusinessProfile } from "@/server/modules/settings/settings.service";

/** Who runs the shop and how to reach them, from business settings. Unset fields are left out. */
export function BusinessLines({
  b,
  withContactLink = true,
}: {
  b: BusinessProfile;
  withContactLink?: boolean;
}) {
  return (
    <ul>
      <li>
        {b.legalName ? `${b.legalName}, trading as ${b.tradeName}` : b.tradeName}
        {b.tradeLicenseNo ? ` (trade licence ${b.tradeLicenseNo})` : ""}
      </li>
      {b.address ? <li>{b.address}</li> : null}
      {b.supportEmail ? (
        <li>
          Email: <a href={`mailto:${b.supportEmail}`}>{b.supportEmail}</a>
        </li>
      ) : null}
      {b.supportPhone ? (
        <li>
          Phone: <a href={`tel:${b.supportPhone}`}>{b.supportPhone}</a>
        </li>
      ) : null}
      {withContactLink ? (
        <li>
          Or write to us from the <a href="/contact">contact page</a>.
        </li>
      ) : null}
    </ul>
  );
}

/** "Last updated 18 Dec 2026" when the owner has set a review date; nothing otherwise. */
export function updatedOn(b: BusinessProfile): string | undefined {
  if (!b.policiesUpdatedOn) return undefined;
  const d = new Date(`${b.policiesUpdatedOn}T00:00:00+06:00`);
  return `Last updated ${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" })}`;
}
