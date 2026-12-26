# Nextcloud Setup Guide

Nextcloud provides file sync and share at `https://cloud.${DOMAIN}`, backed by PostgreSQL.

## Overview

| Service              | Purpose                   | Storage                                                     |
| -------------------- | ------------------------- | ----------------------------------------------------------- |
| `nextcloud`          | Web app (Apache)          | `${DOCKER_DIR}/nextcloud`, files in `${DATA_DIR}/nextcloud` |
| `nextcloud-cron`     | Background jobs           | Same mounts as `nextcloud`                                  |
| `nextcloud-postgres` | PostgreSQL 17             | `${DOCKER_DATA_DIR}/nextcloud-postgres`                     |
| `nextcloud-redis`    | Sessions and file locking | None                                                        |
| `t3-oauth`           | T3 Code OAuth client file | None                                                        |

- **Routing:** Traefik only. There is no Cloudflare Tunnel entry, so the host is private.
- **Authentication:** no Authentik forward-auth middleware. Desktop, mobile, and DAV clients cannot
  follow a forward-auth redirect. Nextcloud logs in through Authentik with OIDC instead.
- **File ownership:** the official image runs its workers as `www-data` (UID 33), not `PUID`.

## Setup

1. Set the `NEXTCLOUD_*` variables (see
   [Environment Variables](../reference/environment-variables.md#nextcloud)).
2. In Authentik, create an OAuth2/OpenID provider and an application with the slug `nextcloud-sso`.
   Use the redirect URI `https://cloud.${DOMAIN}/apps/user_oidc/code`.
3. In Authentik, create a scope mapping with the scope name `nextcloud` and attach it to the
   provider. If you use another scope name, change `NEXTCLOUD_OIDC_SCOPE` to match. Login needs the
   `user_id` claim.

   ```python
   return {
       "name": request.user.name,
       "groups": ["admin"] if request.user.is_superuser else [],
       "quota": request.user.group_attributes().get("nextcloud_quota", None),
       "user_id": str(request.user.uuid),
   }
   ```

4. Deploy:

   ```bash
   scripts/with-secrets.sh -- rfapps deploy -g cloud-stack --yes
   ```

On every start, `config/nextcloud/hooks/before-starting/10-configure.sh` installs the `user_oidc`
app and applies the OIDC provider from the environment. To rotate the client secret, update it in
1Password and redeploy with maintenance mode off. The hook skips the update in maintenance mode, and
turning that mode off does not rerun it, so restart Nextcloud afterwards.

### Account Mapping

- Accounts are keyed on `user_id`, the immutable Authentik user UUID in the mapping above. Do not
  switch it to a username or email if Authentik users can change their own.
- Only the `admin` group is synced. The scope mapping decides who receives it.

### Private Authentik Addresses

Nextcloud refuses to call hosts that resolve to private or tailnet addresses, and Authentik does.
Without an exemption, OIDC login fails with a 404 and `violates local access rules` in the log.

The startup hook therefore sets `allow_local_remote_servers`, which is server-wide. Any Nextcloud
feature that fetches a user-supplied URL can reach the `apps` network, LAN, and tailnet, so only
give accounts to people you trust.

`user_oidc` releases after 8.13.0 should support `user_oidc httpclient.allowlocal`, which exempts
only calls to the identity provider. When one is installed, set that key in the hook instead and
set `allow_local_remote_servers` to `false`.

### T3 Code Sign-In for the MCP App

The MCP for Cloud app (`mcp`) revokes every login of a self-hosted client when one of its redirect
URIs is removed, and it matches the port exactly. T3 Code uses a random port for each sign-in, so do
not register it as a self-hosted client.

The `t3-oauth` service publishes a client document at `https://t3-oauth.${DOMAIN}/client.json`
instead. The app ignores the loopback port for clients identified this way.

1. In **Administration settings > MCP for Cloud > OAuth clients**, add `t3-oauth.${DOMAIN}` to
   **Allowed client hosts** and keep the existing hosts. Removing it later revokes these logins.
2. In T3 Code, set the client ID of the Nextcloud MCP server to the document URL, with no secret.

Nextcloud fetches the document from a private address, so new sign-ins need
`allow_local_remote_servers`.

### Turning OIDC Off

Clearing `NEXTCLOUD_OIDC_CLIENT_ID` only stops the hook from updating the provider. To turn OIDC
off, clear it, redeploy, and then run:

```bash
docker exec -u www-data nextcloud php occ app:disable user_oidc
docker exec -u www-data nextcloud php occ config:system:set allow_local_remote_servers --type=boolean --value=false
```

## Server-Side Encryption

Encryption is optional and is not set by the startup hook. Use master-key mode with OIDC. Per-user
keys are derived from the login password, which Nextcloud never receives from Authentik.

```bash
docker exec -u www-data nextcloud php occ app:enable encryption
docker exec -u www-data nextcloud php occ config:app:set encryption useMasterKey --type=boolean --value=true
docker exec -u www-data nextcloud php occ encryption:enable
docker exec -u www-data nextcloud php occ encryption:status
```

- **Scope:** only file contents written after enabling are encrypted, not file names or the database.
  `occ encryption:encrypt-all` converts existing files. Back up first and keep users out while it
  runs.
- **Keys:** decryption needs both `${DATA_DIR}/nextcloud/files_encryption` and the `secret` value in
  `${DOCKER_DIR}/nextcloud/config/config.php`. Losing either one makes encrypted files
  unrecoverable, so back up both.
- **Protection:** the keys live on this server, so this protects files read from the data disk
  without `config.php`. It does not protect against someone with access to the server.
- **Turning it off:** run `occ encryption:decrypt-all`. Do not just disable the `encryption` app,
  because encrypted files then become unreadable.

## Operations

```bash
docker exec -u www-data nextcloud php occ status
docker exec -u www-data nextcloud php occ setupchecks
docker exec -u www-data nextcloud php occ user_oidc:provider authentik
```

- **Local admin:** sign in at `https://cloud.${DOMAIN}/login?direct=1` if OIDC is unavailable.
- **Upgrades:** change `NEXTCLOUD_TAG` by one major version at a time. Back up the database first.
- **Backups:** see [Backup and Restore](../guides/backup-restore.md).
