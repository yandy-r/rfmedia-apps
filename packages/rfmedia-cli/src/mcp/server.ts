import { startMcpServer } from "@rfmedia/common";
import packageMetadata from "../../package.json" with { type: "json" };

import { rfmediaMcpTools } from "./tools.js";

export function runRfmediaMcpServer(): void {
  startMcpServer({
    name: "rfmedia-mcp-server",
    version: packageMetadata.version,
    tools: rfmediaMcpTools,
  });
}
