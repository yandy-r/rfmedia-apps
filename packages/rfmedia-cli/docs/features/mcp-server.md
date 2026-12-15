# `rfmedia` MCP Server

Run `rfmedia` as a Model Context Protocol (MCP) stdio JSON-RPC server:

```bash
rfmedia mcp
```

## Protocol Methods

- `initialize`
- `tools/list`
- `tools/call`

## Available Tools

- `rfmedia.filter.list`
- `rfmedia.filter.show`
- `rfmedia.copy.album`
- `rfmedia.copy.filter`
- `rfmedia.sync`
- `rfmedia.plex.query`

## Argument Conventions

- Tool arguments are JSON objects with strict schemas (unknown fields are rejected).
- `sources` is an array of path entries (instead of CLI positional parsing).
- Copy and sync tools are non-interactive; `conflictStrategy: "ask"` is rejected in MCP mode.
- `rfmedia.copy.filter` supports `filterName`, `smartFilter`, or rating thresholds.

## Response Envelopes

Success envelope (`tools/call`):

```json
{
  "isError": false,
  "structuredContent": { "ok": true, "result": {} }
}
```

Failure envelope (`tools/call`):

```json
{
  "isError": true,
  "structuredContent": {
    "ok": false,
    "error": {
      "code": "MCP_VALIDATION_ERROR",
      "message": "...",
      "suggestions": []
    }
  }
}
```

## Runtime Prerequisites

- The server runs through the normal `rfmedia` bootstrap and `preAction` lifecycle.
- Configuration and secrets must be available before startup (`--use-op` is supported).
- Tools execute against the loaded configuration state (`setLoadedConfig`) used by CLI commands.

## Related Documentation

- [rfapps MCP Server](../../../../docs/features/rfapps-mcp-server.md) - Shared `@rfmedia/common`
  MCP server architecture
- [Configuration Reference](configuration.md) - `.rfmedia.yaml` loading and secrets templates
- [Copy Command Reference](copy-command.md) - Album and filter copy semantics
- [Sync Command](sync-command.doc.md) - Incremental sync semantics
- [Plex Filters](plex-filters.md) - `rfmedia.plex.query` filter semantics
