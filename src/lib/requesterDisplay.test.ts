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
      { name: "evil‮ppa" },
      { name: "zero​width" },
      { name: {} },
    ]) {
      expect(parseRequesterDisplay(raw, "en")).toBeNull();
    }
    expect(parseRequesterDisplay({ name: "x".repeat(64) }, "en")?.name).toHaveLength(64);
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

  it("[RQUC] foldName folds width, case, accents and spaces", () => {
    expect(foldName("  Ｃａｆé   Nord ")).toBe("cafe nord");
  });
});
