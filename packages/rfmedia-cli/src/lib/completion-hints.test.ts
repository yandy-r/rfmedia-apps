import { buildCompletionTree, type ValueSpec } from "@rfmedia/common/completion";
import { describe, expect, it } from "vitest";

import { program } from "../cli.js";
import { COMPLETION_HINTS } from "./completion-hints.js";

// Building the tree throws when a hint names a flag that no longer exists.
const tree = buildCompletionTree(program, COMPLETION_HINTS);

function slot(key: string): ValueSpec | undefined {
  return tree.values.find(({ keys }) => keys.includes(key))?.spec;
}

describe("rfmedia completion values", () => {
  it("keeps the smart filter and Plex filter namespaces apart", () => {
    const smart = { command: "rfmedia filter list --names" };
    const plex = { command: "rfmedia filter list --plex --names" };
    for (const path of ["copy", "delete", "playlist create"]) {
      expect(slot(`${path}:--filter`), path).toEqual(smart);
    }
    // Every other command that takes -F reads plexFilters.
    const plexCommands = tree.values
      .flatMap(({ keys }) => keys)
      .filter((key) => key.endsWith(":-F"));
    expect(plexCommands.length).toBeGreaterThan(0);
    for (const key of plexCommands) expect(slot(key), key).toEqual(plex);
  });

  it("distinguishes options that share a name across commands", () => {
    expect(slot("lidarr policy plan:--mode")?.words).toEqual(["recommend", "plan"]);
    expect(slot("lidarr sync-ratings:--mode")?.words).toEqual(["recommend", "plan", "apply"]);
    expect(slot("history:--mode")?.words).toEqual(["album", "filter"]);
    expect(slot("lidarr policy evaluate:--fail-on")?.words).toEqual(["none", "proposals"]);
    expect(slot("lidarr audit:--fail-on")?.words).toContain("critical");
    expect(slot("playlist create:--output")).toEqual({ path: "file" });
    expect(slot("copy:--output")?.words).toContain("json");
  });

  it("offers half-star steps and built-in presets", () => {
    const stars = ["1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5"];
    expect(slot("copy:--min-stars")?.words).toEqual(stars);
    expect(slot("plex query run:--max-album-stars")?.words).toEqual(stars);
    expect(slot("lidarr presets show:@0")?.words).toEqual([
      "builtin:balanced",
      "builtin:lossless",
      "builtin:space-saver",
    ]);
  });
});
