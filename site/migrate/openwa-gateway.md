# Migrate from OpenWA (HTTP gateway)

**Support level: T3 — Operations guide + interop route.**

[OpenWA](https://open-wa.org) is an HTTP API gateway that fronts multiple
WhatsApp engines. Its documentation is engineering-oriented: Docker deployment,
TLS, API keys, health checks and troubleshooting.

`whatsapp-web-next` is a Node.js **library**, not an HTTP gateway. There is no
in-process compatibility between a gateway product and an embedded library.

## Who this is for

Operators and teams running OpenWA who want to understand how their deployment
concerns map to owning a `whatsapp-web-next` service, or who want to keep an
HTTP surface in front of it.

## Architecture comparison

| Concern                       | OpenWA (gateway)              | whatsapp-web-next (library)                                   |
| ----------------------------- | ----------------------------- | ------------------------------------------------------------- |
| Shape                         | HTTP API server, multi-engine | Node.js library embedded in your app                          |
| Callers                       | Any HTTP client               | Your Node.js code                                             |
| Auth between app and WhatsApp | API key on the gateway        | Your app owns the session; auth strategies for WhatsApp       |
| Deployment unit               | Container / service           | Your Node.js service or worker                                |
| Health endpoint               | Built in (gateway)            | You expose readiness from `ready`/state events or diagnostics |
| TLS termination               | At the gateway/proxy          | At your app/proxy if you expose HTTP                          |
| Multi-session                 | Gateway-managed               | One `Client` (browser) per session                            |

## Operations checklist (when you own the service)

- **Process:** Node.js ≥ 22.22.1, one browser process per `Client`.
- **Deployment:** container with a writable session directory (`LocalAuth`) or a
  remote store (`RemoteAuth`).
- **TLS / API keys:** only needed if you wrap the library in your own HTTP
  service; `whatsapp-web-next` itself exposes no network port.
- **Health checks:** treat `ready` as readiness, `disconnected`/`change_state`
  as liveness signals; never log QR payloads or session files.
- **Browser:** ensure Chrome arrives with the image (or set `executablePath` /
  allow browser recovery to find a system Chrome, Chromium, Edge or Brave).
- **Troubleshooting:** see [Troubleshooting](/ops/troubleshooting).

## Interop route

An optional OpenWA/open-wa-shaped HTTP gateway backed by `whatsapp-web-next`
is a later-phase design item. It is **not shipped**; until then, teams that must
keep an HTTP contract need to wrap the library themselves.

## Limitations and non-goals

- No multi-engine support.
- No built-in HTTP server, API keys, TLS or health endpoints.
- OpenWA is licensed under **MIT**. This guide is documentation-only; do not
  copy its code without a licence review.

## Verification checklist

- [ ] Your gateway callers are either rewritten as Node.js calls or you have a
      thin HTTP wrapper in front of `Client`.
- [ ] Session volume is one browser per client and fits your container memory.
- [ ] Readiness/liveness checks use client events, not HTTP gateway endpoints.
- [ ] Logs never contain QR payloads, tokens, phone numbers or session files.

## Upstream documentation

- OpenWA site: <https://open-wa.org>
- OpenWA repository: <https://github.com/rmyndharis/OpenWA>
