"use client";

import { useState, useEffect } from "react";

interface CountryOption {
  code: string;
  name: string;
  phoneCode: string;
}

let countriesCache: Promise<CountryOption[]> | null = null;
function loadCountries(): Promise<CountryOption[]> {
  countriesCache ??= fetch("/api/geo/countries")
    .then((r) => {
      if (!r.ok) throw new Error("Country list unavailable");
      return r.json();
    })
    .then((d: { countries: CountryOption[] }) => {
      if (!Array.isArray(d.countries)) throw new Error("Invalid country list");
      return d.countries;
    })
    .catch(() => {
      countriesCache = null;
      return [];
    });
  return countriesCache;
}

export function useCountries() {
  const [list, setList] = useState<CountryOption[]>([]);
  useEffect(() => {
    let live = true;
    void loadCountries().then((c) => live && setList(c));
    return () => {
      live = false;
    };
  }, []);
  return list;
}
