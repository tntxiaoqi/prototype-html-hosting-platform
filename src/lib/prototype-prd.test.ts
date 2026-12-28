import { describe, expect, it } from "vitest";
import { readPrototypePrd } from "./prototype-prd";

const workbench = (source: string, attrs = 'type="application/json" id="source-prd"') =>
  '<!doctype html><html><body><main data-prototype-scope="product" id="prototype-root"></main>' +
  '<script ' + attrs + '>' + source + '</script></body></html>';

describe("readPrototypePrd", () => {
  it("reads the uploaded template snapshot, including an empty PRD", () => {
    expect(readPrototypePrd(workbench('{"markdown":"# PRD","revision":"abc"}'))).toBe("# PRD");
    expect(readPrototypePrd(workbench('{"markdown":""}'))).toBe("");
  });

  it("ignores ordinary HTML and an invalid embedded snapshot", () => {
    expect(readPrototypePrd('<script type="application/json" id="source-prd">{"markdown":"hello"}</script>')).toBeNull();
    expect(readPrototypePrd(workbench("invalid"))).toBeNull();
    expect(readPrototypePrd(workbench('{"markdown":"hello"}', 'id="source-prd"'))).toBeNull();
  });
});
