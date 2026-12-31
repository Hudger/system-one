# System One API guide

[Quick start](../README.md#run-the-example) · [Questions](#questions) · [Images](#images) · [Failures](#failures) · [Transport](#your-own-http) · [Provider checks](#status)

## Endpoints

| Client | URL | Model examples |
| --- | --- | --- |
| `Client.typesafe(key, model)` | `https://api.typesafe.ai/v1/systemone` | `jev-1.14.0`, `jev-latest` |
| `Client.openrouter(key, model)` | `https://openrouter.ai/api/v1/decisions` | `liquid/d1.3`, `typesafe/jev-1.16` |
| `Client.liquid(key, model)` | `https://api.liquid.ai/decisions/v1/systemone` | `d1.3`, `d1.3-ultra` |
| `system_one.Client { url, model }` | yours, the complete URL | yours |

A client also has `key`, `headers` (a name there replaces the default),
`timeout_ms` (10 s per attempt; at least 1 s in effect), `attempts` (3) and `allow_http`. URLs must be
HTTPS, or HTTP to loopback, unless `allow_http` is set for a private server you
trust.

`system_one.native.client_from_env()?` reads `SYSTEM_ONE_URL`,
`SYSTEM_ONE_MODEL`, and optionally `SYSTEM_ONE_KEY` and
`SYSTEM_ONE_TIMEOUT_MS`.

## Questions

| Builder | Asks | Reader |
| --- | --- | --- |
| `.noul(name, instructions, yes: "..", no: "..")` | Is this true? Criteria are optional. | `reply.noul(name)?` → `f64` |
| `.choice(name, instructions, [(label, description)])` | Which one? | `reply.choice(name)?` → `Choice` |
| `.score(name, instructions, levels)` | Where on this scale? | `reply.score(name)?` → `Score` |
| `.box(name, instructions)` | Where in the image? | `reply.box(name)?` → `Option<Area>` |
| `.raw(name, json)` | Anything else the endpoint offers | `reply.raw(name)?` → JSON |

Every question in a request runs in one call over the same state: text, or any
value with `@derive(std.Json)`. Keep it to what the questions read. A reply also
carries `model`, `id`, `usage` (with `cost` where the endpoint reports it) and
the raw `body`.

For a client such as `let jev = system_one.Client.typesafe(key, "jev-1.14.0")`, ask one question with `jev.noul(state, instructions)?`,
`jev.choice(state, instructions, options)?` and
`jev.score(state, instructions, levels)?`.

## Images

```blood
let state: Vec<str> = ["photo"]
let request = system_one.Request.new(state)
    .noul("visible", "Does the image show a green plant?")
    .box("where", "Locate the green plant.")
    .image("photo", .Png, bytes)
```

`.image` sends the `assets` shape that TypeSafe and OpenRouter read, and adds
TypeSafe's opt-in header. The image goes where its name is. Make it its own item
of a list, as above: on 2026-12-30, Liquid through OpenRouter refused the name
inside a sentence, and scored a plainly visible shape at 0.14 when the name was
the whole state.

Ask a `noul` about presence alongside any `box`: Jev returns a box even for
something that isn't there. OpenRouter doesn't offer `box` on the Liquid models.
For an endpoint with another image shape, such as Liquid's own `images` array,
use `.field`.

## Endpoint options

```blood
jev.headers = [system_one.Header { name: "X-Title", value: "Hudger" }]

let request = system_one.Request.new("...")
    .noul("spam", "Is this spam?")
    .field("provider", r#"{"only":["TypeSafe"]}"#)    // any top-level field
```

## Failures

Nothing that goes wrong turns into an answer. Every failure is a
`system_one.Error`, and `"$e"` explains it:

| Variant | Meaning |
| --- | --- |
| `Invalid` | The client or request can't be sent. Nothing left the process. |
| `Transport`, `Timeout` | No response. A timed-out call may still be billed. |
| `Status` | Non-2xx, with the endpoint's message and `retry_after_ms`. |
| `BadReply` | The response doesn't fit the questions, such as a probability of 1.5. |
| `Unanswered` | This one question is `Missing`, `Refused` or read as the `WrongType`. |

`decide` retries 429, 502, 503 and 529 with backoff. A numeric `Retry-After` of
at most 10 seconds is honored. A longer delay, an HTTP date or an unreadable
value stops retries and returns the status. A timeout is never retried. Endpoint
error text has control characters replaced, and `decide` removes your key from
it.

## Your own HTTP

`decide` needs a `system_one.Transport`, the one thing that touches the network.
`system_one.native.Curl` is one; tests and other hosts can write their own.

The core package has no host access, so it also builds for WebAssembly. A host
that can't block on a request, such as a Cloudflare Worker, skips `Transport`:

```blood
let call = client.prepare(request)?   // url, headers, body, timeout_ms
// send it however the host does
let reply = request.parse(system_one.Response { status, body })?
```

`Call` contains your key. Don't log it or send it to a browser.

The curl transport passes the key to curl on stdin, never through process
arguments or files. The request body goes in a private (0600) temporary file
that is removed after the call; this keeps large bodies clear of curl's
configuration line limit on curl 7.83 to 8.1. It ignores proxy settings and
`.curlrc`, follows no redirects, and carries at most 8 MiB each way.

## Status

Run live on 2026-12-30 with synthetic text and a drawn test image:

| Route | Text | Image presence | Box |
| --- | --- | --- | --- |
| TypeSafe `jev-latest` (1.14.0) | yes | yes | yes |
| OpenRouter `typesafe/jev-1.16` | yes | yes | yes |
| OpenRouter `liquid/d1.3`, `d1.3-ultra` | yes | yes | not offered |

Liquid's own API is built from its documentation and has not been run.
