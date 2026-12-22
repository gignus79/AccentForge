import type { SentencesResponse } from "@accentforge/contracts";
import { describe, expect, it } from "vitest";
import {
  GENERATED_GROUP,
  PRACTICE_GROUP,
  type SentenceBook,
  USER_GROUP,
  firstGroupId,
  groupLabel,
  groupItems,
  groupOf,
  neighbour,
  positionOf,
  randomOther,
  resolveSelection,
} from "./sentences";

const SENTENCES: SentencesResponse = {
  groups: [
    {
      id: "th",
      label_it: "TH",
      target_phonemes: ["θ", "ð"],
      sentences: [
        { text: "I think so.", level: "A2" },
        { text: "This is it.", level: "A2" },
        { text: "Both of them.", level: "B1" },
      ],
    },
    { id: "h", label_it: "H", target_phonemes: ["h"], sentences: [{ text: "He is here.", level: "A2" }] },
  ],
  user_sentences: [{ id: 7, text: "My own sentence." }],
  generated_sentences: [
    { id: 9, text: "Three thin thieves.", target_phonemes: ["θ"], level: "B1", accent: "en-US" },
  ],
};

const EMPTY: SentencesResponse = { groups: [], user_sentences: [], generated_sentences: [] };

describe("groupItems", () => {
  it("lists a curated group with levels and no ids", () => {
    expect(groupItems(SENTENCES, "th")[0]).toEqual({
      key: "I think so.",
      text: "I think so.",
      id: null,
      level: "A2",
    });
  });

  it("lists the user's sentences with their ids", () => {
    expect(groupItems(SENTENCES, USER_GROUP)).toEqual([
      { key: "u7", text: "My own sentence.", id: 7, level: null },
    ]);
  });

  it("is empty for an unknown group", () => {
    expect(groupItems(SENTENCES, "nope")).toEqual([]);
  });
});

describe("firstGroupId / groupOf", () => {
  it("starts from the first curated group, or the user's when there is none", () => {
    expect(firstGroupId(SENTENCES)).toBe("th");
    expect(firstGroupId(EMPTY)).toBe(USER_GROUP);
  });

  it("finds the group of a sentence", () => {
    expect(groupOf(SENTENCES, "He is here.")).toBe("h");
    expect(groupOf(SENTENCES, "My own sentence.")).toBe(USER_GROUP);
    expect(groupOf(SENTENCES, "Not there.")).toBeNull();
  });
});

describe("neighbour", () => {
  it("moves forward and backward, wrapping around", () => {
    expect(neighbour(SENTENCES, "th", "I think so.", 1)).toBe("This is it.");
    expect(neighbour(SENTENCES, "th", "Both of them.", 1)).toBe("I think so.");
    expect(neighbour(SENTENCES, "th", "I think so.", -1)).toBe("Both of them.");
  });

  it("starts from the first sentence when the current one is not in the group", () => {
    expect(neighbour(SENTENCES, "th", "He is here.", 1)).toBe("I think so.");
  });

  it("is null for an empty group", () => {
    expect(neighbour(EMPTY, USER_GROUP, "x", 1)).toBeNull();
  });
});

describe("resolveSelection", () => {
  it("keeps a pick that still exists", () => {
    const picked = { text: "Both of them.", groupId: "th" };
    expect(resolveSelection(SENTENCES, picked)).toBe(picked);
  });

  it("opens on the first curated sentence", () => {
    expect(resolveSelection(SENTENCES, null)).toEqual({ text: "I think so.", groupId: "th" });
  });

  it("falls back to the same group when the pick was deleted", () => {
    const gone = { text: "Deleted.", groupId: USER_GROUP };
    expect(resolveSelection(SENTENCES, gone)).toEqual({ text: "My own sentence.", groupId: USER_GROUP });
  });

  it("falls back to another group when the pick's group is now empty", () => {
    const only = { ...SENTENCES, user_sentences: [] };
    expect(resolveSelection(only, { text: "Deleted.", groupId: USER_GROUP })).toEqual({
      text: "I think so.",
      groupId: "th",
    });
  });

  it("is null when there is nothing to practise", () => {
    expect(resolveSelection(EMPTY, null)).toBeNull();
  });
});

describe("positionOf", () => {
  it("is 1-based within the group", () => {
    expect(positionOf(SENTENCES, { text: "This is it.", groupId: "th" })).toEqual({ index: 2, total: 3 });
  });

  it("is null for a sentence that is not in the group", () => {
    expect(positionOf(SENTENCES, { text: "He is here.", groupId: "th" })).toBeNull();
  });
});

describe("randomOther", () => {
  it("never returns the current sentence when there is another one", () => {
    for (const r of [0, 0.3, 0.6, 0.999]) {
      expect(randomOther(SENTENCES, "th", "I think so.", r)).not.toBe("I think so.");
    }
    expect(randomOther(SENTENCES, "th", "I think so.", 0)).toBe("This is it.");
    expect(randomOther(SENTENCES, "th", "I think so.", 0.999)).toBe("Both of them.");
  });

  it("returns the only sentence of a one-sentence group", () => {
    expect(randomOther(SENTENCES, "h", "He is here.", 0.5)).toBe("He is here.");
  });

  it("is null for an empty group", () => {
    expect(randomOther(EMPTY, USER_GROUP, "x", 0.5)).toBeNull();
  });
});

describe("generated and practice groups", () => {
  const BOOK: SentenceBook = {
    ...SENTENCES,
    practice: {
      title: "Sessione di recupero",
      description: "TH sordo",
      sentences: [
        { text: "Thank you both.", level: "A2" },
        { text: "Thank you both.", level: "A2" },
        { text: "Thirty things.", level: null },
      ],
    },
  };

  it("lists Claude's sentences with their ids, so they can be deleted", () => {
    expect(groupItems(SENTENCES, GENERATED_GROUP)).toEqual([
      { key: "g9", text: "Three thin thieves.", id: 9, level: "B1" },
    ]);
    expect(groupOf(SENTENCES, "Three thin thieves.")).toBe(GENERATED_GROUP);
  });

  it("lists a practice set once per sentence", () => {
    expect(groupItems(BOOK, PRACTICE_GROUP).map((it) => it.text)).toEqual([
      "Thank you both.",
      "Thirty things.",
    ]);
    expect(groupItems(SENTENCES, PRACTICE_GROUP)).toEqual([]);
  });

  it("names every kind of group", () => {
    expect(groupLabel(BOOK, "th")).toBe("TH");
    expect(groupLabel(BOOK, USER_GROUP)).toBe("Le mie frasi");
    expect(groupLabel(BOOK, GENERATED_GROUP)).toBe("Frasi scritte da Claude");
    expect(groupLabel(BOOK, PRACTICE_GROUP)).toBe("Sessione di recupero");
    expect(groupLabel(SENTENCES, PRACTICE_GROUP)).toBe("Sessione mirata");
    expect(groupLabel(BOOK, "nope")).toBe("");
  });

  it("keeps a pick inside the practice set and walks through it", () => {
    const picked = { text: "Thirty things.", groupId: PRACTICE_GROUP };
    expect(resolveSelection(BOOK, picked)).toBe(picked);
    expect(neighbour(BOOK, PRACTICE_GROUP, "Thirty things.", 1)).toBe("Thank you both.");
    expect(positionOf(BOOK, picked)).toEqual({ index: 2, total: 2 });
  });

  it("leaves the practice set when it is gone", () => {
    expect(resolveSelection(SENTENCES, { text: "Thirty things.", groupId: PRACTICE_GROUP })).toEqual({
      text: "I think so.",
      groupId: "th",
    });
  });

  it("falls back to Claude's sentences when they are all there is", () => {
    const only = { ...SENTENCES, groups: [], user_sentences: [] };
    expect(resolveSelection(only, null)).toEqual({
      text: "Three thin thieves.",
      groupId: GENERATED_GROUP,
    });
  });
});
