# Genecist dev server

A runner and backend for the frontend dev and testers to play against: BGaming's dev runner
(`runner_cli`) in front of this repo's backend, the same arrangement as BGaming's platform. It's
our own infrastructure, never seen by BGaming; their images are built and pushed per
`publish/README.md`.

```
Frontend  <-->  runner_cli  <-->  our backend (project/backend)
                (/api, sessions, balances, RNG, admin UI)
```

The frontend talks only to the runner, at `/api` on its own domain. The runner calls the
backend, and the backend calls the runner's bundled RNG service. The backend runs with
`ENABLE_GOD_MODE=1`, so the runner's god mode and the cheat presets work.

## The stack (`docker-compose.yml`)

| Service | Built from | Ports (host, 127.0.0.1 only) |
|---|---|---|
| `runner` | `runner.Dockerfile`: `docs/runner_cli-x86_64-unknown-linux-gnu` (the 15 October build, sha256 `214b0d9e…`) + `runner-config.yml` | `8111` → game API (4001), `8112` → admin UI (4000) |
| `backend` | `project/backend/Dockerfile` | none: it shares the runner's network namespace and listens on 4051 there |

Ports are Genecist's slot in bgaming-platform's `docs/demo-hosting.md`; set the `API_PORT` and
`ADMIN_PORT` stack variables to change them. Nothing is published on 0.0.0.0, so only a
reverse proxy on the host and SSH tunnels reach the stack. `pull_policy: build` makes every
`up` (and every Dockhand redeploy) rebuild from the current commit. There are no bind mounts.

## Deploying on a server with Dockhand and NPMplus

The server setup (Docker, ufw, NPMplus, Dockhand, a read-only GitHub credential) is in
bgaming-platform's `docs/demo-hosting.md`. Then:

1. **Game stack.** In Dockhand, a Git stack on this repo, branch `main`, compose path
   `deploy/docker-compose.yml`. Deploy, then check on the server:
   ```sh
   curl -s http://127.0.0.1:8111/api -H 'content-type: application/json' \
     -d '{"jsonrpc":"2.0","id":1,"method":"init","params":{"token":"7231383e4f10df311df04a27895a4aac"}}'
   ```
   Expect a `result` with the balance, the four feature keys in `config.purchased_features`,
   and `resp: {"math_version": ...}`.
2. **Frontend stack.** A Git stack on the frontend repo, built from its `Dockerfile`, serving
   on 127.0.0.1:8110. It needs a compose file in that repo (bgaming-platform's
   `templates/frontend/deploy/compose.yaml`, stack variable `WEB_PORT=8110`).
3. **NPMplus proxy host** for the domain: `/` → `http://127.0.0.1:8110` (frontend),
   custom location `/api` → `http://127.0.0.1:8111` (runner), with the path kept.
4. Open `https://<domain>/?token=<session token>`.

Without Dockhand, the same stack runs by hand from the repo root:
`docker compose -f deploy/docker-compose.yml up -d --build`.

## Sessions

Sessions live in `runner-config.yml`; each key is a session token (open the game with
`?token=<key>`), with its own balance, bets, enabled features and RTP. Give each tester their
own: two people on one session share a balance and fight over `state_lock`. Session state is in
memory and resets when the runner restarts. A config change takes effect on the next redeploy.

The config also sets `proxy_init: true`, so the runner sends the backend's `math_version` to the
frontend on `init`. On BGaming's environments that's off until BGaming turns it on.

## Admin UI

The runner's admin page (sessions, god mode, freebets) is on 8112, localhost only. From your
machine:

```sh
ssh -L 8112:127.0.0.1:8112 <user>@<server>
# then open http://localhost:8112
```

## Updating

Push to `main`, then **Redeploy** the stack in Dockhand (or `git pull` and the `up` command
above). Both images rebuild; unchanged layers come from the cache.

## The old server (genecist.nicrancourt.ca)

It ran an earlier version of this stack with host networking, its runner on host ports
4000-4002 behind plain nginx (`nginx-runner.conf.example`). Redeploying it from this version
moves the API to 127.0.0.1:8111, so point nginx's `proxy_pass` there, or set `API_PORT=4001`
and `ADMIN_PORT=4000` to keep the old ports.
