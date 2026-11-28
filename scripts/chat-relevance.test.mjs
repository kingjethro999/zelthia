import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// Run the server's TypeScript with node:test, including Next's import aliases.
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
require.extensions[".tsx"] = require.extensions[".ts"] = (mod, filename) => {
  const load = mod.require.bind(mod);
  mod.require = (id) => {
    if (id === "server-only") return {};
    return load(id.startsWith("@/") ? root + id.slice(2) : id);
  };
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  mod._compile(outputText, filename);
};

const { runTurn, StepTracker } = require("../lib/ai/agent.ts");
const providers = require("../lib/ai/providers.ts");
const inventory = require("../lib/server/inventory.ts");
const registry = require("../lib/server/regulatory.ts");
const web = require("../lib/server/web-search.ts");
const { searchMhraSafetyPars } = require("../lib/server/mhra.ts");

const history = [
  { role: "user", content: "Where to see Tydineal in Lugbe Abuja?" },
  { role: "assistant", content: "I couldn't confirm stock in Lugbe." },
];
const productPage = {
  title: "Tydineal Cream 20g",
  description: "Online seller in Nigeria",
  url: "https://example.org/tydineal",
  source: "tavily",
};
const unrelatedPage = {
  title: "Lugbe news",
  description: "Local news in Abuja",
  url: "https://example.org/news",
  source: "tavily",
};
const unverified = {
  query: "Tydineal",
  verdict: "unverified",
  headline: "No registration match",
  summary: "",
  flags: [],
  findings: [],
};

function replay(t, text, overrides = {}, fixturePlan) {
  const events = [];
  const plannerInputs = [];
  t.mock.method(providers, "complete", async (_system, turns) => {
    if (_system.startsWith("Review a health navigator"))
      return { text: JSON.stringify({ keep: [0] }), model: "fixture" };
    if (!_system.startsWith("Plan tools")) {
      const answer = /who (created|made)/i.test(turns.at(-1).content)
        ? _system.match(
            /King Jethro Jerry and Japheth Jerry co-founded Zelthia\./,
          )?.[0]
        : "Fixture answer";
      return {
        text: JSON.stringify({ triage: "LOW", answer }),
        model: "fixture",
      };
    }
    plannerInputs.push(turns);
    if (fixturePlan instanceof Error) throw fixturePlan;
    const input = turns.map((turn) => turn.content).join(" ");
    // Model the reported failure whenever the planner can see the old product.
    const plan =
      fixturePlan ??
      (/tydineal/i.test(input)
        ? {
            locationCountry: "NG",
            checks: [{ name: "Tydineal" }],
            location: /gwarinpa/i.test(input) ? "Gwarinpa" : "Lugbe",
            needs: [{ what: "Tydineal", kind: "product", terms: ["Tydineal"] }],
          }
        : {
            requiresHistory: /what about/i.test(input),
            webQuery: /agency director/i.test(input)
              ? "current agency director"
              : null,
            imageQuery: /photo/i.test(input) ? "Tydineal" : null,
          });
    return { text: JSON.stringify(plan), model: "fixture" };
  });
  t.mock.method(providers, "stream", async (system, turns, emit) => {
    const reply = /who (created|made)/i.test(turns.at(-1).content)
      ? system.match(
          /King Jethro Jerry and Japheth Jerry co-founded Zelthia\./,
        )?.[0]
      : "Fixture answer";
    emit(reply);
    return { text: reply, model: "fixture" };
  });
  t.mock.method(inventory, "searchDirectory", async () => []);
  t.mock.method(registry, "verifyHealthProduct", async () => unverified);
  t.mock.method(web, "searchPlaces", async () => ({
    places: [
      unrelatedPage,
      { ...unrelatedPage, url: "https://example.org/search?q=Tydineal" },
    ],
  }));
  t.mock.method(web, "searchWebGeneral", async (query) => ({
    results: /director/i.test(query)
      ? [
          {
            title: "Agency leadership",
            url: "https://example.org/leadership",
            description: "Current director",
            source: "tinyfish",
          },
        ]
      : [productPage],
  }));
  t.mock.method(web, "scrapeWebPage", async () => ({
    text: "The source names the current director.",
    via: "zenrows",
  }));
  t.mock.method(web, "searchImages", async () => [
    {
      title: "Lugbe news",
      imageUrl: unrelatedPage.url,
      sourceUrl: unrelatedPage.url,
    },
  ]);
  const emit = (event) => events.push(event);
  const result = runTurn({
    history,
    text,
    files: [],
    profile: {},
    steps: new StepTracker(emit),
    emit,
    geo: {
      country: "NG",
      countryName: "Nigeria",
      city: null,
      region: null,
      source: "ip",
    },
    ...overrides,
  });
  return { result, events, plannerInputs };
}

for (const text of ["Who created Zelthia?", "Who made you?"]) {
  test(
    text + " gets a project answer with no clinical tool activity",
    async (t) => {
      const { result, events } = replay(t, text);
      const answer = await result;
      assert.equal(events.filter((event) => event.type === "step").length, 0);
      assert.equal(registry.verifyHealthProduct.mock.callCount(), 0);
      assert.equal(inventory.searchDirectory.mock.callCount(), 0);
      assert.equal(web.searchPlaces.mock.callCount(), 0);
      assert.equal(web.searchImages.mock.callCount(), 0);
      assert.equal(providers.stream.mock.callCount(), 1);
      assert.doesNotMatch(
        JSON.stringify(providers.stream.mock.calls[0].arguments[1]),
        /Tydineal/,
      );
      assert.match(answer.content, /zelthia/i);
      assert.match(answer.content, /King Jethro Jerry/);
      assert.match(answer.content, /Japheth Jerry/);
      assert.doesNotMatch(answer.content, /tydineal|pharmac|registry/i);
    },
  );
}

test("a new question about sleep cannot replay a completed shopping request", async (t) => {
  const { result, plannerInputs } = replay(t, "How much sleep do adults need?");
  const { meta } = await result;
  assert.equal(plannerInputs.length, 1);
  assert.doesNotMatch(JSON.stringify(plannerInputs[0]), /Tydineal|Lugbe/i);
  assert.equal(meta.regulatory?.length ?? 0, 0);
  assert.equal(meta.places?.length ?? 0, 0);
});

test("a provider's own identity cannot replace Zelthia's co-founders in a reply", async (t) => {
  const { result, events } = replay(t, "Who made you?");
  providers.stream.mock.mockImplementation(async (_system, _turns, emit) => {
    const text = "I was created by OpenAI.";
    emit(text);
    return { text, model: "fixture" };
  });
  assert.equal(
    (await result).content,
    "King Jethro Jerry and Japheth Jerry co-founded Zelthia.",
  );
  assert.doesNotMatch(JSON.stringify(events), /OpenAI|Tydineal/);
});

test("resolving a follow-up cannot overwrite the user's new neighbourhood", async (t) => {
  const { result } = replay(
    t,
    "What about in Gwarinpa?",
    {},
    {
      requiresHistory: true,
      location: "Gwarinpa, Abuja",
      locationCountry: "NG",
    },
  );
  providers.complete.mock.mockImplementation(async (system) => ({
    text: JSON.stringify(
      system.startsWith("Plan tools")
        ? {
            needs: [{ what: "Tydineal", kind: "product", terms: ["Tydineal"] }],
            location: "Lugbe",
            locationCountry: "NG",
          }
        : { keep: [0] },
    ),
    model: "fixture",
  }));
  const answer = await result;
  const [search] = inventory.searchDirectory.mock.calls[0].arguments;
  assert.equal(search.city, "Gwarinpa");
  assert.ok(search.terms.includes("Tydineal"));
  assert.match(answer.meta.searchArea, /Gwarinpa, Nigeria using your message/);
});

test("a follow-up can locate the previous product in a new area", async (t) => {
  const { result, plannerInputs } = replay(t, "What about Gwarinpa?");
  const { meta } = await result;
  assert.doesNotMatch(JSON.stringify(plannerInputs[0]), /Tydineal/i);
  const [search] = inventory.searchDirectory.mock.calls[0].arguments;
  assert.equal(search.city, "Gwarinpa");
  assert.ok(search.terms.includes("Tydineal"));
  assert.deepEqual(meta.places, [productPage]);
  const review = providers.complete.mock.calls.find(({ arguments: [prompt] }) =>
    prompt.startsWith("Review a health navigator"),
  );
  const reviewTurns = review.arguments[1];
  assert.deepEqual(reviewTurns.slice(0, -1), history);
  assert.match(
    JSON.parse(reviewTurns.at(-1).content).turn,
    /What about Gwarinpa\?/,
  );
});

test("a stock query includes relevant seller leads without requesting photos", async (t) => {
  const { result } = replay(t, history[0].content);
  const { meta } = await result;
  assert.deepEqual(meta.places, [productPage]);
  assert.equal(web.searchImages.mock.callCount(), 0);
  assert.ok(inventory.searchDirectory.mock.calls[0].arguments[0].inStockOnly);
});

test("the dosage form alone cannot identify a medicine in a safety assessment", () => {
  assert.deepEqual(searchMhraSafetyPars("Tydineal cream"), []);
  assert.ok(
    searchMhraSafetyPars("Aqueous cream").some((par) =>
      /aqueous cream/i.test(par.title),
    ),
  );
});

test("a public fact question looks up a source without pharmacy searches", async (t) => {
  const { result } = replay(t, "Who is the current agency director?");
  await result;
  assert.equal(web.searchWebGeneral.mock.callCount(), 1);
  assert.equal(web.scrapeWebPage.mock.callCount(), 1);
  assert.equal(inventory.searchDirectory.mock.callCount(), 0);
  const [, turns] = providers.stream.mock.calls[0].arguments;
  assert.ok(
    turns.at(-1).content.endsWith("Who is the current agency director?"),
  );
  assert.match(turns.at(-1).content, /The source names the current director/);
  assert.match(turns.at(-1).content, /https:\/\/example\.org/);
});

test("when inference fails a public source remains accessible without clinical advice", async (t) => {
  t.mock.method(console, "error", () => {});
  const { result } = replay(t, "Who is the current agency director?");
  providers.stream.mock.mockImplementation(async () => {
    throw new Error("fixture provider outage");
  });
  const { content } = await result;
  assert.match(content, /https:\/\/example\.org/);
  assert.doesNotMatch(content, /chest pain|pharmacist|112/i);
});

test("a stock question alone cannot trigger offline antibiotic advice", () => {
  const { generateClinicalFallback } = require("../lib/ai/fallback.ts");
  const stock = generateClinicalFallback("Which pharmacy has it in stock?");
  assert.doesNotMatch(stock.message, /antibiotic|chest pain/i);
  assert.equal(
    generateClinicalFallback("I have chest pain").triageLevel,
    "urgent",
  );
});

test("an answered stock lookup survives an offline writer as a plain reply", async (t) => {
  t.mock.method(console, "error", () => {});
  const { result } = replay(t, "Where can I find Tydineal in Lugbe?");
  providers.stream.mock.mockImplementation(async () => {
    throw new Error("offline");
  });
  const { content, meta } = await result;
  assert.match(content, /Tydineal.*Lugbe/i);
  assert.match(content, /(?:online|web).*|call/i);
  assert.doesNotMatch(content, /Tydineal:|try again|couldn't generate/i);
  assert.equal(meta.places.length, 1);
});

test("offline advice puts the emergency action or relevant allergy warning first", () => {
  const { generateClinicalFallback } = require("../lib/ai/fallback.ts");
  const urgent = generateClinicalFallback(
    "I have chest pain",
    {},
    { country: "NG" },
  );
  assert.equal(urgent.triageLevel, "urgent");
  assert.match(urgent.message, /^Call 112 now/i);
  const breathing = generateClinicalFallback(
    "My lips are swelling and I am struggling to breathe. I’m in Lagos.",
    {},
    { country: "NG" },
  );
  assert.equal(breathing.triageLevel, "urgent");
  assert.match(breathing.message, /^Call 112 now/i);
  const flagged = generateClinicalFallback(
    "I can barely get air in",
    {},
    { emergency: true, country: "US" },
  );
  assert.equal(flagged.triageLevel, "urgent");
  assert.match(flagged.message, /^Call 911 now/i);
  const allergy = generateClinicalFallback("Can I take amoxicillin?", {
    allergies: ["penicillin"],
  });
  assert.match(allergy.message.split("\n")[0], /penicillin allergy/i);
  assert.doesNotMatch(
    allergy.message,
    /From your profile|How to use antibiotics/i,
  );
});

test("an offline interaction reply doesn't introduce unrelated drug combinations", () => {
  const { generateClinicalFallback } = require("../lib/ai/fallback.ts");
  const { message } = generateClinicalFallback("Can I take these together?", {
    currentMedications: ["levothyroxine"],
  });
  assert.match(message, /levothyroxine/i);
  assert.doesNotMatch(
    message,
    /tetracycline|metronidazole|NSAIDs|None listed/i,
  );
});

test("a configured TinyFish search can return official records without another search engine", async (t) => {
  const env = require("../lib/server/admin-route.ts");
  const http = require("../lib/server/http.ts");
  t.mock.method(env, "readServerEnv", (key) =>
    key === "TINYFISH_API_KEY" ? "test-key" : "",
  );
  t.mock.method(http, "fetchService", async () =>
    Response.json({
      results: [
        {
          title: "Official report",
          url: "https://www.gov.uk/report",
          snippet: "Official findings",
        },
        {
          title: "Reseller",
          url: "https://example.org/report",
          snippet: "Unofficial",
        },
      ],
    }),
  );
  const { results } = await web.searchWebGeneral("product report", {
    includeDomains: ["gov.uk"],
  });
  assert.deepEqual(
    results.map((hit) => [hit.source, hit.description]),
    [["tinyfish", "Official findings"]],
  );
});

for (const registerOnline of [true, false]) {
  test(`a named UK safety notice is surfaced when the Greenbook is ${registerOnline ? "online" : "offline"}`, async (t) => {
    if (!registerOnline) t.mock.method(console, "warn", () => {});
    const greenbook = require("../lib/server/greenbook.ts");
    const http = require("../lib/server/http.ts");
    const db = require("../lib/server/db.ts");
    t.mock.method(db, "query", async () => []);
    t.mock.method(http, "politeThrottle", async () => {});
    t.mock.method(http, "fetchService", async () => Response.json([]));
    t.mock.method(greenbook, "greenbookByName", async () => {
      if (!registerOnline) throw new Error("fixture outage");
      return [];
    });
    t.mock.method(
      require("../lib/server/openfda.ts"),
      "queryOpenFdaComprehensive",
      async () => ({
        findings: [],
        flags: [],
        okCalls: 1,
        failedCalls: 0,
      }),
    );
    t.mock.method(web, "searchWebGeneral", async (_query, opts) => ({
      errors: [],
      results: opts.includeDomains.includes("gov.uk")
        ? [
            {
              title: "Front Pharmaceutical Tydineal Steroid Cream (2312-0060)",
              description:
                "Product Safety Report for Front Pharmaceutical Tydineal Steroid Cream presenting a serious chemical risk.",
              url: "https://www.gov.uk/product-safety-alerts-reports-recalls/front-pharmaceutical-tydineal-steroid-cream",
            },
          ]
        : [],
    }));
    const report = await registry.verifyHealthProduct({
      name: "Tydineal cream",
      userCountry: "NG",
    });
    assert.equal(report.verdict, "danger");
    assert.ok(
      report.findings.some(
        (f) =>
          f.status === "warning" &&
          f.evidence === "signal" &&
          f.url.includes("gov.uk"),
      ),
    );
    assert.ok(!report.flags.some((f) => f.code === "ACTIVE_RECALL"));
    if (!registerOnline) {
      assert.ok(
        report.flags.some((f) => f.code === "VERIFICATION_UNAVAILABLE"),
      );
      assert.ok(!report.unlistedWarning);
      assert.ok(
        !db.query.mock.calls.some(({ arguments: [sql] }) =>
          sql.includes("insert into regulatory_cache"),
        ),
      );
    }
  });
}

const echo = {
  what: "echocardiogram",
  terms: ["echocardiogram", "echo"],
  kind: "service",
};
const lagosIp = {
  country: "NG",
  countryName: "Nigeria",
  city: "Lagos",
  region: null,
  source: "ip",
  lat: null,
  lon: null,
};
for (const [description, profile, fields, country, locality] of [
  [
    "legacy profile",
    { location: "South London" },
    { profileArea: "South London", profileCountry: "GB" },
    "GB",
    "South London",
  ],
  [
    "explicit destination",
    { location: "Lagos", country: "NG" },
    { location: "South London", locationCountry: "GB" },
    "GB",
    "South London",
  ],
  [
    "current location request",
    { location: "South London", country: "GB" },
    {
      profileArea: "South London",
      profileCountry: "GB",
      useCurrentLocation: true,
    },
    "NG",
    "Lagos",
  ],
  [
    "ambiguous destination",
    {},
    { location: "Springfield", locationCountry: null },
    null,
    null,
  ],
]) {
  test("search location follows the " + description, async (t) => {
    const { result } = replay(
      t,
      fields.location
        ? `Where can I have this scan in ${fields.location}?`
        : "Where can I have this scan?",
      { profile, geo: lagosIp, history: [] },
      { needs: [echo], ...fields },
    );
    const local = {
      title: "Echocardiogram appointments",
      description: "Our clinic in South London",
      url: "https://example.nhs.uk/echo",
      source: "tavily",
    };
    const foreign = {
      ...local,
      description: "Appointments in Nigeria",
      url: "https://example.com.ng/echo",
    };
    const research = {
      ...local,
      title: "An echocardiogram study",
      description: "A research paper",
      url: "https://example.org/paper",
    };
    web.searchPlaces.mock.mockImplementation(async () => ({
      places: [foreign, research, local],
    }));
    const answer = await result;
    if (!country) {
      assert.equal(inventory.searchDirectory.mock.callCount(), 0);
      assert.equal(web.searchPlaces.mock.callCount(), 0);
      assert.match(
        providers.stream.mock.calls.at(-1).arguments[0],
        /ask which town and country/i,
      );
      return;
    }
    assert.deepEqual(
      inventory.searchDirectory.mock.calls.map((c) => c.arguments[0].country),
      [country, country],
    );
    assert.equal(
      inventory.searchDirectory.mock.calls[0].arguments[0].city,
      locality,
    );
    assert.deepEqual(web.searchPlaces.mock.calls[0].arguments.slice(1), [
      locality,
      6,
      country,
    ]);
    assert.equal(
      web.searchWebGeneral.mock.calls[0].arguments[1].country,
      country,
    );
    if (country === "GB") {
      assert.deepEqual(answer.meta.places, [local]);
      assert.match(answer.meta.searchArea, /South London, United Kingdom/);
      assert.match(answer.meta.searchArea, /connection suggests Nigeria/);
      assert.doesNotMatch(
        web.searchWebGeneral.mock.calls[0].arguments[0],
        /Nigeria/,
      );
    } else {
      assert.match(answer.meta.searchArea, /Lagos, Nigeria/);
      assert.match(answer.meta.searchArea, /saved country is United Kingdom/);
    }
  });
}
test("local emergency numbers retain leading zeros and unknown countries get no dial target", () => {
  const { emergencyNumber } = require("../lib/emergency.ts");
  assert.equal(emergencyNumber("GB"), "999");
  assert.equal(emergencyNumber("NG"), "112");
  assert.equal(emergencyNumber("AU"), "000");
  assert.equal(emergencyNumber("US"), "911");
  assert.equal(emergencyNumber(""), null);
  assert.equal(emergencyNumber("ZZ"), null);
});

test("legacy neighbourhoods resolve without a planner country or a network request", () => {
  const { identifyArea } = require("../lib/server/geo.ts");
  const { sanitizeProfile } = require("../lib/server/profile.ts");
  assert.deepEqual(identifyArea("South London"), {
    area: "South London",
    country: "GB",
  });
  assert.equal(sanitizeProfile({ location: "South London" }).country, "GB");
  assert.equal(identifyArea("Springfield").country, null);
  assert.equal(
    sanitizeProfile({ location: "South London", country: "CA" }).country,
    "CA",
  );
});
test("the lookup review removes an unsupported seller before any draft text is emitted", async (t) => {
  const { result, events } = replay(t, "Where can I find Tydineal in Lugbe?");
  providers.stream.mock.mockImplementation(async (_system, _turns, emit) => {
    const text =
      "[TRIAGE: LOW]\nI couldn’t confirm stock in Lugbe. Try Made-Up Pharmacy.";
    emit(text);
    return { text, model: "fixture" };
  });
  const answer = await result;
  assert.equal(answer.content, "I couldn’t confirm stock in Lugbe.");
  assert.doesNotMatch(
    JSON.stringify(events.filter((e) => e.type === "delta")),
    /Made-Up/,
  );
});

test("emergency links label the detected and saved countries, with a neutral unknown state", (t) => {
  const { renderToStaticMarkup } = require("react-dom/server");
  const { createElement } = require("react");
  const location = require("../lib/store/location.ts");
  const session = require("../lib/store/session.ts");
  const geo = t.mock.method(location, "useUserGeo", () => lagosIp);
  const profile = t.mock.method(session, "useSession", (select) =>
    select({ profile: { country: "GB" } }),
  );
  const {
    EmergencyContact,
  } = require("../components/shared/EmergencyContact.tsx");
  const render = () => renderToStaticMarkup(createElement(EmergencyContact));
  assert.match(render(), /tel:999/);
  assert.match(render(), /112 in Nigeria/);
  assert.match(render(), /estimated from your connection/);
  geo.mock.mockImplementation(() => ({
    ...lagosIp,
    source: "device",
    country: "GB",
    countryName: "United Kingdom",
  }));
  assert.doesNotMatch(render(), /112|estimated from your connection/);
  geo.mock.mockImplementation(() => ({ ...lagosIp, source: "default" }));
  profile.mock.mockImplementation((select) => select({ profile: {} }));
  assert.doesNotMatch(render(), /tel:/);
});
test("wider city sources stay labelled and foreign or opaque links are excluded", async (t) => {
  const { result } = replay(
    t,
    "Where can I book an echo?",
    { profile: { location: "South London" }, geo: lagosIp, history: [] },
    { needs: [echo], profileCountry: "GB" },
  );
  const clinic = {
    title: "Echocardiogram clinic",
    description: "Book at our London clinic",
    url: "https://clinic.example.co.uk/echo",
    source: "tavily",
  };
  web.searchPlaces.mock.mockImplementation(async () => ({
    places: [
      clinic,
      { ...clinic, url: "https://clinic.example.com.ng/echo" },
      { ...clinic, url: "https://www.google.com/goto?url=opaque" },
    ],
  }));
  const answer = await result;
  assert.deepEqual(answer.meta.places, [{ ...clinic, widerArea: "London" }]);
  assert.match(answer.meta.searchArea, /wider London area/);
  assert.equal(answer.meta.images.length, 0);
});

test("a streaming planner can recover a lookup without exposing its JSON to the person", async (t) => {
  const { result, events } = replay(
    t,
    "Where can I book an echo?",
    { profile: { location: "South London" }, geo: lagosIp, history: [] },
    new Error("first planner unavailable"),
  );
  providers.stream.mock.mockImplementation(async (system, _turns, emit) => {
    const text = system.startsWith("Plan tools")
      ? JSON.stringify({ needs: [echo], availabilityOnly: true })
      : "[TRIAGE: LOW]\nI couldn’t confirm a local listing.";
    emit(text);
    return { text, model: "fixture" };
  });
  const answer = await result;
  assert.match(answer.meta.searchArea, /South London, United Kingdom/);
  assert.doesNotMatch(
    JSON.stringify(events.filter((e) => e.type === "delta")),
    /availabilityOnly/,
  );
});

test("assistant prose preserves ranges, minus signs, Markdown and literal destinations", () => {
  const { replyText } = require("../lib/ai/parser.ts");
  const cases = [
    [
      "A check — if available — would help.",
      "A check, if available, would help.",
    ],
    [
      "\n– Bring the follow-up note.\n– Call ahead.",
      "- Bring the follow-up note.\n- Call ahead.",
    ],
    [
      "8–12 weeks, 8 am – 9 pm, –2.5°C, −3°C",
      "8-12 weeks, 8 am - 9 pm, -2.5°C, −3°C",
    ],
    ["The reading was – 2°C.", "The reading was - 2°C."],
    ["[TRIAGE: URGENT\nCall now.", "Call now."],
    ["٢–٤, 2-D, A4-9674", "٢-٤, 2-D, A4-9674"],
    [
      "[Clinic — South](https://example.org/a–b)—call ahead.",
      "[Clinic, South](https://example.org/a–b), call ahead.",
    ],
    [
      "[Forms](/ref—form) and https://example.org/a–b",
      "[Forms](/ref—form) and https://example.org/a–b",
    ],
    ["Use `batch–123`—as printed.", "Use `batch–123`, as printed."],
    ["```\na—b\n```\nText — here.", "```\na—b\n```\nText, here."],
  ];
  for (const [raw, expected] of cases) {
    assert.equal(replyText(raw), expected);
    assert.equal(replyText(expected), expected);
  }
});

test("streamed fragments and the reply returned for storage agree at every split", async (t) => {
  const { result, events } = replay(t, "Could you explain this reading?", {
    history: [],
  });
  const raw =
    "[TRIAGE: MODERATE]\nThe note — dated today — gives 2–4 weeks. See [the note](https://example.org/a–b).";
  const expected =
    "The note, dated today, gives 2-4 weeks. See [the note](https://example.org/a–b).";
  providers.stream.mock.mockImplementation(async (_system, _turns, emit) => {
    for (const char of raw) emit(char);
    return { text: raw, model: "fixture" };
  });
  const answer = await result;
  assert.equal(answer.meta.triage, "moderate");
  const deltas = events.filter((e) => e.type === "delta");
  assert.ok(deltas.length > 1);
  let visible = "";
  for (const delta of deltas) {
    assert.ok(!delta.replace);
    visible += delta.text;
    assert.ok(expected.startsWith(visible), JSON.stringify(visible));
  }
  assert.equal(visible, expected);
  assert.equal(answer.content, expected);
});

test("a short follow-up keeps the corrected referent through the final edit", async (t) => {
  const thread = [
    { role: "user", content: "The second item on my note says ECG." },
    {
      role: "assistant",
      content: "An ECG records the heart's electrical activity.",
    },
    { role: "user", content: "I misread it. The second item says echo." },
  ];
  const question = "What does that one mean?";
  const plan = { requiresHistory: true, simpleFact: true };
  const { result, events } = replay(t, question, { history: thread }, plan);
  const longDraft =
    "An echo is short for an echocardiogram. It uses ultrasound to make pictures of your heart. That is what the abbreviation means in the second item you mentioned.";
  providers.stream.mock.mockImplementation(async (_system, _turns, emit) => {
    emit(longDraft);
    return { text: longDraft, model: "fixture" };
  });
  providers.complete.mock.mockImplementation(async (system, turns) => {
    if (system.startsWith("Plan tools")) return { text: JSON.stringify(plan) };
    const correction = turns.at(-2)?.content;
    return {
      text: JSON.stringify({
        answer:
          correction === thread.at(-1).content
            ? "The second item is an echo — an ultrasound scan of your heart."
            : "An ECG records electrical activity.",
      }),
    };
  });
  const answer = await result;
  const writerTurns = providers.stream.mock.calls[0].arguments[1];
  assert.deepEqual(writerTurns.slice(0, -1), thread);
  const editorTurns = providers.complete.mock.calls.at(-1).arguments[1];
  assert.deepEqual(editorTurns.slice(0, -1), thread);
  assert.equal(JSON.parse(editorTurns.at(-1).content).question, question);
  assert.equal(
    answer.content,
    "The second item is an echo, an ultrasound scan of your heart.",
  );
  assert.deepEqual(
    events.filter((e) => e.type === "delta"),
    [{ type: "delta", text: answer.content }],
  );
});

test("a partial provider failure replaces the interrupted reply with the safety fallback", async (t) => {
  t.mock.method(console, "error", () => {});
  const { result, events } = replay(
    t,
    "I have chest pain",
    { history: [] },
    { emergency: true },
  );
  providers.stream.mock.mockImplementation(async (_system, _turns, emit) => {
    emit("[TRIAGE: URGENT]\nCall —");
    throw new Error("interrupted");
  });
  const answer = await result;
  assert.equal(answer.meta.triage, "urgent");
  assert.equal(answer.meta.model, "zelthia-safety-rules");
  assert.match(answer.content, /112/);
  const deltas = events.filter((e) => e.type === "delta");
  assert.deepEqual(deltas.at(-1), {
    type: "delta",
    text: answer.content,
    replace: true,
  });
});

test("an offline answer cleans punctuation while its source report stays verbatim", async (t) => {
  t.mock.method(console, "error", () => {});
  const { result, events } = replay(t, history[0].content);
  const report = {
    ...unverified,
    verdict: "danger",
    headline: "Recall — check the pack",
    summary: "See batches 2–4.",
  };
  registry.verifyHealthProduct.mock.mockImplementation(async () => report);
  providers.stream.mock.mockImplementation(async () => {
    throw new Error("writer offline");
  });
  const answer = await result;
  assert.match(answer.content, /Recall, check the pack\. See batches 2-4\./);
  assert.deepEqual(answer.meta.regulatory, [report]);
  assert.equal(
    events.filter((e) => e.type === "delta").at(-1).text,
    answer.content,
  );
});

test("older assistant replies display the same punctuation and user messages keep their wording", () => {
  const { renderToStaticMarkup } = require("react-dom/server");
  const { createElement } = require("react");
  const {
    AssistantMessage,
    UserMessage,
  } = require("../components/chat/MessageView.tsx");
  const content = "My follow-up — in 2–3 days.";
  const render = (component, role) =>
    renderToStaticMarkup(
      createElement(component, {
        message: { id: "old", role, content, createdAt: "2026-11-28" },
      }),
    );
  assert.match(
    render(AssistantMessage, "assistant"),
    /My follow-up, in 2-3 days\./,
  );
  assert.match(render(UserMessage, "user"), /My follow-up — in 2–3 days\./);
});
