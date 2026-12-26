# Automatic Sidecar Linking

## Overview

The `rfapps` CLI includes a sidecar linking subsystem: when `sidecars.enabled` is true and
mappings are defined, targeting a main service automatically includes its Tailscale sidecar (and
vice versa).

**This repository has one active sidecar mapping: `traefik` → `traefik-ts`.** Traefik runs with
`network_mode: service:traefik-ts`, so it shares the sidecar's network namespace and reaches the
tailnet as the `traefik` node. Recreating one container without the other leaves Traefik attached
to a stale namespace, so while sidecar expansion is enabled `rfapps` operates on the pair.
`--no-sidecars` (or `RFAPPS_SIDECARS_ENABLED=false`) turns that off: rebuilding `traefik-ts` alone
then leaves Traefik on the old namespace until `traefik` is recreated too. `rfapps.config.yaml` sets
`sidecars.enabled: true` with that single mapping.

Every other tailnet-facing service uses the `apps` network plus a tsdproxy host (`git`, `plex`,
`plex-music`, `jellyfin`, `images`, `tokenhop`, `headroom`) and has no sidecar. Docktail is deployed but carries no
service labels today.

## Current Deployment

| Concern                     | This repo behavior                                      |
| --------------------------- | ------------------------------------------------------- |
| Tailnet ingress             | `traefik-ts` sidecar (Traefik) + tsdproxy hosts         |
| `traefik`                   | `network_mode: service:traefik-ts`; mapped sidecar pair |
| `plex` / `plex-music`       | `apps` network + tsdproxy hosts (`plex`, `plex-music`)  |
| `jellyfin`                  | `apps` network + tsdproxy host (`jellyfin`)             |
| `immich-server`             | `apps` network + tsdproxy host (`images`)               |
| Sidecar expansion           | Enabled (`sidecars.enabled: true`)                      |
| `rfapps rebuild -s traefik` | Operates on `traefik` and `traefik-ts`                  |
| `rfapps rebuild -s plex`    | Operates on `plex` only (no mapping, no `plex-ts`)      |

```bash
# Rebuild Traefik: traefik-ts is added automatically, --force-recreate is auto-enabled
rfapps rebuild -s traefik --yes

# Deploy core infra: the group is expanded with traefik's traefik-ts sidecar
rfapps deploy -g infra-stack --yes

# Plex has no mapping, so this touches plex only
rfapps rebuild -s plex --yes
```

## How Sidecar Linking Works

When sidecars are configured in `.rfapps.yaml` or `rfapps.config.yaml`:

1. Targeting `traefik` also selects `traefik-ts`
2. Targeting `traefik-ts` also selects `traefik`
3. `--force-recreate` is auto-enabled when expansion adds a sidecar (prevents stale network
   state). If you select both services yourself (`--services traefik,traefik-ts`), expansion adds
   nothing, so pass `--force-recreate` explicitly
4. Use `--no-sidecars` to disable expansion

Applies to: `pull`, `build`, `deploy`, `rebuild`, `delete`, `prune`, `plan`, `apply`.

```bash
rfapps rebuild -s traefik --yes                # traefik + traefik-ts
rfapps rebuild -s traefik --no-sidecars --yes  # traefik only (namespace may go stale)
```

## Service Groups Reference

Groups in `rfapps.config.yaml` list main services only (no `*-ts` entries). Sidecars are added at
selection time:

| Group            | Services Included                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `infra-stack`    | docktail, tsdproxy-rfapps, traefik (+ traefik-ts), cloudflared, homarr, uptime-kuma, tokenhop, headroom, stirling-pdf, speedtest-tracker, ofelia |
| `forgejo-stack`  | forgejo, forgejo-postgres, forgejo-runner(-2/-3), forgejo-itcn-runner(-2/-3)                                                                     |
| `vpn-stack`      | slskd, qbittorrent                                                                                                                               |
| `download-stack` | unpackerr, autobrr, sabnzbd, slskd, nzbget, qbittorrent                                                                                          |
| `arr-stack`      | sonarr, radarr, lidarr, bazarr, prowlarr, praxrr                                                                                                 |
| `media-stack`    | plex, plex-music, jellyfin, plex-ratings-sync, kometa, tautulli, plexseerr, jellyseerr, watchstate, sonarr, radarr, lidarr, bazarr               |
| `auth-stack`     | authentik-server, authentik-worker, authentik-db, authentik-redis, authentik-media                                                               |
| `photo-stack`    | immich-server, immich-ml, immich-redis, immich-postgres                                                                                          |
| `cloud-stack`    | nextcloud, nextcloud-cron, nextcloud-redis, nextcloud-postgres                                                                                   |

## Configuration

```yaml
# rfapps.config.yaml (this repo)
sidecars:
  enabled: true
  mapping:
    traefik: traefik-ts
```

To add another pair, extend `mapping`:

```yaml
sidecars:
  enabled: true
  mapping:
    traefik: traefik-ts
    myapp: myapp-ts
```

Mappings live in `rfapps.config.yaml`, project `.rfapps.yaml`, or `~/.rfapps.yaml` — not hardcoded in
CLI source.

## CLI Options

| Option               | Description                                                   |
| -------------------- | ------------------------------------------------------------- |
| `--no-sidecars`      | Disable automatic sidecar linking                             |
| `-g, --group <name>` | Target a predefined service group                             |
| `--force-recreate`   | Force recreate containers (auto-enabled when sidecars expand) |

## Related Documentation

- [Tailscale Integration](tailscale-integration.md) — `traefik-ts` sidecar and tsdproxy hosts
- [rfapps Configuration](rfapps-configuration.md) — CLI configuration system
- [Docker Compose Profiles](compose-profiles.md) — Service deployment strategy
- [Dry-Run Mode](dry-run-mode.md) — Preview operations
