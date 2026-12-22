import { describe, expect, it } from "vitest";
import { hrefFor, pathOfHash } from "./route";

describe("pathOfHash", () => {
  it("strips the leading #/ and trailing slashes", () => {
    expect(pathOfHash("#/impostazioni")).toBe("impostazioni");
    expect(pathOfHash("#impostazioni")).toBe("impostazioni");
    expect(pathOfHash("#/progressi/")).toBe("progressi");
  });

  it("is empty without a hash", () => {
    expect(pathOfHash("")).toBe("");
    expect(pathOfHash("#/")).toBe("");
  });

  it("round-trips with hrefFor", () => {
    expect(pathOfHash(hrefFor("conversazione"))).toBe("conversazione");
  });
});
