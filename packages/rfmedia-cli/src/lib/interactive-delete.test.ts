import path from "node:path";
import { expect, it, vi } from "vitest";
import type { DeleteDisplayInfo } from "../types/interactive.js";
import { runInteractiveDeleteSelection } from "./interactive-delete.js";

vi.mock("@rfmedia/common", () => ({
  requireInteractiveMode: vi.fn(),
  restoreStdinAfterInk: vi.fn(),
}));
vi.mock("./logger.js", () => ({ logDebug: vi.fn(), output: vi.fn() }));
vi.mock("./filesystem.js", () => ({ pathExists: async () => true }));
vi.mock("./interactive/index.js", () => ({ DeleteSelector: vi.fn() }));
vi.mock("node:fs/promises", () => ({
  readdir: async () =>
    ["Mix-009", "Other-111", "Mix-0010"].map((name) => ({ name, isDirectory: () => true })),
}));
vi.mock("ink", () => ({
  render({
    props,
  }: {
    props: { items: DeleteDisplayInfo[]; onSelect: (paths: string[]) => void };
  }) {
    props.onSelect(props.items.map((item) => item.path));
    return { unmount: vi.fn(), waitUntilExit: vi.fn() };
  },
}));

it.each([
  { albumMode: false, expected: ["Mix-0010", "Mix-009"] },
  { albumMode: true, expected: ["Other-111", "Mix-0010", "Mix-009"] },
])("offers copies highest first with albumMode=$albumMode", async ({ albumMode, expected }) => {
  const result = await runInteractiveDeleteSelection(
    [{ path: "Artist" }],
    "dest",
    { type: "filter", rating: { outputFolder: "Mix", preserveStructure: false, albumMode } },
    false,
    { artistPageSize: 20, albumPageSize: 20, trackPageSize: 25 },
  );
  expect(result?.sourceSelections.get("Artist")?.selectedSuffixes).toEqual(
    expected.map((name) => path.join("dest", "Artist", name)),
  );
});
