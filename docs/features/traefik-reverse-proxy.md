# Traefik Reverse Proxy with Authentik Forward Authentication

## Overview

This project uses Traefik as the primary reverse proxy for all containerized services, integrated with Authentik for forward authentication. This provides centralized routing, automatic SSL certificate management via Let's Encrypt, and unified authentication across all services.

## Architecture

### Components

1. **Traefik** - Modern reverse proxy and load balancer
   - Container: `traefik`
   - Network: shares the `traefik-ts` sidecar's network namespace (on `apps` as `traefik`)
   - Tailnet access: through the `traefik-ts` Tailscale sidecar
   - Dashboard available at `traefik.${DOMAIN}`

2. **Authentik Forward Authentication** - Two separate middleware instances
   - `authentik-dev` - For development/infrastructure services
   - `authentik-media` - For media management services

3. **Service Integration** - All services configured with Traefik labels for routing

### Data Flow

1. **External Request** → Tailnet (`traefik-ts`) or Cloudflare tunnel → Traefik
2. **Traefik** → Checks routing rules (Host-based routing)
3. **Traefik** → Applies Authentik middleware (if configured)
4. **Authentik** → Validates user session/credentials
5. **Traefik** → Forwards to backend service on success
6. **Backend Service** → Returns response through Traefik

## Service Categories

### Infrastructure Services (authentik-dev middleware)

- **traefik** - Traefik dashboard (traefik.${DOMAIN})
- **authentik-dev** - Authentik development instance (authentik.${DOMAIN})
- **speedtest-tracker** - Network speed monitoring (speedtest.${DOMAIN})
- **uptime-kuma** - Uptime monitoring (uptime.${DOMAIN})

### Media Services (authentik-media middleware)

- **sabnzbd** - Usenet downloader (sabnzbd.${DOMAIN2})
- **prowlarr** - Indexer manager (prowlarr.${DOMAIN2})
- **autobrr** - IRC announce automation (autobrr.${DOMAIN2})
- **notifiarr** - Notification integration (notifiarr.${DOMAIN2})
- **bazarr** - Subtitle management (bazarr.${DOMAIN2})
- **tautulli** - Plex analytics (tautulli.${DOMAIN2})

### External Services (authentik-dev-file middleware)

External services running on separate servers can be proxied through Traefik using file-based configuration:

- **homebridge** - HomeKit bridge (homebridge.${DOMAIN})
- **homeassistant** - Home automation platform (ha.${DOMAIN})
- **scrypted** - Camera and NVR platform (scrypted.${DOMAIN})
- **zigbee2mqtt** - Zigbee device bridge (z2m.${DOMAIN})

These services are defined in file-based Traefik configuration files and route to `${HOMEAUTO_SERVER}`.
File-based configuration also routes the UniFi gateway `unifi` (`config/traefik/network.yml`) through
`authentik-dev-file`.

### Services Without Authentication

- **nas01**, **nas02** - NAS hosts routed by `config/traefik/synology.yml` - No Authentik middleware
- **plexseerr** - Plex media requests (plexseerr.${DOMAIN2}) - Uses native Seerr authentication (Plex sign-in); no Authentik middleware in `compose.yml`
- **jellyseerr** - Jellyfin media requests (jellyseerr.${DOMAIN2}) - Uses native Seerr authentication (Jellyfin sign-in); no Authentik middleware in `compose.yml`
- **plex** - Media server (plex.${DOMAIN2}) - Uses native Plex authentication
- **plex-music** - Music Plex instance (plex-music.${DOMAIN2}) - Uses native Plex authentication
- **forgejo** - Git forge (git.${DOMAIN}, forgejo.${DOMAIN}) - Uses native Forgejo authentication for web UI, Git HTTP, webhooks, and API tokens. Git SSH is exposed on the tailnet through tsdproxy host `git`, not Traefik.

## Configuration Pattern

Each service integrated with Traefik follows this label pattern:

```yaml
labels:
  # Enable Traefik for this service
  traefik.enable: true

  # Define routing rule (Host-based)
  traefik.http.routers.<service>.rule: Host(`<service>.${DOMAIN}`)

  # Configure HTTPS entrypoint
  traefik.http.routers.<service>.entrypoints: websecure

  # Enable TLS
  traefik.http.routers.<service>.tls: true

  # Use Let's Encrypt for certificate
  traefik.http.routers.<service>.tls.certresolver: letsencrypt

  # Configure TLS domain
  traefik.http.routers.<service>.tls.domains[0].main: <service>.${DOMAIN}

  # Define backend service details
  traefik.http.services.<service>.loadbalancer.server.port: <port>
  traefik.http.services.<service>.loadbalancer.server.scheme: http|https

  # Apply Authentik middleware (optional)
  traefik.http.routers.<service>.middlewares: authentik-dev@docker|authentik-media@docker
```

## Authentik Middleware Configuration

Two separate middleware instances provide authentication for different service groups:

### authentik-dev Middleware

```yaml
traefik.http.middlewares.authentik-dev.forwardauth.address: https://authentik-server:9443/outpost.goauthentik.io/auth/traefik
traefik.http.middlewares.authentik-dev.forwardauth.tls.insecureSkipVerify: true
traefik.http.middlewares.authentik-dev.forwardauth.trustForwardHeader: true
traefik.http.middlewares.authentik-dev.forwardauth.maxResponseBodySize: "1048576"
traefik.http.middlewares.authentik-dev.forwardauth.authResponseHeaders: X-authentik-username,X-authentik-groups,X-authentik-entitlements,X-authentik-email,X-authentik-name,X-authentik-uid,X-authentik-jwt,X-authentik-meta-jwks,X-authentik-meta-outpost,X-authentik-meta-provider,X-authentik-meta-app,X-authentik-meta-version
```

### authentik-media Middleware

```yaml
traefik.http.middlewares.authentik-media.forwardauth.address: https://authentik-media:9443/outpost.goauthentik.io/auth/traefik
traefik.http.middlewares.authentik-media.forwardauth.tls.insecureSkipVerify: true
traefik.http.middlewares.authentik-media.forwardauth.trustForwardHeader: true
traefik.http.middlewares.authentik-media.forwardauth.maxResponseBodySize: "1048576"
traefik.http.middlewares.authentik-media.forwardauth.authResponseHeaders: X-authentik-username,X-authentik-groups,X-authentik-entitlements,X-authentik-email,X-authentik-name,X-authentik-uid,X-authentik-jwt,X-authentik-meta-jwks,X-authentik-meta-outpost,X-authentik-meta-provider,X-authentik-meta-app,X-authentik-meta-version
```

## SSL Certificate Management

Traefik automatically manages SSL certificates using Let's Encrypt:

- **Certificate Resolver**: `letsencrypt`
- **Storage**: `/etc/traefik/acme/acme.json`
- **Domains**: Supports multiple domains via `${DOMAIN}` and `${DOMAIN2}`
- **SANs**: Subject Alternative Names configured for additional domain coverage

## Network Integration

### Tailscale Integration (`traefik-ts` sidecar)

Traefik runs with `network_mode: service:traefik-ts`. The `traefik-ts` Tailscale sidecar joins the
tailnet as the `traefik` node and attaches to the `apps` network with the alias `traefik`, so Traefik
is reachable both from tailnet clients and from containers on `apps` (including `cloudflared` at
`https://traefik:443`).

- **traefik-ts** - Tailscale sidecar; owns the network namespace Traefik listens in
- **traefik** - Reverse proxy; recreate it together with `traefik-ts` (`rfapps` sidecar linking does
  this automatically)

Direct media and photo services are exposed on the tailnet in addition to Traefik host routing:
`plex`, `plex-music`, `jellyfin`, and `immich-server` (`images`) via tsdproxy hosts.

### Docker Network

All services connect to the `apps` custom bridge network, allowing Traefik to route traffic to backend services by container name.

## Implementation Files

- `compose.yml` - Service definitions and Traefik labels
- `${DOCKER_DIR}/traefik/` - Traefik configuration directory
- `${DOCKER_DIR}/traefik/acme/acme.json` - Let's Encrypt certificate storage
- `config/traefik/` - File-based configuration for both Docker and external services
  - Static configuration files for Traefik routing rules
  - Dynamic configuration for services outside the Docker stack

## Environment Variables

Required environment variables in `.env`:

- `DOMAIN` - Primary domain for infrastructure services
- `DOMAIN2` - Secondary domain for media services
- `SAN_DOMAIN` - Subject Alternative Name for primary domain
- `SAN_DOMAIN2` - Subject Alternative Name for secondary domain
- `HOMEAUTO_SERVER` - IP address or hostname of external home automation server

## Security Considerations

1. **TLS Encryption** - All services use HTTPS via Let's Encrypt certificates
2. **Forward Authentication** - Centralized authentication via Authentik
3. **Network Isolation** - Services only accessible through Traefik proxy
4. **Tailscale Access** - Additional network-level security via Tailscale VPN
5. **Middleware Separation** - Different authentication policies for different service categories

## Troubleshooting

### Common Issues

1. **Service not accessible**: Check Traefik logs for routing errors

   ```bash
   docker logs traefik
   ```

2. **Authentication loop**: Verify Authentik outpost is running and configured

   ```bash
   docker logs authentik-server
   docker logs authentik-worker
   ```

3. **Certificate issues**: Check Let's Encrypt rate limits and DNS configuration

   ```bash
   docker exec traefik cat /etc/traefik/acme/acme.json
   ```

### Debug Mode

Enable debug logging in Traefik by adding to command arguments:

```yaml
command:
  - --log.level=DEBUG
```

## External Service Routing

Traefik can route to services running on external servers using file-based configuration providers. This allows centralized access control and SSL termination for services not running in the Docker stack.

### Configuration Structure

External services are defined in file-based Traefik configuration with two components:

1. **Service Routing** - Defines routers and backend services
2. **Middleware** - Defines authentication middleware for file-based configs

### Example: Home Automation Services

The home automation configuration demonstrates routing to services on a separate server:

```yaml
http:
  routers:
    homebridge:
      rule: Host(`homebridge.{{ env "DOMAIN" }}`)
      entryPoints:
        - websecure
      service: homebridge
      middlewares:
        - authentik-dev-file
      tls:
        certResolver: letsencrypt

  services:
    homebridge:
      loadBalancer:
        servers:
          - url: http://{{ env "HOMEAUTO_SERVER" }}:8581
```

This pattern enables:

- Centralized SSL certificate management
- Unified authentication via Authentik
- Single point of access through Tailscale
- Consistent routing rules across all services

## Adding a New Service

To add Traefik routing to a new Docker service:

1. **Add Traefik labels to service definition**:

   ```yaml
   service-name:
     container_name: service-name
     labels:
       traefik.enable: true
       traefik.http.routers.service-name.rule: Host(`service-name.${DOMAIN}`)
       traefik.http.routers.service-name.entrypoints: websecure
       traefik.http.routers.service-name.tls: true
       traefik.http.routers.service-name.tls.certresolver: letsencrypt
       traefik.http.routers.service-name.tls.domains[0].main: service-name.${DOMAIN}
       traefik.http.services.service-name.loadbalancer.server.port: [PORT]
       traefik.http.services.service-name.loadbalancer.server.scheme: http
       traefik.http.routers.service-name.middlewares: authentik-dev@docker
     # ... rest of service configuration
   ```

2. **Choose appropriate middleware**:
   - Use `authentik-dev@docker` for infrastructure services
   - Use `authentik-media@docker` for media services
   - Omit middleware line for services with native authentication (e.g., Plex)

3. **Ensure service is on apps network**:

   ```yaml
   networks:
     apps: {}
   ```

## TCP Routing

Some services use Traefik TCP routers instead of HTTP. Traefik binds TCP entrypoints on the `apps`
network and forwards to backend containers by container name.

### Forgejo Git SSH

Traefik does not expose Forgejo Git SSH. It only routes Forgejo HTTP(S) for the web UI, Git HTTP,
webhooks, and API tokens. Rootless Forgejo listens for Git SSH on container port `2222`, and
`tsdproxy-rfapps` maps tailnet host `git.${TS_DOMAIN}:22` to `forgejo:2222` via TCP proxy labels.

### Authentik PostgreSQL (TLS passthrough)

Authentik database access uses a TLS-aware TCP router on the `postgres-tcp` entrypoint (`:15432`):

```yaml
traefik.tcp.routers.authentik-db.rule: HostSNI(`authentik-db.${DOMAIN}`)
traefik.tcp.routers.authentik-db.entrypoints: postgres-tcp
traefik.tcp.routers.authentik-db.tls: true
traefik.tcp.routers.authentik-db.tls.certresolver: letsencrypt
traefik.tcp.services.authentik-db.loadbalancer.server.port: 5432
```

See [Traefik Setup Guide](../services/traefik-setup.md) for the general TCP label pattern.

## Related Documentation

- [Quick Reference](quick-reference.md) - One-page command reference card
- [Authentik Integration](authentik-integration.md) - SSO and authentication setup
- [Tailscale Integration](tailscale-integration.md) - `traefik-ts` sidecar and tsdproxy hosts
- [Docker Compose Extensions](docker-compose-extensions.md) - Reusable service patterns
- [Sidecar Linking](sidecar-linking.md) - Pairs `traefik` with `traefik-ts` in the rfapps CLI
- [Troubleshooting Guide](../guides/troubleshooting.md) - Common issues and recovery
