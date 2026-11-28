export const FACILITY_KINDS = [
  "pharmacy",
  "clinic",
  "hospital",
  "diagnostic",
  "store",
] as const;
export type FacilityKind = (typeof FACILITY_KINDS)[number];

export const FACILITY_KIND_LABEL: Record<FacilityKind, string> = {
  pharmacy: "Pharmacy",
  clinic: "Clinic",
  hospital: "Hospital",
  diagnostic: "Diagnostic or scan centre",
  store: "Health or beauty store",
};

/** Everything health: medicines, skin care, devices, tests and more. */
export const PRODUCT_CATEGORIES = [
  "Medicine",
  "Skin care and cosmetics",
  "Pain relief and muscle care",
  "Vitamins and supplements",
  "Medical devices",
  "Test kits and diagnostics",
  "First aid",
  "Mother and baby",
  "Personal and sexual health",
  "Other health products",
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const PRODUCT_FORMS = [
  "Tablet",
  "Capsule",
  "Syrup or suspension",
  "Injection",
  "Cream, gel or ointment",
  "Lotion or oil",
  "Drops",
  "Inhaler",
  "Spray",
  "Powder or sachet",
  "Device",
  "Kit",
  "Other",
] as const;

export interface Facility {
  id: string;
  name: string;
  kind: FacilityKind;
  phone: string;
  email: string;
  address: string;
  city: string;
  /** State, province or nation within the country. */
  state: string;
  /** ISO 3166-1 alpha-2 country code, e.g. "NG", "GB", "US". */
  country: string;
  /** ISO 4217 currency for this facility's prices, from its country. */
  currency: string;
  directions: string;
  openingHours: string;
  licenseNumber: string;
  services: string[];
  createdAt: string;
  /** Public URL of the recorded directions, if any. */
  directionsAudioUrl: string | null;
  directionsAudioId: string | null;
  verification: Verification;
}

/** "verified" is set only by an administrator after manual review. */
export type VerificationStatus = "none" | "pending" | "verified" | "rejected";

export interface Verification {
  status: VerificationStatus;
  note: string;
  url: string;
}

export interface VerificationEvidence {
  url: string;
  domain: string;
  title: string;
  snippet: string;
  licenceMatch: boolean;
  nameMatch: boolean;
  checkedAt: string;
}

export interface AdminVerificationItem {
  facility: Facility;
  owner: {
    id: string;
    name: string;
    email: string;
  };
  evidence: VerificationEvidence[];
  verifiedAt: string | null;
  updatedAt: string;
}

export type RegulatoryVerdict =
  "verified" | "caution" | "danger" | "unverified";

export interface RegistrySourceFinding {
  registry:
    | "NAFDAC Greenbook"
    | "NAFDAC Herbal & Traditional"
    | "NAFDAC Public Alerts"
    | "US FDA Orange Book"
    | "US FDA openFDA"
    | "US FDA Drugs@FDA"
    | "US FDA Labeling (SPL)"
    | "US FDA FAERS"
    | "Health Canada DPD"
    | "UK MHRA"
    | "UK MHRA Safety PAR"
    | "UK Product Safety Report"
    | "China NMPA"
    | "Global Pharmacovigilance"
    | "Barcode Registry";
  status: "matched" | "warning" | "recalled" | "discontinued" | "not_found";
  /**
   * How strongly this finding identifies the scanned product:
   * "code" = the printed registration number matched a registry record,
   * "name" = a registry lists a product with this name or ingredient,
   * "signal" = safety or reference context only (adverse events, labels,
   * assessment reports, news), never proof that the product is registered.
   */
  evidence?: "code" | "name" | "signal";
  title: string;
  detail: string;
  code?: string;
  url?: string;
  sourceAttribution: string;
}

export interface RegulatoryAlertFlag {
  code:
    | "CATEGORY_MISMATCH"
    | "ENTITY_MISMATCH"
    | "ACTIVE_RECALL"
    | "PRODUCT_SAFETY_NOTICE"
    | "EXPIRED_PACK"
    | "EXPIRED_LICENCE"
    | "DISCONTINUED_DRUG"
    | "FDA_BOXED_WARNING"
    | "MHRA_SAFETY_ASSESSMENT"
    | "MISSING_CN_TRACEABILITY"
    | "HERBAL_LISTED_ONLY"
    | "IMPORT_UNLISTED_LOCALLY"
    | "UNLISTED_PRODUCT"
    | "NAFDAC_CODE_NOT_FOUND"
    | "NAFDAC_NOT_COVERED"
    | "VERIFICATION_UNAVAILABLE"
    | "SUPPLIER_RISK"
    | "HOME_REGISTRY_NOT_COVERED"
    | "STALE_CACHE_FALLBACK";
  severity: "danger" | "caution" | "info";
  title: string;
  detail: string;
}

export interface RegulatoryReport {
  query: string;
  verdict: RegulatoryVerdict;
  headline: string;
  summary: string;
  nafdacCode?: string;
  nafdacPrefixDomain?:
    | "drug"
    | "cosmetic"
    | "herbal_listed"
    | "medical_device"
    | "food_beverage"
    | "unknown";
  barcode?: string;
  foreignCodes?: string[];
  manufacturer?: string;
  countryOfOrigin?: string;
  findings: RegistrySourceFinding[];
  flags: RegulatoryAlertFlag[];
  checkedAt: string;
  cached: boolean;
  staleFallback: boolean;
  staleFromDate?: string;
  unlistedWarning?: string;
  disclaimer: string;
  /** Server-issued id. Products only carry a verdict that matches a stored report. */
  reportId?: string;
  /** Registry calls that answered vs failed during this check. */
  coverage?: { ok: number; failed: number };
}

export interface Product {
  id: string;
  facilityId: string;
  name: string;
  genericName: string;
  category: string;
  form: string;
  strength: string;
  packSize: string;
  priceNgn: number | null;
  quantity: number;
  lowStockAt: number;
  batch: string;
  expiresOn: string | null;
  prescriptionOnly: boolean;
  notes: string;
  barcode: string;
  nafdacNumber: string;
  manufacturer: string;
  countryOfOrigin: string;
  regulatoryStatus: RegulatoryVerdict | "none";
  regulatorySummary: RegulatoryReport | null;
  regulatoryCheckedAt: string | null;
  updatedAt: string;
}

export type StockStatus = "in" | "low" | "out";

export function stockStatus(
  p: Pick<Product, "quantity" | "lowStockAt">,
): StockStatus {
  if (p.quantity <= 0) return "out";
  if (p.quantity <= p.lowStockAt) return "low";
  return "in";
}

/** A match from the Zelthia directory: a stocked product or a listed service. */
export interface DirectoryMatch {
  facility: Facility;
  product?: Product;
  service?: string;
}

/** A place found on the open web; never verified by Zelthia. */
export interface WebPlace {
  /** Location supported by a broader city match after a neighbourhood search. */
  widerArea?: string;
  title: string;
  url: string;
  description: string;
  source:
    | "firecrawl"
    | "tavily"
    | "you"
    | "jina"
    | "zenrows"
    | "tinyfish"
    | "registry";
}

/** A photo found by web search, linked to the page it came from. */
export interface WebImage {
  imageUrl: string;
  title: string;
  /** Page the image appears on; falls back to the image's own site. */
  sourceUrl: string;
  width?: number;
  height?: number;
}

/**
 * Formats a listed price in the facility's own currency. Product prices are
 * stored as a plain number in that currency (the column is still called
 * price_ngn from when Zelthia only served Nigeria).
 */
export function formatMoney(n: number | null, currency = "NGN") {
  if (n === null) return "Price not listed";
  try {
    return new Intl.NumberFormat(currency === "NGN" ? "en-NG" : "en", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return `${currency} ${n.toLocaleString("en")}`;
  }
}

/** Currency symbol on its own, for field labels like "Selling price (£)". */
export function currencySymbol(currency = "NGN") {
  try {
    return (
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
        currencyDisplay: "narrowSymbol",
      })
        .formatToParts(0)
        .find((p) => p.type === "currency")?.value ?? currency
    );
  } catch {
    return currency;
  }
}
