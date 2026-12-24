#!/usr/bin/env node
/**
 * Copy settings from radarr/sonarr to their 4K instances (radarr-4k/sonarr-4k).
 *
 * Usage: scripts/with-secrets.sh -- node scripts/sync-arr-4k.mjs [--dry-run] [radarr|sonarr]
 *
 * One-way and re-runnable: items are matched by name, then created or updated. Nothing is deleted
 * from the 4K instance. Download clients use their own `<category>-4k` categories, so the two
 * instances never import each other's downloads.
 *
 * Not copied: quality profiles and custom formats (Notifiarr syncs those), indexers (Prowlarr syncs
 * those), import lists (the two instances would add the same titles and invalidate each other's OAuth
 * refresh tokens), root folders, host/auth settings, release profiles, auto-tagging rules, remote
 * path mappings, and non-default delay profiles. Only tags used by a copied item are created.
 *
 * Prerequisites: the `movies-4k` and `tv-4k` categories exist in SABnzbd and NZBGet, and the 4K
 * instance has the same Settings > General > Certificate Validation as its source (Plex needs it).
 *
 * The API masks stored passwords, so they are read from the source's SQLite database (read-only).
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const APPS = {
  radarr: { port: 7878, sourceKey: "RADARR_API_KEY", targetKey: "RADARR_4K_API_KEY" },
  sonarr: { port: 8989, sourceKey: "SONARR_API_KEY", targetKey: "SONARR_4K_API_KEY" },
};
const MASK = "********";
const CATEGORY_FIELD = /^(movie|tv)(Imported)?Category$/;
const PRIMARY_CATEGORY_FIELD = /^(movie|tv)Category$/;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const names = args.filter((arg) => arg !== "--dry-run");
for (const name of names) {
  if (!(name in APPS))
    throw new Error(`Unknown argument "${name}"; use radarr, sonarr or --dry-run`);
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set; run through scripts/with-secrets.sh`);
  return value;
}

/** The arr ports are not published on the host, so connect to the container address. */
function client(container, port, apiKey) {
  const format = "{{.NetworkSettings.Networks.apps.IPAddress}}";
  const ip = execFileSync("docker", ["inspect", "-f", format, container], {
    encoding: "utf8",
  }).trim();
  if (!ip) throw new Error(`${container} has no address on the apps network; is it running?`);
  return async (method, path, body) => {
    if (dryRun && method !== "GET") return body;
    const response = await fetch(`http://${ip}:${port}/api/v3/${path}`, {
      method,
      headers: { "X-Api-Key": apiKey, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) {
      throw new Error(
        `${container} ${method} ${path}: ${response.status} ${await response.text()}`,
      );
    }
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  };
}

function storedSettings(app, table) {
  const path = join(requireEnv("DOCKER_DIR"), app, `${app}.db`);
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare(`SELECT Id, Settings FROM ${table}`).all();
    return new Map(rows.map((row) => [row.Id, JSON.parse(row.Settings)]));
  } finally {
    db.close();
  }
}

function unmask(item, settings) {
  const stored = new Map(
    Object.entries(settings).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const fields = item.fields.map((field) => {
    if (field.value !== MASK) return field;
    const value = stored.get(field.name.toLowerCase());
    if (!value || value === MASK) throw new Error(`No stored value for ${item.name}.${field.name}`);
    return { ...field, value };
  });
  return { ...item, fields };
}

function use4kCategories(item) {
  // Without its own category, the 4K instance would import the main instance's downloads.
  if (item.fields.some((field) => PRIMARY_CATEGORY_FIELD.test(field.name) && !field.value)) {
    throw new Error(`Download client ${item.name} has no category on the source; set one first`);
  }
  const fields = item.fields.map((field) =>
    CATEGORY_FIELD.test(field.name) && field.value
      ? { ...field, value: `${field.value}-4k` }
      : field,
  );
  return { ...item, fields };
}

async function syncApp(app) {
  const { port, sourceKey, targetKey } = APPS[app];
  const source = client(app, port, requireEnv(sourceKey));
  const target = client(`${app}-4k`, port, requireEnv(targetKey));
  const log = (message) => console.log(`${dryRun ? "[dry-run] " : ""}${app}-4k: ${message}`);

  const [sourceStatus, targetStatus] = await Promise.all([
    source("GET", "system/status"),
    target("GET", "system/status"),
  ]);
  if (sourceStatus.version !== targetStatus.version) {
    throw new Error(`${app} is ${sourceStatus.version} but ${app}-4k is ${targetStatus.version}`);
  }

  async function upsert(
    endpoint,
    items,
    { keyOf = (item) => item.name.toLowerCase(), query = "" } = {},
  ) {
    const existing = new Map((await target("GET", endpoint)).map((item) => [keyOf(item), item]));
    const ids = new Map();
    for (const item of items) {
      const match = existing.get(keyOf(item));
      const { id: sourceId, ...body } = item;
      const saved = match
        ? await target("PUT", `${endpoint}/${match.id}${query}`, { ...body, id: match.id })
        : await target("POST", `${endpoint}${query}`, body);
      // A dry run creates nothing, so stand in a placeholder id for items it would create.
      ids.set(sourceId, match?.id ?? (dryRun ? `new-${sourceId}` : saved.id));
    }
    log(`${endpoint}: ${items.length} synced`);
    return ids;
  }

  for (const section of ["naming", "mediamanagement", "downloadclient", "indexer", "ui"]) {
    const current = await target("GET", `config/${section}`);
    const wanted = await source("GET", `config/${section}`);
    await target("PUT", `config/${section}/${current.id}`, { ...wanted, id: current.id });
    log(`config/${section}: synced`);
  }

  // Quality definitions are fixed rows, matched by quality id.
  const sourceDefinitions = new Map(
    (await source("GET", "qualitydefinition")).map((item) => [item.quality.id, item]),
  );
  const definitions = (await target("GET", "qualitydefinition")).map((item) => {
    const wanted = sourceDefinitions.get(item.quality.id);
    if (!wanted) throw new Error(`${app} has no quality definition for ${item.quality.name}`);
    return { ...wanted, id: item.id };
  });
  await target("PUT", "qualitydefinition/update", definitions);
  log(`qualitydefinition: ${definitions.length} synced`);

  // Notifiarr owns quality profiles; they are only matched by name here, to translate filter ids.
  const targetProfiles = new Map(
    (await target("GET", "qualityprofile")).map((profile) => [profile.name, profile.id]),
  );
  const profileIds = new Map(
    (await source("GET", "qualityprofile")).map(({ id, name }) => [id, targetProfiles.get(name)]),
  );

  const [clientItems, notificationItems, metadataItems, filterItems] = await Promise.all(
    ["downloadclient", "notification", "metadata", "customfilter"].map((path) =>
      source("GET", path),
    ),
  );

  // Only used tags are copied: the source can hold legacy labels that the API now rejects.
  const usedTags = new Set([
    ...[...clientItems, ...notificationItems, ...metadataItems].flatMap((item) => item.tags),
    ...filterItems.flatMap((item) =>
      item.filters.filter((filter) => filter.key === "tags").flatMap((filter) => filter.value),
    ),
  ]);
  const tags = (await source("GET", "tag")).filter((tag) => usedTags.has(tag.id));
  const tagIds = await upsert("tag", tags, { keyOf: (tag) => tag.label.toLowerCase() });
  const mapTags = (item) => ({ ...item, tags: item.tags.map((id) => tagIds.get(id)) });

  await target("PUT", "delayprofile/1", await source("GET", "delayprofile/1"));
  log("delayprofile: default synced");

  const clientSettings = storedSettings(app, "DownloadClients");
  const clients = clientItems.map((item) =>
    mapTags(use4kCategories(unmask(item, clientSettings.get(item.id)))),
  );
  await upsert("downloadclient", clients, { query: "?forceSave=true" });

  const notificationSettings = storedSettings(app, "Notifications");
  const notifications = notificationItems.map((item) =>
    mapTags(unmask(item, notificationSettings.get(item.id))),
  );
  await upsert("notification", notifications, { query: "?forceSave=true" });

  await upsert("metadata", metadataItems.map(mapTags));

  // Filters store tag and profile ids, which differ between the instances.
  const filterIds = { tags: tagIds, qualityProfileId: profileIds };
  const filters = [];
  for (const item of filterItems) {
    const mapped = item.filters.map((filter) => {
      const ids = filterIds[filter.key];
      return ids ? { ...filter, value: filter.value.map((id) => ids.get(id)) } : filter;
    });
    if (mapped.some((filter) => filter.key in filterIds && filter.value.includes(undefined))) {
      log(
        `customfilter: skipped "${item.label}" (${item.type}), it uses a tag or profile that is missing here`,
      );
    } else {
      filters.push({ ...item, filters: mapped });
    }
  }
  await upsert("customfilter", filters, { keyOf: (item) => `${item.type}:${item.label}` });
}

for (const app of names.length > 0 ? names : Object.keys(APPS)) await syncApp(app);
