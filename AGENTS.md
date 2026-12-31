# system-one

Follow [Hudger's workspace guide](../AGENTS.md) in a Hudger checkout. This is a
library for calling System One decision models, not a service: it has no
product capability of its own, so products define their MCP tools where they use it.

## Boundaries

- `core/` keeps `caps: []`: no host access, so it builds for Workers. It encodes
  requests and checks replies; I/O goes through `system_one.Transport`.
- A failed, refused or malformed reply must never read as an answer. Don't add
  default probabilities.
- Type only what the compatible endpoints share. Vendor extras go through
  `Request.raw`, `Request.field`, `Client.headers` and `Reply.raw`.
- Keys never appear in errors, process arguments, fixtures or logs.

## From this root

Use Blood 0.0.26 and Clang 16+. Run `blood check`, `blood lint` and
`blood test --engine native`. Check the wire shape against current
[TypeSafe](https://docs.typesafe.ai/api), [OpenRouter](https://openrouter.ai/docs/guides/features/decisions-v1)
and [Liquid](https://docs.liquid.ai/api/guides/decisions) docs before changing it.
