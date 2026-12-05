# Traefik Setup Guide

This guide covers the complete setup and configuration of Traefik as the reverse proxy for the
rfmedia-apps platform, including SSL certificate management, routing configuration, and Authentik
middleware integration.

## Prerequisites

Before setting up Traefik, ensure you have:

- Docker and Docker Compose installed
- A domain name with DNS control (Cloudflare recommended)
- Cloudflare API token with DNS edit permissions
- Tailscale account and authentication key
- Basic understanding of reverse proxy concepts

### Required Environment Variables

Add these variables to your `.env.local` file:

```bash
# Domain configuration
DOMAIN=example.com                    # Primary domain for infrastructure
DOMAIN2=media.example.com             # Secondary domain for media services

# Cloudflare configuration
CF_API_EMAIL=your-email@example.com   # Cloudflare account email
CF_DNS_API_TOKEN=your-cloudflare-token # DNS API token with edit permissions

# Tailscale configuration
TS_AUTHKEY=tskey-auth-xxxxx           # Auth key for the traefik-ts sidecar
TS_DOMAIN=your-tailnet.ts.net         # Tailscale MagicDNS domain

# Optional
LOG_LEVEL=INFO                        # Traefik log level (DEBUG, INFO, WARN, ERROR)
HOMEAUTO_SERVER=192.168.1.100         # Home automation server IP (if applicable)
```

## Architecture Overview

Traefik serves as the central reverse proxy. It runs inside the **`traefik-ts`** Tailscale
sidecar's network namespace (`network_mode: service:traefik-ts`), so tailnet clients reach it at the
`traefik` tailnet node and containers on the `apps` network reach it as `traefik` (a network alias on
the sidecar). Public tunnel traffic reaches it through **cloudflared** at `https://traefik:443`.

```mermaid
flowchart TD
    subgraph Tailnet
        Client[External Client]
    end

    subgraph Docker Network
        subgraph TSNS[traefik-ts network namespace]
            Sidecar[traefik-ts Tailscale node]
            Traefik[Traefik Reverse Proxy]
        end
        Auth[Authentik Forward Auth]
        Services[Backend Services]
    end

    Client -->|tailnet host traefik| Sidecar
    Sidecar -->|shared namespace| Traefik
    Traefik -->|Forward Auth| Auth
    Auth -->|Auth Response| Traefik
    Traefik -->|Proxy Request| Services
```

### Components

1. **traefik-ts** - Tailscale sidecar; joins the tailnet as `traefik` and attaches to `apps` with
   the alias `traefik`
2. **traefik** - Main reverse proxy in the sidecar's namespace; handles routing and SSL termination
3. **Authentik middlewares** - Forward authentication for protected services

## Initial Configuration

### Step 1: Create Directory Structure

Create the required directories for Traefik configuration and certificates:

```bash
# Create Traefik configuration directories
mkdir -p ${DOCKER_DIR}/traefik/acme
mkdir -p ${DOCKER_DIR}/traefik/dynamic

# Set proper permissions for ACME storage
touch ${DOCKER_DIR}/traefik/acme/acme.json
chmod 600 ${DOCKER_DIR}/traefik/acme/acme.json
```

Set `TS_AUTHKEY` for the `traefik-ts` sidecar. Its node state lives in `${DOCKER_DIR}/traefik-ts`.
See [Tailscale Integration](../features/tailscale-integration.md).

### Step 2: Verify Compose Configuration

Traefik and its Tailscale sidecar are defined in `compose.yml` (abridged):

```yaml
traefik-ts:
  hostname: traefik-ts
  container_name: traefik-ts
  networks:
    apps:
      aliases:
        - traefik
  devices:
    - /dev/net/tun:/dev/net/tun
  cap_add:
    - net_admin
  environment:
    TS_AUTHKEY: ${TS_AUTHKEY}
    TS_STATE_DIR: /var/lib/tailscale
    TS_HOSTNAME: traefik
  volumes:
    - ${DOCKER_DIR}/traefik-ts:/var/lib/tailscale
  image: tailscale/tailscale:latest

traefik:
  <<: *service-base
  container_name: traefik
  network_mode: service:traefik-ts
  logging: *logging-default
  labels:
    traefik.enable: true
    # ... Traefik routing labels ...
  depends_on:
    - traefik-ts
  environment:
    <<: *common-env
    CF_DNS_API_TOKEN: ${CF_DNS_API_TOKEN}
    DOMAIN: ${DOMAIN}
    DOMAIN2: ${DOMAIN2}
  command:
    - --log
    - --log.level=${LOG_LEVEL:-INFO}
    - --providers.docker
    - --entrypoints.websecure.address=:443
    # ... additional Traefik flags ...
  volumes:
    - /var/run/docker.sock:/var/run/docker.sock:ro
    - ${DOCKER_DIR}/traefik:/etc/traefik
  image: traefik:v3
```

## SSL Certificate Setup with Let's Encrypt

Traefik automatically manages SSL certificates using Let's Encrypt with Cloudflare DNS challenge.

### How It Works

1. Traefik requests a certificate from Let's Encrypt
2. Let's Encrypt issues a DNS challenge
3. Traefik uses the Cloudflare API to create a TXT record
4. Let's Encrypt verifies the record and issues the certificate
5. Traefik stores the certificate in `acme.json`

### Cloudflare API Token Setup

Create a Cloudflare API token with these permissions:

1. Log in to Cloudflare dashboard
2. Go to **My Profile** > **API Tokens**
3. Click **Create Token**
4. Use the **Edit zone DNS** template
5. Configure permissions:
   - **Zone - DNS - Edit** (for your domains)
   - **Zone - Zone - Read** (for your domains)
6. Copy the token to `CF_DNS_API_TOKEN` in your `.env.local`

### Certificate Storage

Certificates are stored in `${DOCKER_DIR}/traefik/acme/acme.json`. This file:

- Must have `600` permissions (read/write for owner only)
- Should be backed up regularly
- Contains private keys - keep it secure

### Testing with Staging Server

For initial setup, use the Let's Encrypt staging server to avoid rate limits:

```yaml
# Uncomment this line in compose.yml to use staging
- --certificatesresolvers.letsencrypt.acme.caserver=https://acme-staging-v02.api.letsencrypt.org/directory
```

Once certificates work correctly, remove this line and recreate Traefik to get production
certificates.

## Adding New Services to Traefik Routing

To add a new service to Traefik, add Docker labels to the service definition in `compose.yml`.

### Standard Service Pattern

```yaml
new-service:
  <<: *service-base
  container_name: new-service
  hostname: new-service
  networks:
    apps: {}
  labels:
    # Enable Traefik for this service
    traefik.enable: true

    # Define routing rule (Host-based)
    traefik.http.routers.new-service.rule: Host(`new-service.${DOMAIN}`)

    # Configure HTTPS entrypoint
    traefik.http.routers.new-service.entrypoints: websecure

    # Enable TLS with Let's Encrypt
    traefik.http.routers.new-service.tls: true
    traefik.http.routers.new-service.tls.certresolver: letsencrypt
    traefik.http.routers.new-service.tls.domains[0].main: new-service.${DOMAIN}

    # Define backend service
    traefik.http.services.new-service.loadbalancer.server.port: 8080
    traefik.http.services.new-service.loadbalancer.server.scheme: http

    # Apply authentication middleware
    traefik.http.routers.new-service.middlewares: authentik-dev@docker
  # ... rest of service configuration
```

### Service on the apps Network (Standard Pattern)

New services use the `apps` network directly; Traefik reaches them there by hostname. Traefik
itself is the only service that uses `network_mode: service:` (through `traefik-ts`). For direct
tailnet exposure of a new service, prefer tsdproxy labels (`<<: *tsdproxy-rfapps`) or Docktail
labels over adding another sidecar. See
[Tailscale Integration](../features/tailscale-integration.md).

```yaml
new-service:
  <<: *service-base
  container_name: new-service
  hostname: new-service
  networks:
    apps: {}
  labels:
    traefik.enable: true
    traefik.http.routers.new-service.rule: Host(`new-service.${DOMAIN}`)
    traefik.http.routers.new-service.entrypoints: websecure
    traefik.http.routers.new-service.tls: true
    traefik.http.routers.new-service.tls.certresolver: letsencrypt
    traefik.http.routers.new-service.tls.domains[0].main: new-service.${DOMAIN}
    traefik.http.services.new-service.loadbalancer.server.port: 8080
    traefik.http.services.new-service.loadbalancer.server.scheme: http
    traefik.http.routers.new-service.middlewares: authentik-dev@docker
```

### Choosing the Right Middleware

| Middleware               | Use Case                         | Domain       |
| ------------------------ | -------------------------------- | ------------ |
| `authentik-dev@docker`   | Infrastructure services          | `${DOMAIN}`  |
| `authentik-media@docker` | Media management services        | `${DOMAIN2}` |
| (none)                   | Services with native auth (Plex) | `${DOMAIN2}` |

### TCP Routing for Non-HTTP Services

For services requiring TCP routing (databases, SSH):

```yaml
labels:
  traefik.enable: true
  # TCP router configuration
  traefik.tcp.routers.service-name.rule: HostSNI(`service.${DOMAIN}`)
  traefik.tcp.routers.service-name.entrypoints: custom-tcp-port
  traefik.tcp.routers.service-name.tls: true
  traefik.tcp.routers.service-name.tls.certresolver: letsencrypt
  traefik.tcp.services.service-name.loadbalancer.server.port: 5432
```

Define the entrypoint in Traefik's command section:

```yaml
- --entrypoints.custom-tcp-port.address=:15432
```

## Authentik Middleware Integration

Traefik uses Authentik for forward authentication via middleware.

### Middleware Configuration

Two middlewares are defined in the `authentik-server` container labels:

**authentik-dev (Infrastructure):**

```yaml
traefik.http.middlewares.authentik-dev.forwardauth.address: https://authentik-server:9443/outpost.goauthentik.io/auth/traefik
traefik.http.middlewares.authentik-dev.forwardauth.tls.insecureSkipVerify: true
traefik.http.middlewares.authentik-dev.forwardauth.trustForwardHeader: true
traefik.http.middlewares.authentik-dev.forwardauth.maxResponseBodySize: "1048576"
traefik.http.middlewares.authentik-dev.forwardauth.authResponseHeaders: X-authentik-username,X-authentik-groups,X-authentik-entitlements,X-authentik-email,X-authentik-name,X-authentik-uid,X-authentik-jwt,X-authentik-meta-jwks,X-authentik-meta-outpost,X-authentik-meta-provider,X-authentik-meta-app,X-authentik-meta-version
```

**authentik-media (Media Services):**

```yaml
traefik.http.middlewares.authentik-media.forwardauth.address: https://authentik-media:9443/outpost.goauthentik.io/auth/traefik
traefik.http.middlewares.authentik-media.forwardauth.tls.insecureSkipVerify: true
traefik.http.middlewares.authentik-media.forwardauth.trustForwardHeader: true
traefik.http.middlewares.authentik-media.forwardauth.maxResponseBodySize: "1048576"
traefik.http.middlewares.authentik-media.forwardauth.authResponseHeaders: X-authentik-username,X-authentik-groups,X-authentik-entitlements,X-authentik-email,X-authentik-name,X-authentik-uid,X-authentik-jwt,X-authentik-meta-jwks,X-authentik-meta-outpost,X-authentik-meta-provider,X-authentik-meta-app,X-authentik-meta-version
```

### Authentication Flow

```mermaid
sequenceDiagram
    participant User
    participant Traefik
    participant Authentik
    participant Service

    User->>Traefik: Request to service.domain.com
    Traefik->>Authentik: Forward auth request

    alt No valid session
        Authentik->>Traefik: 401 Unauthorized
        Traefik->>User: Redirect to Authentik login
        User->>Authentik: Enter credentials
        Authentik->>User: Set session cookie
        User->>Traefik: Retry with cookie
    end

    Authentik->>Traefik: 200 OK + user headers
    Traefik->>Service: Forward request + auth headers
    Service->>Traefik: Response
    Traefik->>User: Response
```

## Common Configuration Scenarios

### Scenario 1: HTTPS Backend Service

For services that only expose HTTPS (like Uptime Kuma):

```yaml
labels:
  traefik.http.services.uptime-kuma.loadbalancer.server.port: 3001
  traefik.http.services.uptime-kuma.loadbalancer.server.scheme: https
```

### Scenario 2: Multiple Domains for Same Service

```yaml
labels:
  traefik.http.routers.service.rule: Host(`service.${DOMAIN}`) || Host(`alt-name.${DOMAIN}`)
  traefik.http.routers.service.tls.domains[0].main: service.${DOMAIN}
  traefik.http.routers.service.tls.domains[1].main: alt-name.${DOMAIN}
```

### Scenario 3: Path-Based Routing

```yaml
labels:
  traefik.http.routers.api.rule: Host(`example.com`) && PathPrefix(`/api`)
  traefik.http.routers.api.middlewares: stripprefix@docker
  traefik.http.middlewares.stripprefix.stripprefix.prefixes: /api
```

### Scenario 4: External Service Routing

For services running outside Docker, use file-based configuration:

```yaml
# config/traefik/external-service.yml
http:
  routers:
    external-service:
      rule: Host(`external.{{ env "DOMAIN" }}`)
      entryPoints:
        - websecure
      service: external-service
      middlewares:
        - authentik-dev-file
      tls:
        certResolver: letsencrypt

  services:
    external-service:
      loadBalancer:
        servers:
          - url: http://192.168.1.100:8080
```

## Deployment and Verification

### Deploy Traefik

```bash
# Deploy core ingress (sidecar linking adds traefik-ts automatically)
rfapps deploy -s traefik --yes

# With secrets injection (1Password CLI)
rfapps deploy -s traefik --use-op .env.local --yes

# Or using Docker Compose directly
docker compose up -d traefik-ts traefik
```

### Verify Deployment

1. **Check container status:**

   ```bash
   # Using rfapps CLI
   rfapps status -s traefik

   # With health check details
   rfapps status -s traefik --health

   # Or using Docker Compose
   docker compose ps | grep traefik
   ```

2. **Verify the `traefik-ts` sidecar and tailnet node:**

   ```bash
   rfapps status -s traefik-ts --health
   docker exec traefik-ts tailscale status
   ```

3. **Check Traefik logs:**

   ```bash
   docker compose logs -f traefik
   ```

4. **Access Traefik dashboard:**

   Open `https://traefik.${DOMAIN}` in your browser (requires Authentik authentication).

## Troubleshooting

### Certificate Not Issuing

**Symptoms:** Browser shows SSL certificate error, service uses self-signed certificate.

**Diagnostic steps:**

```bash
# Check Traefik logs for ACME errors
docker compose logs traefik | grep -i acme

# View current certificates
docker exec traefik cat /etc/traefik/acme/acme.json | jq '.letsencrypt.Certificates'

# Verify DNS propagation
dig +short TXT _acme-challenge.service.${DOMAIN}
```

**Common causes:**

1. **Invalid Cloudflare token** - Regenerate token with correct permissions
2. **DNS propagation delay** - Increase `delaybeforecheck` value
3. **Rate limiting** - Wait 1 hour and retry (use staging server for testing)

### Service Not Accessible

**Symptoms:** 404 Not Found or 502 Bad Gateway errors.

**Diagnostic steps:**

```bash
# Check if service has Traefik labels
docker inspect [service_name] | jq '.[0].Config.Labels' | grep traefik

# Verify service is on correct network
docker network inspect apps | jq '.[0].Containers'

# Check Traefik can reach service
docker exec traefik ping -c 1 [service_hostname]
```

**Common causes:**

1. **Service not on `apps` network** - Add `networks: apps: {}` to service
2. **Wrong port number** - Verify port matches service's exposed port
3. **Service not running** - Check service container status

### Authentication Loop

**Symptoms:** Redirected to login page repeatedly after successful login.

**Diagnostic steps:**

```bash
# Check Authentik server health
docker compose logs authentik-server | tail -50

# Verify middleware address resolution
docker exec traefik ping -c 1 authentik-server
```

**Common causes:**

1. **Authentik outpost not configured** - Create outpost in Authentik admin
2. **Cookie domain mismatch** - Check Authentik cookie domain settings
3. **Browser blocking cookies** - Check browser privacy settings

### Tailnet Access Not Working

**Symptoms:** Service not accessible via Tailscale hostname.

**Diagnostic steps:**

```bash
# Check the traefik-ts sidecar and its tailnet node
docker compose logs traefik-ts --tail 50
docker exec traefik-ts tailscale status

# Confirm Traefik is listening inside the shared namespace
docker exec traefik wget --no-verbose --tries=1 --spider https://localhost:443
```

**Common causes:**

1. **Sidecar unhealthy or logged out** - Check `traefik-ts` health and logs; an expired or
   missing `TS_AUTHKEY` with no saved state in `${DOCKER_DIR}/traefik-ts` cannot join the tailnet
2. **Stale network namespace** - `traefik-ts` was recreated without `traefik`; run
   `rfapps rebuild -s traefik --yes` to recreate the pair
3. **ACL tags not approved** - Ensure the auth key may apply `tag:docker` and `tag:network`
   (`TS_EXTRA_ARGS` in `compose.yml`)
4. **Sidecar linking bypassed** - `--no-sidecars` or a plain `docker compose up -d traefik-ts`
   skips the pair; recreate both containers

### Debug Mode

Enable debug logging for detailed troubleshooting:

```bash
# Set debug log level
export LOG_LEVEL=DEBUG

# Restart Traefik
rfapps rebuild -s traefik --yes
```

## Related Documentation

- [Authentik Setup Guide](authentik-setup.md)
- [Tailscale Integration](../features/tailscale-integration.md)
- [Environment Variables Reference](../reference/environment-variables.md)
- [Troubleshooting Guide](../guides/troubleshooting.md)

## External References

- [Traefik Documentation](https://doc.traefik.io/traefik/)
- [Let's Encrypt Documentation](https://letsencrypt.org/docs/)
- [Cloudflare API Documentation](https://developers.cloudflare.com/api/)
- [Tailscale Serve Documentation](https://tailscale.com/kb/1242/tailscale-serve)
