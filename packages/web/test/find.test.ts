import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isFindKey, locate } from "../src/find.ts";

describe("locate", () => {
  it("finds every match, ignoring case", () => {
    assert.deepEqual(locate(["Foo bar FOO"], "foo"), [
      { start: [0, 0], end: [0, 3] },
      { start: [0, 8], end: [0, 11] },
    ]);
  });

  it("finds a match that runs from one text into the next", () => {
    assert.deepEqual(locate(["say hel", "lo there"], "hello"), [{ start: [0, 4], end: [1, 2] }]);
  });

  it("ends a match at the end of its text, and starts the next in the text that has it", () => {
    assert.deepEqual(locate(["ab", "", "ab"], "ab"), [
      { start: [0, 0], end: [0, 2] },
      { start: [2, 0], end: [2, 2] },
    ]);
  });

  it("doesn't overlap matches", () => {
    assert.equal(locate(["aaaa"], "aa").length, 2);
  });

  it("finds nothing for an empty query", () => {
    assert.deepEqual(locate(["abc"], ""), []);
  });

  it("doesn't match across a block break", () => {
    assert.deepEqual(locate(["end", "\u0000", "start"], "endstart"), []);
  });

  it("keeps offsets in a text whose length lowering changes", () => {
    assert.deepEqual(locate(["İx x"], "x"), [
      { start: [0, 1], end: [0, 2] },
      { start: [0, 3], end: [0, 4] },
    ]);
  });
});

describe("find", () => {
  it("takes Cmd+F and Ctrl+F, without Shift or Alt", () => {
    const key = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, code: "KeyF" };
    assert.equal(isFindKey({ ...key, metaKey: true }), true);
    assert.equal(isFindKey({ ...key, ctrlKey: true }), true);
    assert.equal(isFindKey(key), false);
    assert.equal(isFindKey({ ...key, metaKey: true, shiftKey: true }), false);
  });
});
