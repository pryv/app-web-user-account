import { describe, it, expect } from "vitest";
import { collidesWithCatalog, foldName, parseRequesterDisplay } from "./requesterDisplay";
import { parseCatalog } from "./appCatalog";

const CATALOG = parseCatalog({
  schemaVersion: 1,
  apps: [
    { id: "diary-app", name: "Diary Pro" },
    { id: "cafe-app", name: "Café Nord" },
  ],
});

describe("[RQUP] parseRequesterDisplay", () => {
  it("[RQUA] reads a plain name, trimmed, with no logo or purpose", () => {
    expect(parseRequesterDisplay({ name: "  Cycle Intelligence " }, "en")).toEqual({
      name: "Cycle Intelligence",
      allNames: ["Cycle Intelligence"],
      logoUri: null,
      purpose: null,
    });
  });

  it("[RQUF] a language map: the UI language, then en, then the first entry", () => {
    const name = { fr: "Intelligence du cycle", en: "Cycle Intelligence", de: "Zyklus" };
    expect(parseRequesterDisplay({ name }, "fr")?.name).toBe("Intelligence du cycle");
    expect(parseRequesterDisplay({ name }, "fr-CH")?.name).toBe("Intelligence du cycle");
    expect(parseRequesterDisplay({ name }, "it")?.name).toBe("Cycle Intelligence");
    expect(parseRequesterDisplay({ name: { de: "Zyklus", fr: "Cycle" } }, "it")?.name).toBe("Zyklus");
    expect(parseRequesterDisplay({ name }, "en")?.allNames).toEqual([
      "Intelligence du cycle",
      "Cycle Intelligence",
      "Zyklus",
    ]);
    // An invalid entry of the map is left out, the rest kept.
    expect(parseRequesterDisplay({ name: { fr: "", en: "Cycle" } }, "fr")?.name).toBe("Cycle");
    expect(parseRequesterDisplay({ name: { EN: "Cycle" } }, "en")).toBeNull();
    const purpose = { en: "Tracks your cycle", fr: "Suit votre cycle" };
    expect(parseRequesterDisplay({ name: "Cycle", purpose }, "fr")?.purpose).toBe("Suit votre cycle");
  });

  it("[RQUG] the logo: https only, no user information, no fragment, not too long", () => {
    const logo = (logoUri: unknown) => parseRequesterDisplay({ name: "Cycle", logoUri }, "en")?.logoUri;
    expect(logo("https://cdn.example.com/logo.png")).toBe("https://cdn.example.com/logo.png");
    expect(logo("http://cdn.example.com/logo.png")).toBeNull();
    expect(logo("javascript:alert(1)")).toBeNull();
    expect(logo("data:image/png;base64,AAAA")).toBeNull();
    expect(logo("https://user:pw@cdn.example.com/logo.png")).toBeNull();
    expect(logo("https://cdn.example.com/logo.png#x")).toBeNull();
    expect(logo("https://cdn.example.com/" + "a".repeat(2100))).toBeNull();
    expect(logo(42)).toBeNull();
  });

  it("[RQUH] the purpose: kept as typed (markup, URLs); dropped alone when malformed or too long", () => {
    const typed = "<b>Hi</b> see https://evil.example";
    expect(parseRequesterDisplay({ name: "Cycle", purpose: typed }, "en")?.purpose).toBe(typed);
    for (const purpose of ["x".repeat(141), "two\nlines", 7, ["a"], ""]) {
      const parsed = parseRequesterDisplay({ name: "Cycle", purpose }, "en");
      expect(parsed?.name).toBe("Cycle");
      expect(parsed?.purpose).toBeNull();
    }
    expect(parseRequesterDisplay({ name: "Cycle", purpose: "x".repeat(140) }, "en")?.purpose).toHaveLength(140);
  });

  it("[RQUJ] anything malformed reads as absent", () => {
    for (const raw of [
      undefined,
      null,
      42,
      "Cycle",
      ["Cycle"],
      {},
      { name: 42 },
      { name: ["Cycle"] },
      { name: "" },
      { name: "   " },
      { name: "x".repeat(65) },
      { name: "line\nbreak" },
      { name: "evil\u202Eppa" },
      { name: "zero\u200Bwidth" },
      { name: {} },
    ]) {
      expect(parseRequesterDisplay(raw, "en")).toBeNull();
    }
    expect(parseRequesterDisplay({ name: "x".repeat(64) }, "en")?.name).toHaveLength(64);
  });

  it("[RQUJ] invisible, format and blank characters are refused (escapes only, nothing literal here)", () => {
    for (const name of [
      "Dia\u00ADry Pro", // soft hyphen
      "Diary\u061C Pro", // Arabic letter mark
      "Diary\u2062 Pro", // invisible times
      "Diary\u180E Pro", // Mongolian vowel separator
      "Diary Pro\u{E0041}", // tag character
      "Diary\u3164Pro", // Hangul filler
      "\u3164", // a blank name
      "\u2800", // braille blank
      "Diary\u2028Pro", // line separator
      "Diary\u2029Pro", // paragraph separator
      "Diary\u034FPro", // combining grapheme joiner
      "Diary\uE000Pro", // private use
      "Diary\uFEFF Pro", // zero-width no-break space
      "Diary\u200B Pro", // zero-width space
      "Diary\u0085 Pro", // C1 control
    ]) {
      expect(parseRequesterDisplay({ name }, "en"), JSON.stringify(name)).toBeNull();
    }
    expect(parseRequesterDisplay({ name: "Cycle", purpose: "Tracks\u00AD your cycle" }, "en")?.purpose).toBeNull();
  });
});

describe("[RQUC] collidesWithCatalog", () => {
  it("[RQUC] a declared name reading as another app's catalog name collides (case, width, accents)", () => {
    for (const name of ["Diary Pro", "DIARY PRO", "diary  pro", "Ｄｉａｒｙ Ｐｒｏ", "Diáry Pro", "Cafe Nord", "Café Nord"]) {
      expect(collidesWithCatalog([name], CATALOG, "other-app")).toBe(true);
    }
    expect(collidesWithCatalog(["Cycle Intelligence"], CATALOG, "other-app")).toBe(false);
    // Any language of the declared name counts.
    expect(collidesWithCatalog(["Cycle", "Diary Pro"], CATALOG, "other-app")).toBe(true);
    // Its own catalog entry is not a collision (the catalog wins there anyway).
    expect(collidesWithCatalog(["Diary Pro"], CATALOG, "diary-app")).toBe(false);
  });

  it("[RQUC] punctuation, spacing and invisible variants collide too", () => {
    for (const name of [
      "Diary-Pro",
      "DiaryPro",
      "Diary Pro.",
      "Diary Pro™",
      "Dia\u00ADry Pro",
      "Diary\u061C Pro",
      "Diary\u2062 Pro",
      "Diary\u180E Pro",
      "Diary Pro\u{E0041}",
      "Diary\u3164Pro",
      "Diary\u2028Pro",
    ]) {
      expect(collidesWithCatalog([name], CATALOG, "other-app"), JSON.stringify(name)).toBe(true);
    }
  });

  it("[RQUC] a catalog name with no letter or digit matches nothing", () => {
    const odd = parseCatalog({ schemaVersion: 1, apps: [{ id: "odd", name: "!!!" }] });
    expect(collidesWithCatalog(["???"], odd, "other-app")).toBe(false);
    expect(collidesWithCatalog(["Cycle"], odd, "other-app")).toBe(false);
  });

  it("[RQUC] foldName folds width, case, accents, spacing and punctuation", () => {
    expect(foldName("  Ｃａｆé   Nord! ")).toBe("cafenord");
  });
});
