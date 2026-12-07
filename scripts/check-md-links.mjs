#!/usr/bin/env node
// Fails when a tracked Markdown file has a relative link to a file that does not exist.
// External URLs, in-page anchors and links inside fenced code blocks are ignored.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const files = execFileSync("git", ["ls-files", "*.md"], { encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "" && !file.endsWith("CHANGELOG.md") && existsSync(file));

const broken = [];
for (const file of files) {
  const text = readFileSync(file, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = match[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#")) continue;
    const path = target.split("#")[0];
    if (path === "") continue;
    if (!existsSync(normalize(join(dirname(file), path)))) broken.push(`${file}: ${target}`);
  }
}

if (broken.length > 0) {
  console.error(`Broken relative links (${broken.length}):\n${broken.join("\n")}`);
  process.exit(1);
}
console.log(`Checked ${files.length} Markdown files: no broken relative links.`);
