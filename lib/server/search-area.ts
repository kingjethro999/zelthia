import "server-only";
import { Country } from "country-state-city";

const words = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const countries = Country.getAllCountries();
const aliases: Record<string, string[]> = {
  GB: [
    "UK",
    "United Kingdom",
    "England",
    "Scotland",
    "Wales",
    "Northern Ireland",
  ],
  US: ["USA", "United States of America"],
};
const countryTerms = countries.flatMap((c) =>
  [c.name, ...(aliases[c.isoCode] ?? [])].map((name) => ({
    code: c.isoCode,
    name: words(name),
  })),
);

export function matchesSearchArea(
  hit: { title: string; description: string; url: string },
  country: string,
  area: string | null,
  physicalService: boolean,
) {
  if (!country) return false;
  let url: URL;
  try {
    url = new URL(hit.url);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(url.protocol)) return false;
  if (
    /(^|\.)google\.[a-z.]+$/i.test(url.hostname) &&
    /^\/(?:goto|url|search)\b/.test(url.pathname)
  )
    return false;
  if (
    physicalService &&
    (/\b(?:systematic review|meta.analysis|prospective study|retrospective study)\b/i.test(
      hit.title,
    ) ||
      /(?:^|\.)(?:pubmed\.ncbi\.nlm\.nih\.gov|zenodo\.org|doi\.org)$/.test(
        url.hostname,
      ))
  )
    return false;
  const suffix = url.hostname.toUpperCase().split(".").at(-1);
  const domainCountry = suffix === "UK" ? "GB" : suffix;
  // Generic country-code domains such as .io and .co do not establish a provider's location.
  const geographicDomain =
    domainCountry &&
    !["IO", "CO", "AI", "ME", "TV"].includes(domainCountry) &&
    countries.some((c) => c.isoCode === domainCountry);
  if (geographicDomain && domainCountry !== country) return false;
  const content =
    " " + words(hit.title + " " + hit.description + " " + url.pathname) + " ";
  const contains = (term: string) =>
    !!term && content.includes(" " + term + " ");
  const namedCountries = countryTerms.filter((c) => contains(c.name));
  if (namedCountries.length && !namedCountries.some((c) => c.code === country))
    return false;
  const inCountry =
    Boolean(geographicDomain) || namedCountries.some((c) => c.code === country);
  const inArea = (area ?? "").split(",").some((part) => contains(words(part)));
  return physicalService && area ? inArea : inArea || inCountry;
}
