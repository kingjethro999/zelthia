"use client";

import { emergencyNumber } from "@/lib/emergency";
import { useSession } from "@/lib/store/session";
import { useUserGeo } from "@/lib/store/location";

export function EmergencyContact() {
  const geo = useUserGeo();
  const home = useSession((s) => s.profile.country);
  const detected = geo && geo.source !== "default" && geo.country ? geo : null;
  const homeNumber = emergencyNumber(home);
  const liveNumber = emergencyNumber(detected?.country);
  const showHome =
    home &&
    homeNumber &&
    (!detected || (detected.source !== "device" && detected.country !== home));
  const dial = (number: string, country: string) => (
    <a
      className="font-semibold underline-offset-4 hover:underline"
      href={`tel:${number}`}
    >
      {number} in {country}
    </a>
  );
  if (!showHome && !detected) return <span>local emergency services</span>;
  return (
    <span>
      {detected ? (
        <>
          {liveNumber
            ? dial(liveNumber, detected.countryName)
            : `local emergency services in ${detected.countryName}`}
          {detected.source !== "device" && " (estimated from your connection)"}
        </>
      ) : null}
      {detected && showHome ? " or " : null}
      {showHome ? (
        <>
          {dial(
            homeNumber,
            new Intl.DisplayNames(["en"], { type: "region" }).of(home) ?? home,
          )}{" "}
          (your saved country)
        </>
      ) : null}
    </span>
  );
}
