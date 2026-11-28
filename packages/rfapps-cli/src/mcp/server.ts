import { startMcpServer } from "@rfmedia/common";
import packageMetadata from "../../package.json" with { type: "json" };

import { rfappsMcpTools } from "./tools.js";

export function runRfappsMcpServer(): void {
  startMcpServer({
    name: "rfapps-mcp-server",
    version: packageMetadata.version,
    tools: rfappsMcpTools,
  });
}
