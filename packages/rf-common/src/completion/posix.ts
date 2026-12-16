/**
 * `case` table rendering shared by the bash and zsh emitters.
 */

import type { Candidate, CompletionTree } from "./tree.js";

/** Single-quotes text for bash and zsh. */
export function posixQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

/** Renders one `case` arm per row. */
export function caseArms<Row extends { keys: string[] }>(
  rows: readonly Row[],
  body: (row: Row, index: number) => string,
): string {
  return rows
    .map((row, index) => `    ${row.keys.map(posixQuote).join("|")}) ${body(row, index)} ;;`)
    .join("\n");
}

/** Arms that set `value`, `kind` and `list` for each value slot. */
export function posixSlots(tree: CompletionTree): string {
  return caseArms(
    tree.values,
    ({ spec }, index) => `value=${index} kind=${spec.path ?? "''"} list=${spec.list ? 1 : 0}`,
  );
}

/** Arms that print the candidates of each value slot that has any. */
export function posixCandidates(tree: CompletionTree): string {
  return tree.values
    .flatMap(({ spec }, index) => {
      const body = [
        ...(spec.words?.length ? [`printf '%s\\n' ${spec.words.map(posixQuote).join(" ")}`] : []),
        ...(spec.command ? [`${spec.command} 2>/dev/null`] : []),
      ];
      return body.length > 0 ? [`    ${index}) ${body.join("; ")} ;;`] : [];
    })
    .join("\n");
}

/** Arms that print a command's subcommands or options. */
export function posixRows(
  tree: CompletionTree,
  field: "commands" | "options",
  render: (candidate: Candidate) => string,
): string {
  return caseArms(
    tree.nodes
      .filter((node) => node[field].length > 0)
      .map((node) => ({ keys: [node.path], rows: node[field] })),
    ({ rows }) => `printf '%s\\n' ${rows.map((row) => posixQuote(render(row))).join(" ")}`,
  );
}
