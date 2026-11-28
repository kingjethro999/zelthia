import {
  BiometricProfile,
  hasActiveBiometrics,
  TriageLevel,
  CareReferral,
} from "./types";

import { emergencyNumber } from "@/lib/emergency";

interface FallbackResult {
  message: string;
  triageLevel: TriageLevel;
  referral?: CareReferral;
}

export function generateClinicalFallback(
  userQuery: string,
  biometrics?: BiometricProfile,
  options: {
    country?: string;
    estimatedCountry?: string;
    emergency?: boolean;
    defaultReply?: string;
    availabilityOnly?: boolean;
  } = {},
): FallbackResult {
  const query = userQuery.toLowerCase().replace(/[’‘]/g, "'");
  const hasBio = hasActiveBiometrics(biometrics);

  // 1. Critical Emergency Red Flags check
  const urgentKeywords = [
    "chest pain",
    "heart attack",
    "shortness of breath",
    "difficulty breathing",
    "i'm struggling to breathe",
    "i am struggling to breathe",
    "my lips are swelling",
    "cannot breathe",
    "can't breathe",
    "choking",
    "stroke",
    "slurred speech",
    "facial droop",
    "numbness one side",
    "paralysis",
    "unconscious",
    "passed out",
    "severe bleeding",
    "coughing blood",
    "anaphylaxis",
    "throat swelling",
    "swollen tongue",
    "suicide",
    "kill myself",
    "overdose",
    "seizure",
    "convulsion",
    "stiff neck with fever",
  ];

  if (options.emergency || urgentKeywords.some((kw) => query.includes(kw))) {
    const number = emergencyNumber(options.country);
    const action =
      number && options.estimatedCountry
        ? `If you’re in ${options.estimatedCountry}, call ${number} now.`
        : `Call ${number ?? "your local emergency number"} now.`;
    return {
      triageLevel: "urgent",
      referral: {
        recommended: true,
        facilityType: "emergency",
        searchQuery: "Emergency Care Center",
        actionText: "Find Nearest Emergency Facility",
        reason: "Immediate in-person emergency evaluation is required.",
      },
      message: `${action} If someone is nearby, ask them to stay with you and help you get emergency care. If an ambulance can't reach you, have someone take you to the nearest emergency department. Don't drive yourself.`,
    };
  }

  // 2. Biometric Contraindication Warnings
  const bioAlerts: string[] = [];
  if (hasBio && biometrics) {
    const allergies = (biometrics.allergies || []).map((a) => a.toLowerCase());
    const conditions = (biometrics.chronicConditions || []).map((c) =>
      c.toLowerCase(),
    );
    const meds = (biometrics.currentMedications || []).map((m) =>
      m.toLowerCase(),
    );

    // Allergy checks
    if (allergies.some((a) => a.includes("penicillin"))) {
      if (
        query.includes("amoxicillin") ||
        query.includes("augmentin") ||
        query.includes("ampicillin") ||
        query.includes("penicillin")
      ) {
        bioAlerts.push(
          "You’ve listed a penicillin allergy. Amoxicillin, ampicillin and Augmentin are all penicillins and could cause a severe allergic reaction. Check with your prescriber before taking any of them.",
        );
      }
    }

    if (allergies.some((a) => a.includes("sulfa"))) {
      if (
        query.includes("bactrim") ||
        query.includes("septrin") ||
        query.includes("co-trimoxazole") ||
        query.includes("sulfa")
      ) {
        bioAlerts.push(
          "You’ve listed a sulfa allergy. Avoid sulfonamide antibiotics such as Septrin or Bactrim because they could cause a severe allergic reaction.",
        );
      }
    }

    if (
      allergies.some(
        (a) =>
          a.includes("nsaid") ||
          a.includes("aspirin") ||
          a.includes("ibuprofen"),
      )
    ) {
      if (
        query.includes("ibuprofen") ||
        query.includes("aspirin") ||
        query.includes("diclofenac") ||
        query.includes("naproxen")
      ) {
        bioAlerts.push(
          "You’ve listed an allergy to aspirin or a related anti-inflammatory. Avoid ibuprofen, diclofenac and naproxen, and ask a pharmacist whether paracetamol is suitable for you.",
        );
      }
    }

    // Condition checks
    if (
      conditions.some(
        (c) => c.includes("hypertension") || c.includes("high blood pressure"),
      )
    ) {
      if (
        query.includes("cold") ||
        query.includes("decongestant") ||
        query.includes("pseudoephedrine") ||
        query.includes("sinus")
      ) {
        bioAlerts.push(
          "Since you have high blood pressure, check cold and sinus remedies for pseudoephedrine or phenylephrine. Both can raise blood pressure. A pharmacist can help you find one without a decongestant.",
        );
      }
    }

    if (conditions.some((c) => c.includes("asthma"))) {
      if (
        query.includes("ibuprofen") ||
        query.includes("aspirin") ||
        query.includes("diclofenac")
      ) {
        bioAlerts.push(
          "Ibuprofen and aspirin can make breathing harder for some people with asthma. Ask a pharmacist whether paracetamol would be a safer option for you.",
        );
      }
    }

    if (conditions.some((c) => c.includes("diabetes"))) {
      if (query.includes("cough syrup") || query.includes("syrup")) {
        bioAlerts.push(
          "Since you have diabetes, check the syrup label for added sugar. A pharmacist can help you find a sugar-free option.",
        );
      }
    }

    // Drug-Drug interactions
    if (
      meds.some(
        (m) =>
          m.includes("lisinopril") ||
          m.includes("enalapril") ||
          m.includes("ramipril"),
      )
    ) {
      if (query.includes("potassium")) {
        bioAlerts.push(
          "The blood pressure medicine in your profile can raise your potassium level. Check with your pharmacist or prescriber before taking a potassium supplement or using a salt substitute that contains potassium.",
        );
      }
      if (query.includes("ibuprofen") || query.includes("pain relief")) {
        bioAlerts.push(
          "The ACE inhibitor in your profile can interact with ibuprofen and other anti-inflammatories. Taking them regularly can strain your kidneys and make your blood pressure harder to control.",
        );
      }
    }
  }

  const withAlerts = (advice: string) => [...bioAlerts, advice].join("\n\n");

  if (options.availabilityOnly && options.defaultReply)
    return { triageLevel: "low", message: withAlerts(options.defaultReply) };

  // 3. Scenario: Fever / Malaria / Body aches
  if (
    query.includes("fever") ||
    query.includes("malaria") ||
    query.includes("chills") ||
    query.includes("typhoid") ||
    query.includes("temperature")
  ) {
    return {
      triageLevel: "moderate",
      referral: {
        recommended: true,
        facilityType: "pharmacy",
        searchQuery: "Artemether/Lumefantrine",
        actionText: "Check Malaria Medications & RDT Kits",
        reason:
          "Find verified Artemether/Lumefantrine and Rapid Diagnostic Kits at nearby Zelthia pharmacies.",
      },
      message:
        withAlerts(`Fever and chills can have several causes. If malaria is a possibility, a clinic or pharmacy can do a finger-prick test before you start malaria medicine. Sip water or oral rehydration solution while you arrange care.

Get urgent care if you can't keep fluids down, feel confused or very drowsy, have a seizure, or notice yellow eyes or unusually dark urine. A fever above 39.5°C (103°F) that stays high after paracetamol also needs urgent care.`),
    };
  }

  // 4. Scenario: Skin Rash / Itch / Cream
  if (
    query.includes("rash") ||
    query.includes("skin") ||
    query.includes("itching") ||
    query.includes("eczema") ||
    query.includes("dermatitis")
  ) {
    return {
      triageLevel: "low",
      referral: {
        recommended: true,
        facilityType: "pharmacy",
        searchQuery: "Hydrocortisone cream",
        actionText: "Check Pharmacy Stock for Dermatology Creams",
        reason:
          "Locate soothing topical creams and antihistamines in local partner stock.",
      },
      message:
        withAlerts(`For an itchy patch, a cool damp cloth may help. Wash gently with lukewarm water and a fragrance-free soap. A pharmacist can look at the rash before you choose a cream. Avoid steroid creams on broken or weeping skin, ringworm or blisters because they can worsen some infections.

Get medical care if the rash spreads quickly, becomes warm or more painful, or starts to ooze pus or form a yellow crust. If your face or lips swell, you have trouble swallowing or breathing, or you develop widespread hives, get emergency help now.`),
    };
  }

  // 5. Antibiotics inquiry
  if (
    query.includes("antibiotic") ||
    query.includes("amoxicillin") ||
    query.includes("ciprofloxacin") ||
    query.includes("augmentin")
  ) {
    return {
      triageLevel: "moderate",
      referral: {
        recommended: true,
        facilityType: "pharmacy",
        searchQuery: "Antibiotics",
        actionText: "Check Real-Time Pharmacy Stock & Locations",
        reason:
          "Search licensed community pharmacies for verified prescription stock and landmark directions.",
      },
      message:
        withAlerts(`A clinician can check whether an antibiotic will help. Antibiotics treat bacterial infections and won't help a cold or flu. If one was prescribed for you, follow the prescribed dose and course. Avoid leftover tablets or anyone else's prescription.

Get medical care right away if you have a persistent high fever, a racing pulse, worsening pain in one area or red streaks spreading from a wound.`),
    };
  }

  // 6. Scenario: Drug interactions check
  if (
    query.includes("drug interaction") ||
    query.includes("interaction") ||
    query.includes("combine") ||
    /\btake\b[^.!?\n]{0,80}\btogether\b/.test(query) ||
    query.includes("side effect")
  ) {
    const medList = biometrics?.currentMedications?.join(", ");
    return {
      triageLevel: "low",
      referral: {
        recommended: true,
        facilityType: "pharmacy",
        searchQuery: "Consult Pharmacist",
        actionText: "Find Registered Pharmacist Near You",
        reason:
          "Review your medication regimen with a licensed clinical pharmacist on Zelthia.",
      },
      message: withAlerts(
        `${medList ? `You’ve listed ${medList} in your profile. ` : ""}I can’t confirm whether these are safe to take together. A pharmacist can check the names and doses on the packs against the medicines and supplements you already take.`,
      ),
    };
  }

  // If no clinical rule matched, preserve any specific allergy or interaction warning.
  return {
    triageLevel: "low",
    message: withAlerts(
      options.defaultReply ||
        "I couldn’t finish answering that just now. Please try again in a moment.",
    ),
  };
}
