import { describe, expect, it } from "vitest";

import { RFMEDIA_MCP_TOOL_NAMES } from "./schema.js";
import { rfmediaMcpTools } from "./tools.js";

describe("rfmedia MCP server", () => {
  it("registers the expected rfmedia tool catalog", () => {
    const names = rfmediaMcpTools.map((tool) => tool.name).sort();
    expect(names).toEqual(Object.values(RFMEDIA_MCP_TOOL_NAMES).sort());
  });
});
