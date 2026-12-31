# Docker Compose Service Profiles and Selective Deployment

## Overview

This document describes the service deployment strategy for the rfmedia-apps platform. While Docker
Compose natively supports profiles for selective service deployment, this project uses an
alternative approach through the `rfapps` CLI. The CLI adds service groups, profile
auto-detection, and sidecar pairing (`traefik` with its `traefik-ts` Tailscale sidecar).

## Why Not Docker Compose Profiles?

Docker Compose profiles were evaluated during the compose.yml refactoring effort but were not
implemented due to several architectural constraints:

### 1. Traefik and its `traefik-ts` sidecar

Traefik runs inside the `traefik-ts` Tailscale sidecar's network namespace
(`network_mode: service:traefik-ts`); the sidecar puts it on the tailnet and on the `apps` network
(alias `traefik`). The two containers must be deployed and recreated together, which Compose
profiles cannot enforce but `rfapps` sidecar linking does:

```bash
# traefik-ts is added automatically through sidecars.mapping
rfapps deploy -s traefik --yes
```

### 2. Cross-Profile Middleware References

Traefik labels reference `authentik-dev@docker` and `authentik-media@docker` middlewares. These
middlewares are defined on the `authentik-server` container, meaning core authentication services
must be running regardless of which "profile" the user wants to deploy.

### 3. Circular Dependency Issues

Testing revealed circular dependency problems when services span profile boundaries. For example,
media services need Traefik for routing, Traefik needs Authentik for authentication, and some media
services reference Authentik directly.

### 4. Complexity vs. Benefit

Users would need to specify multiple profiles for most operations (e.g.,
`--profile core --profile media --profile downloads`), negating the simplicity benefit that profiles
are designed to provide.

### 5. Breaking Default Behavior

With profiles enabled, `docker compose up` starts nothing without an explicit `--profile` flag. This
would break existing workflows and scripts that expect all services to start by default.

## Alternative Approach: rfapps CLI

The `rfapps` CLI provides granular control over service deployment without the limitations of Docker
Compose profiles. The CLI handles service group expansion and provides a modern TypeScript
implementation.

### Using rfapps CLI

```bash
# Deploy all services
rfapps deploy --yes

# Deploy a specific service
rfapps deploy -s uptime-kuma --yes

# Deploy a service group
rfapps deploy -g media-stack --yes

# Rebuild specific services
rfapps rebuild -s plex --yes

# Stop specific services
rfapps stop -s homarr --yes

# Dry-run to preview actions
rfapps deploy -s plex --dry-run

# Check service status
rfapps status
```

The `rfapps` CLI works well for the tightly-coupled architecture where services share network stacks
and reference each other's middlewares.

## rfapps Service Profiles

This page is the single source for how services are grouped. Two mechanisms exist:

- **rfapps profiles** (most services). `profiles.mapping` in `rfapps.config.yaml` assigns each
  service to one profile. When `rfapps` targets services it passes their mapped profiles to
  Compose as `--profile` flags, and `deploy`/`build` warn when a service is missing from the
  mapping. These are not Compose profiles: the services have no `profiles:` key in
  `compose.yml`, so a plain `docker compose up -d` starts them, and
  `docker compose --profile core` does not narrow anything. With `rfapps`, `-p <profile>` expands to
  the services mapped to that profile when no explicit selector (`-s`, `--services`, `-g`, or
  `--tag`) is given (normal sidecar expansion still applies). An explicit selector is not intersected
  with the profile mapping.
- **Compose profiles** (optional services only). The Forgejo services (`profiles: [forgejo]`) and
  the T3 Code bridge (`profiles: [t3]`) carry a real Compose profile, so they start only when that
  profile is enabled or when they are named explicitly.

When you add a service to `compose.yml`, add it to `profiles.mapping`. Do not add a `profiles:` key
unless the service is optional and must stay off by default.

| Profile          | Services                                                                                                                                                                    | Compose profile |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `core`           | docktail, traefik, traefik-ts, cloudflared, authentik-server, authentik-worker, authentik-media, authentik-db                                                               | No              |
| `infrastructure` | tsdproxy-rfapps, homarr, uptime-kuma, tokenhop, headroom, stirling-pdf, speedtest-tracker, ofelia, nextcloud, nextcloud-cron, nextcloud-redis, nextcloud-postgres, t3-oauth | No              |
| `downloads`      | autobrr, sabnzbd, prowlarr, nzbget, slskd, qbittorrent, unpackerr                                                                                                           | No              |
| `arr-stack`      | notifiarr, bazarr, sonarr, sonarr-4k, radarr, radarr-4k, lidarr, praxrr, arr-scripts                                                                                        | No              |
| `media`          | plex, plex-music, jellyfin, plex-ratings-sync, kometa, tautulli, plexseerr, jellyseerr, watchstate                                                                          | No              |
| `photos`         | immich-server, immich-ml, immich-redis, immich-postgres                                                                                                                     | No              |
| `forgejo`        | forgejo, forgejo-postgres, three `forgejo-runner*` and three `forgejo-itcn-runner*` runners                                                                                 | Yes             |
| `t3`             | t3                                                                                                                                                                          | Yes             |

`all` is the rfapps default profile (`profiles.defaultProfile`). A whole-project `rfapps deploy`
passes `--profile all` to Compose, which starts every unprofiled service but not the optional
`forgejo` and `t3` services. Target those by name or group (`-s t3`, `-g forgejo-stack`).
`rfapps.config.yaml` is authoritative; check it rather than this table if they disagree.

The `t3` service is a socat bridge that publishes a host-run T3 Code server at `t3.${DOMAIN}`.
Enable it with `rfapps deploy -s t3 --yes` or `docker compose --profile t3 up -d t3`. See
[T3 Code Setup](../services/t3-setup.md). Forgejo works the same way with the `forgejo` profile.

## Service Dependency Hierarchy

The following diagram illustrates the dependency relationships between service categories:

```mermaid
graph TB
    subgraph "Layer 1: Tailnet Ingress"
        TS[traefik-ts]
    end

    subgraph "Layer 2: Core Infrastructure"
        TR[Traefik]
        AK[Authentik Stack]
    end

    subgraph "Layer 3: Support Services"
        DB[(Databases)]
        CACHE[(Redis/Valkey)]
    end

    subgraph "Layer 4: Applications"
        MEDIA[Media Services]
        ARR[Arr-Stack]
        DL[Download Clients]
        PHOTOS[Photo Management]
        INFRA[Infrastructure Tools]
        DEV[Development Tools]
    end

    TS --> TR

    TR --> MEDIA
    TR --> ARR
    TR --> DL
    TR --> PHOTOS
    TR --> INFRA
    TR --> DEV

    AK --> MEDIA
    AK --> ARR
    AK --> INFRA

    DB --> AK
    DB --> DEV
    DB --> PHOTOS

    CACHE --> AK
    CACHE --> PHOTOS
```

## Service Startup Order

Due to the dependency relationships, services start in a specific order:

```mermaid
sequenceDiagram
    participant TS as traefik-ts
    participant DB as Databases
    participant CACHE as Cache Services
    participant TR as Traefik
    participant AK as Authentik
    participant APP as Application Services

    TS->>TS: Start (Layer 1)
    Note over TS: Tailnet ingress sidecar

    DB->>DB: Start (Layer 2)
    CACHE->>CACHE: Start (Layer 2)
    Note over DB,CACHE: Databases and caches ready

    TR->>TR: Start (Layer 3)
    Note over TR: Reverse proxy ready

    AK->>AK: Start (Layer 4)
    Note over AK: Authentication available

    APP->>APP: Start (Layer 5)
    Note over APP: Application services start
```

## Deployment Patterns

### Full Deployment

Deploy every service:

```bash
rfapps deploy --yes
```

### Core Infrastructure Only

Deploy just the essential infrastructure for testing:

```bash
# Deploy core services
rfapps deploy --services docktail,traefik,authentik-server,authentik-worker,authentik-db --yes
```

### Media Stack

Deploy media-related services using the predefined group:

```bash
# Deploy the entire media stack
rfapps deploy -g media-stack --yes

# Or deploy individual services
rfapps deploy -s plex --yes
rfapps deploy --services sonarr,radarr,bazarr,plexseerr,jellyseerr --yes
```

### Download Stack

Deploy download clients using the predefined group:

```bash
# Deploy the entire download stack
rfapps deploy -g download-stack --yes

# Or deploy individual services
rfapps deploy --services sabnzbd,prowlarr --yes
```

### Photo Management

Deploy Immich photo platform using the predefined group:

```bash
# Deploy the entire Immich stack
rfapps deploy -g photo-stack --yes

# Or deploy individual services
rfapps deploy -s immich-server --yes
```

## Direct Docker Compose Usage

For direct Docker Compose operations without `rfapps`:

```bash
# Start all services
docker compose up -d

# Start specific services
docker compose up -d docktail traefik

# Stop specific services
docker compose stop sonarr radarr

# View logs for a service
docker compose logs -f plex

# Check service status
docker compose ps
```

## Best Practices

### 1. Use Service Groups for Logical Deployments

The `rfapps` CLI supports service groups for deploying related services together. Sidecar linking
is enabled for one pair (`traefik` → `traefik-ts`). No other service has a sidecar; `plex`,
`plex-music`, and `jellyfin` reach the tailnet directly through tsdproxy hosts, and the other
`media-stack` services (Sonarr, Radarr, Lidarr, Bazarr, and so on) are reached through Traefik:

```bash
# Deploy plex
rfapps deploy -s plex --yes

# Deploy traefik
rfapps deploy -s traefik --yes

# Preview services included in a group
rfapps deploy -g media-stack --dry-run
```

For direct Docker Compose usage:

```bash
docker compose up -d plex
```

### 2. Verify Core Infrastructure First

Before deploying application services, ensure core infrastructure is running:

```bash
# Check service status
rfapps status

# Check specific services with Docker Compose
docker compose ps traefik authentik-server authentik-db

# Deploy core infrastructure if needed
rfapps deploy --services docktail,traefik --yes
```

### 3. Use rfapps for Complex Operations

The `rfapps` CLI handles proper startup sequencing:

```bash
# Rebuild a service (stop + build + start)
rfapps rebuild -s plex --yes

# Deploy with verbose output
rfapps deploy -v --yes

# Delete services and their volumes
rfapps delete -s plex --volumes --yes

# Prune services with smart image removal
rfapps prune -s plex --yes
```

### 4. Group Related Services

Use predefined service groups for common operations:

```bash
# Deploy the arr-stack (sonarr, sonarr-4k, radarr, radarr-4k, lidarr, bazarr, prowlarr, praxrr)
rfapps deploy -g arr-stack --yes

# Deploy the media-stack (plex, sonarr, sonarr-4k, radarr, radarr-4k, lidarr, bazarr)
rfapps deploy -g media-stack --yes

# Deploy the download-stack (unpackerr, autobrr, sabnzbd, slskd, nzbget)
rfapps deploy -g download-stack --yes

# Deploy the auth-stack (all authentik services)
rfapps deploy -g auth-stack --yes

# Or specify multiple services manually
rfapps deploy --services sonarr,radarr,prowlarr --yes
```

## Troubleshooting

### Service Not Starting

If a service fails to start, check its logs and dependencies:

```bash
# Check service status
docker compose ps plex

# View service logs
docker compose logs plex
```

### Authentication Errors

Ensure Authentik services are healthy:

```bash
# Check Authentik health
docker compose ps authentik-server authentik-db

# Rebuild if needed
rfapps rebuild --services authentik-server,authentik-worker --yes

# Or rebuild the entire auth stack
rfapps rebuild -g auth-stack --yes
```

### Network Issues

Verify tailnet and sidecar connectivity:

```bash
# Traefik's Tailscale sidecar
docker exec traefik-ts tailscale status

# Shareable tsdproxy hosts (plex, jellyfin, images, git)
docker compose logs tsdproxy-rfapps --tail 30
```

## Related Documentation

- [Quick Reference](quick-reference.md) - One-page command reference card
- [rfapps CLI Reference](../../packages/rfapps-cli/README.md) - Complete command documentation
- [Docker Compose Extensions](docker-compose-extensions.md) - Reusable configuration templates
- [Tailscale Integration](tailscale-integration.md) - `traefik-ts` sidecar and tsdproxy hosts
- [Traefik Reverse Proxy](traefik-reverse-proxy.md) - Routing and SSL configuration
- [Sidecar Linking](sidecar-linking.md) - Automatic sidecar management
