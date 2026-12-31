import { describe, expect, test } from "bun:test";

import {
  deletableKeys,
  deleteImages,
  deletionPlan,
  imageKey,
} from "./imageDeletion";

const key = (letter: string, extension = "png") =>
  `exam/2026/12/${letter.repeat(22)}.${extension}`;
const url = (letter: string) => `https://cdn.ceruleanavi.net/${key(letter)}`;
const holder = (imageUrl: string, ...options: string[]) => ({
  imageUrl,
  options: options.map((option) => ({ imageUrl: option })),
});

describe("imageKey", () => {
  test("takes the path of an uploaded image", () => {
    for (const extension of ["png", "jpg", "gif", "webp"]) {
      expect(imageKey(`https://cdn.test/${key("_", extension)}`)).toBe(
        key("_", extension),
      );
    }
  });

  test("refuses anything can-api did not mint", () => {
    for (const value of [
      "",
      "not a url",
      `/${key("a")}`,
      "https://example.com/picture.png",
      `https://cdn.test/other/${key("a")}`,
      `https://cdn.test/${key("a")}?v=1`,
      `https://cdn.test/${key("a")}#x`,
      `https://cdn.test/${key("a", "svg")}`,
      "https://cdn.test/exam/2026/12/short.png",
      `https://cdn.test/exam/2026/13/${"a".repeat(22)}.png`,
      `data:image/png,${key("a")}`,
    ]) {
      expect(imageKey(value)).toBeNull();
    }
  });
});

describe("deletionPlan", () => {
  test("an unsaved image goes at once", () => {
    expect(
      deletionPlan(key("a"), holder(url("a")), holder(url("b"), url("c"))),
    ).toBe("now");
    expect(deletionPlan(key("a"), holder(url("a")), undefined)).toBe("now");
  });

  test("an image stored on the question or an option waits for the save", () => {
    expect(deletionPlan(key("a"), holder(url("a")), holder(url("a")))).toBe(
      "onSave",
    );
    expect(
      deletionPlan(key("a"), holder("", url("a")), holder("", url("a"))),
    ).toBe("onSave");
  });

  test("an image in two places of the draft is never deleted at once", () => {
    const draft = holder(url("a"), url("a"));
    expect(deletionPlan(key("a"), draft, undefined)).toBe("shared");
    expect(deletionPlan(key("a"), draft, draft)).toBe("shared");
  });
});

test("deletableKeys drops repeats and images the draft shows again", () => {
  const queue = [key("a"), key("b"), key("a"), key("c")];
  expect(deletableKeys(queue, holder(url("b"), "", url("c")))).toEqual([
    key("a"),
  ]);
  expect(deletableKeys(queue, holder(""))).toEqual([
    key("a"),
    key("b"),
    key("c"),
  ]);
});

test("deleteImages tries every key and reports the ones that failed", async () => {
  const refusal = { error: "image_in_use", message: "" };
  const sent: string[] = [];
  const failed = await deleteImages(
    [key("a"), key("b"), key("c")],
    async (item) => {
      sent.push(item);
      if (item === key("b")) throw refusal;
    },
  );
  expect(sent).toEqual([key("a"), key("b"), key("c")]);
  expect(failed).toEqual([{ key: key("b"), error: refusal }]);
});
