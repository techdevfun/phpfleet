import type { Manifest, PluginFloor, SiteEntry } from "./types.js";
import { readJsonFile } from "./calendar.js";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Validate a parsed manifest. Throws a plain Error on any problem. */
export function validateManifest(raw: unknown, path: string): Manifest {
  if (!isRecord(raw)) {
    throw new Error(
      `Invalid manifest ${path}: top level must be a JSON object.`,
    );
  }
  if (raw["version"] !== 1) {
    throw new Error(
      `Invalid manifest ${path}: "version" must be 1 (phpfleet manifest format v1).`,
    );
  }
  if (!Array.isArray(raw["sites"])) {
    throw new Error(`Invalid manifest ${path}: "sites" must be an array.`);
  }
  if (raw["sites"].length === 0) {
    throw new Error(
      `Invalid manifest ${path}: "sites" is empty - nothing to audit.`,
    );
  }
  const seen = new Set<string>();
  const sites: SiteEntry[] = [];
  for (const [i, s] of raw["sites"].entries()) {
    const where = `Invalid manifest ${path}: sites[${i}]`;
    if (!isRecord(s)) throw new Error(`${where} must be an object.`);
    if (typeof s["site"] !== "string" || s["site"].trim() === "") {
      throw new Error(`${where} needs a non-empty string "site".`);
    }
    if (typeof s["php"] !== "string" || s["php"].trim() === "") {
      throw new Error(
        `${where} (${s["site"]}) needs a non-empty string "php".`,
      );
    }
    if (seen.has(s["site"] as string)) {
      throw new Error(`${where}: duplicate site "${s["site"] as string}".`);
    }
    seen.add(s["site"] as string);
    if (s["distro"] !== undefined && typeof s["distro"] !== "string") {
      throw new Error(`${where}: "distro" must be a string.`);
    }
    if (s["plugins"] !== undefined) {
      if (
        !Array.isArray(s["plugins"]) ||
        s["plugins"].some((p) => typeof p !== "string")
      ) {
        throw new Error(`${where}: "plugins" must be an array of strings.`);
      }
    }
    sites.push({
      site: s["site"] as string,
      php: s["php"] as string,
      distro: s["distro"] as string | undefined,
      host: s["host"] as string | undefined,
      plugins: s["plugins"] as string[] | undefined,
      notes: s["notes"] as string | undefined,
    });
  }
  return {
    version: 1,
    fleet: typeof raw["fleet"] === "string" ? raw["fleet"] : undefined,
    sites,
  };
}

export function loadManifest(path: string): Manifest {
  return validateManifest(readJsonFile(path), path);
}

export interface FleetConfig {
  pluginFloors?: Record<string, PluginFloor>;
}

/** Optional config file: extra plugin floors on top of the shipped table. */
export function loadConfig(path: string | undefined): FleetConfig {
  if (!path) return {};
  const raw = readJsonFile(path);
  if (!isRecord(raw)) {
    throw new Error(`Invalid config ${path}: top level must be a JSON object.`);
  }
  const floors: Record<string, PluginFloor> = {};
  if (raw["pluginFloors"] !== undefined) {
    if (!isRecord(raw["pluginFloors"])) {
      throw new Error(
        `Invalid config ${path}: "pluginFloors" must be an object.`,
      );
    }
    for (const [slug, f] of Object.entries(raw["pluginFloors"])) {
      if (!isRecord(f) || typeof f["minPhp"] !== "string") {
        throw new Error(
          `Invalid config ${path}: pluginFloors.${slug} needs a "minPhp" string.`,
        );
      }
      floors[slug] = {
        slug,
        name: typeof f["name"] === "string" ? f["name"] : slug,
        minPhp: f["minPhp"] as string,
        since: typeof f["since"] === "string" ? f["since"] : "config override",
        status: f["status"] === "planned" ? "planned" : "shipped",
        source: "phpfleet.config.json",
      };
    }
  }
  return { pluginFloors: floors };
}
