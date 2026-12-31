# Docker Compose Extensions

## Overview

The `compose.yml` file uses Docker Compose extensions (`x-` prefix fields) to eliminate repetitive
configuration across services while improving maintainability.

## User Perspective

### What Are Extensions?

Extensions are reusable configuration templates defined at the top of compose.yml. Instead of
repeating the same logging configuration, restart policy, or environment variables across dozens of
services, we define them once and reference them throughout the file.

**Before Extensions:**

```yaml
traefik:
  restart: unless-stopped
  pull_policy: build
  logging:
    driver: json-file
    options:
      max-file: ${DOCKERLOGGING_MAXFILE}
      max-size: ${DOCKERLOGGING_MAXSIZE}
  environment:
    TZ: ${TZ}
    PUID: ${PUID}
    PGID: ${PGID}
```

**After Extensions:**

```yaml
traefik:
  <<: *service-base
  logging: *logging-default
  environment:
    <<: *common-env
```

## Available Extensions

### Universal Extensions

These extensions apply to most or all services:

#### x-logging-default

Standard JSON file logging with rotation:

```yaml
x-logging-default: &logging-default
  driver: json-file
  options:
    max-file: ${DOCKERLOGGING_MAXFILE}
    max-size: ${DOCKERLOGGING_MAXSIZE}
```

**Used by:** All runtime services

#### x-service-base

Standard restart policy and pull behavior:

```yaml
x-service-base: &service-base
  restart: unless-stopped
  pull_policy: build
```

**Used by:** Most application services (sidecars and select utility services use explicit settings)

#### x-common-env

Common environment variables for LinuxServer.io containers:

```yaml
x-common-env: &common-env
  TZ: ${TZ}
  PUID: ${PUID}
  PGID: ${PGID}
```

**Used by:** 30+ application services

#### x-tsdproxy-rfapps

Shared TSDProxy labels so every host is pinned to Tailscale provider `rfapps`. That prevents a
second TSDProxy on the same Docker socket (praxrr-tsdproxy) from registering duplicate machines.

```yaml
x-tsdproxy-rfapps: &tsdproxy-rfapps
  tsdproxy.enable: "true"
  tsdproxy.proxyprovider: "rfapps"
  tsdproxy.ephemeral: "false"
```

**Used by:** `tokenhop`, `headroom`, `forgejo`, `plex`, `plex-music`, `jellyfin`, `immich-server`

### Tailscale Sidecar Extensions (removed)

The `x-tailscale-sidecar-base`, `x-ts-env-dns-enabled`, and `x-ts-env-dns-disabled` extensions were
removed when the media/photo sidecars were retired. Tailnet exposure now uses the `traefik-ts`
sidecar (defined inline in `compose.yml`, without an extension) for Traefik, and shareable
`tsdproxy.*` hosts (`tokenhop`, `headroom`, `git`, `plex`, `plex-music`, `jellyfin`, `images`) pinned
with `tsdproxy.proxyprovider: rfapps`.

## Service Profiles

Services are grouped by rfapps profiles (`profiles.mapping` in `rfapps.config.yaml`), not by
Compose profiles. Only the optional Forgejo and T3 services carry a Compose `profiles:` key, so a
plain `docker compose up -d` starts everything else. See
[Compose Profiles](compose-profiles.md) for the profile list and the reasons behind this design.

## Data Flow

### Extension Application Flow

1. **Extension Definition** - Extensions defined at top of compose.yml
2. **Service Definition** - Services reference extensions using merge keys (`<<: *extension-name`)
3. **Compose Parsing** - Docker Compose merges extension values into service definitions
4. **Container Creation** - Containers created with merged configuration

## Files Involved

### Primary Files

- **compose.yml** - Main compose file with extensions
- **.env.local** - Environment variables referenced by extensions

## Benefits

### Code Reduction

- **Starting Point:** 1400 lines
- **Final State:** 1155 lines
- **Lines Eliminated:** 245 lines (17.5% reduction)
- **Tailscale Impact:** ~190 lines eliminated (48% reduction per sidecar)

### Maintainability

- **Single Source of Truth** - Change logging config once, applies to all services
- **Consistency** - All services use identical patterns
- **Easier Onboarding** - New developers see patterns immediately
- **Reduced Errors** - Fixed 3 critical typos during refactoring

### Flexibility

- **Selective Deployment** - Start only needed services
- **Resource Management** - Reduce memory/CPU usage in development
- **Testing** - Validate specific service categories

### Reliability

- **Fixed Typos:**
  - TS_USERSPACE: "fasle" → "false" (plex-ts)
  - Volume mount: "/etc/mcahine-id" → "/etc/machine-id"
- **Standardized Configuration** - Prevents future inconsistencies
- **Validated Patterns** - Extensions tested across all services

## Common Use Cases

### Development Environment

Start only the authentication stack and the reverse proxy for testing:

```bash
rfapps deploy -g auth-stack --yes
rfapps deploy -s traefik --yes
```

### Media Server

Deploy the media stack group:

```bash
rfapps deploy -g media-stack --yes
```

### Full Production Deployment

```bash
# Using rfapps CLI (recommended)
rfapps deploy --yes

# Or using Docker Compose directly (optional forgejo/t3 services stay off)
docker compose up -d
```

### Adding a New Service

When adding a new service, use existing extensions and add the service to `profiles.mapping` in
`rfapps.config.yaml`. Do not add a Compose `profiles:` key unless the service is optional and must
stay off by default. Most services should use Docker bridge networking without a Tailscale sidecar:

**Standard Service (Docker Bridge - Recommended):**

```yaml
new-service:
  <<: *service-base
  container_name: new-service
  hostname: new-service
  networks:
    apps: {}
  logging: *logging-default
  environment:
    <<: *common-env
    # Add service-specific variables
  volumes:
    - ${DOCKER_DIR}/new-service:/config
  image: linuxserver/new-service:latest
```

**Service with tailnet exposure (tsdproxy labels):**

Services that need a tailnet host merge `*tsdproxy-rfapps` into their labels and set the `tsdproxy.*`
name, dashboard label, and port (here, tailnet HTTPS 443 to container port 8080). See
[`docs/features/tailscale-integration.md`](tailscale-integration.md) for details.

```yaml
new-service:
  <<: *service-base
  container_name: new-service
  hostname: new-service
  networks:
    apps: {}
  labels:
    <<: *tsdproxy-rfapps
    tsdproxy.name: "new-service"
    tsdproxy.dash.label: "New Service"
    tsdproxy.port.1: "443/https:8080/http"
  logging: *logging-default
  environment:
    <<: *common-env
    # Add service-specific variables
  volumes:
    - ${DOCKER_DIR}/new-service:/config
  image: linuxserver/new-service:latest
```

## Troubleshooting

### Validation Fails

**Problem:** `docker compose config` fails

**Solution:** Validate quietly to see only the error:

```bash
docker compose config --quiet
```

### Extension Not Applied

**Problem:** Service doesn't have expected configuration

**Solution:** Verify merge key syntax:

```yaml
# Correct
service:
  <<: *extension-name

# Incorrect (missing colon)
service: << *extension-name
```

## Healthcheck Status

Healthcheck rollout is now part of the active architecture, not a roadmap item:

- Dedicated endpoints are used where verified (for example `sonarr/radarr/lidarr/prowlarr` `/ping`
  and `immich-server` `/api/server/ping`).
- Dependency-critical services in `condition: service_healthy` chains use startup-tolerant timing
  values.
- Tailnet-exposed (`tsdproxy.*`) services use standard container healthchecks on the `apps` network.
- Services without verified unauthenticated dedicated routes keep explicit fallback probes with
  inline rationale comments.

## Future Enhancements

### Resource Management (Planned)

Add resource limits and security:

- Memory/CPU limits using 5-tier approach
- Security hardening with `no-new-privileges`
- GPU configuration for Plex and Immich
- Docker socket proxy for enhanced security

## Related Documentation

- [Quick Reference](quick-reference.md) - One-page command reference card
- [Compose Profiles](compose-profiles.md) - Service deployment strategy
- [Tailscale Integration](tailscale-integration.md) - `traefik-ts` sidecar and tsdproxy hosts
- [Traefik Reverse Proxy](traefik-reverse-proxy.md) - Routing and SSL configuration
- [rfapps CLI Reference](../../packages/rfapps-cli/README.md) - Complete command documentation

## External References

- [Docker Compose Extensions Documentation](https://docs.docker.com/compose/compose-file/11-extension/)
- [Docker Compose Profiles Documentation](https://docs.docker.com/compose/profiles/)
