import { describe, expect, it } from "vitest";
import { detectSecretsOption } from "./secrets-reexec.js";

const base = ["/usr/bin/node", "/path/to/rfmedia"];

describe("detectSecretsOption", () => {
  it("does not re-exec without --use-op", () => {
    expect(detectSecretsOption([...base, "plex", "status"])).toEqual({ shouldReexec: false });
  });

  it("re-execs under op and strips the option (separate value)", () => {
    expect(detectSecretsOption([...base, "--use-op", ".env.local", "plex", "status"])).toEqual({
      shouldReexec: true,
      tool: "op",
      envFile: ".env.local",
      filteredArgv: [...base, "plex", "status"],
    });
  });

  it("re-execs under op and strips the option (inline value)", () => {
    const result = detectSecretsOption([...base, "--use-op=.env.local", "plex"]);
    expect(result.tool).toBe("op");
    expect(result.envFile).toBe(".env.local");
    expect(result.filteredArgv).toEqual([...base, "plex"]);
  });

  it("fails fast when --use-op has no file", () => {
    expect(detectSecretsOption([...base, "--use-op"])).toEqual({
      shouldReexec: false,
      error: "--use-op requires a file path argument",
    });
  });
});
