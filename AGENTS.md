# system-one

In a Hudger workspace, also follow the parent `AGENTS.md`. This is a
library for calling System One decision models, not a service: it has no
product capability of its own, so products define their MCP tools where they use it.

## Boundaries

- `core/` keeps `caps: []`: no host access, so it builds for Workers. It encodes
  requests and checks replies; I/O goes through `system_one.Transport`.
- A failed, refused or malformed reply must never read as an answer. Don't add
  default probabilities.
- Type only what the compatible endpoints share. Vendor extras go through
  `Request.raw`, `Request.field`, `Client.headers` and `Reply.raw`.
- Real keys never appear in errors, process arguments, fixtures or logs.
- `native/` is the only transport here. It gives curl the key on stdin, sends
  the body through a private temporary file, clears the environment, and follows
  no proxy or redirect. Keep it that way. The body file keeps request lines under
  curl 7.83 to 8.1's 100 KiB config line limit; don't inline it.

## From this root

Use Blood 0.0.26, Clang 16+, curl 7.83+ and Node 24+. Run `blood check`,
`blood lint` and `blood test --engine native`. Then rebuild with
`mkdir -p target && blood build example.main --dev -o target/demo` before
`node --test tests/curl.test.mjs`, which tests the binary on disk.

Wire or image handling changes also need a live run of the [demo](README.md#run-the-example). Unit
tests can't catch an endpoint that silently ignores an image.

Check the wire shape against current
[TypeSafe](https://docs.typesafe.ai/api), [OpenRouter](https://openrouter.ai/docs/guides/features/decisions-v1)
and [Liquid](https://docs.liquid.ai/api/guides/decisions) docs before changing it.
