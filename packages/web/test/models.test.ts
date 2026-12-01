import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aliasOf, MODELS } from "../src/models.ts";

describe("models", () => {
  it("offers fable alongside the other families", () => {
    assert.deepEqual(MODELS, ["default", "fable", "opus", "sonnet", "haiku"]);
  });

  it("finds the alias of a reported model id", () => {
    assert.equal(aliasOf("claude-fable-5-2"), "fable");
    assert.equal(aliasOf("claude-opus-5-5[1m]"), "opus");
    assert.equal(aliasOf("claude-haiku-5-5"), "haiku");
    assert.equal(aliasOf("some-other-model"), undefined);
    assert.equal(aliasOf(undefined), undefined);
  });
});
