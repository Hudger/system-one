<!-- readme:header:start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/Hudger/system-one/raw/HEAD/docs/readme/system-one-dark.webp">
  <img src="https://github.com/Hudger/system-one/raw/HEAD/docs/readme/system-one-light.webp" alt="System One: Typed probabilities from decision models." width="1280">
</picture>
<!-- readme:header:end -->

# system-one

Call [System One models](https://docs.typesafe.ai/concepts/system-one) such as Jev
and Liquid d1.3 from [Blood](https://github.com/anomalyco/blood). A System One
model reads some state and answers typed questions with probabilities. It writes
no text: your code decides what to do with the numbers.

```blood
let jev = system_one.Client.typesafe(key, "jev-1.14.0")

let request = system_one.Request.new("I was charged twice. Please refund the extra charge.")
    .noul("refund", "Is the customer asking for a refund?")
    .choice("team", "Which team should handle this?", [
        ("billing", "Charges, refunds and invoices"),
        ("technical", "Bugs and outages"),
    ])
    .score("urgency", "How urgent is this?", ["Can wait", "This week", "Today"])

let reply = jev.decide(request)?
let refund = reply.noul("refund")?     // probability of yes, 0 to 1
let team = reply.choice("team")?       // team.choice, team.probability("billing")
let urgency = reply.score("urgency")?  // urgency.score, between 0 and 2 here
```

`decide` needs a `system_one.Transport`, the one thing that touches the network.

## Endpoints

Any server that accepts this request shape works. Give the complete URL.

| Client | URL | Model examples |
| --- | --- | --- |
| `Client.typesafe(key, model)` | `https://api.typesafe.ai/v1/systemone` | `jev-1.14.0`, `jev-latest` |
| `Client.openrouter(key, model)` | `https://openrouter.ai/api/v1/decisions` | `liquid/d1.3`, `typesafe/jev-1.14` |
| `Client.liquid(key, model)` | `https://api.liquid.ai/decisions/v1/systemone` | `d1.3`, `d1.3-ultra` |
| `system_one.Client { url, model }` | yours | yours |

A client also takes `headers` (a name there replaces the default), `timeout_ms`
(10 s), `attempts` (3) and `allow_http`. URLs must be HTTPS, or HTTP to loopback,
unless `allow_http` is set for a private server you trust.

## Questions

| Builder | Asks | Reader |
| --- | --- | --- |
| `.noul(name, instructions, yes: "..", no: "..")` | Is this true? Criteria are optional. | `reply.noul(name)?` → `f64` |
| `.choice(name, instructions, [(label, description)])` | Which one? | `reply.choice(name)?` → `Choice` |
| `.score(name, instructions, levels)` | Where on this scale? | `reply.score(name)?` → `Score` |
| `.box(name, instructions)` | Where in the image? | `reply.box(name)?` → `Option<Area>` |
| `.raw(name, json)` | Anything else the endpoint offers | `reply.raw(name)?` → JSON |

All questions in a request run in one call over the same state, which can be
text or any value with `@derive(std.Json)`. Keep it to what the questions read.

For a single question there is `jev.noul(state, instructions)?`,
`jev.choice(state, instructions, options)?` and
`jev.score(state, instructions, levels)?`.

### Images and endpoint options

```blood
system_one.Request.new("Inspect photo.")
    .noul("visible", "Is a damaged leaf visible?")
    .box("leaf", "The damaged leaf")
    .image("photo", .Jpeg, bytes)          // the state or a question must say "photo"
    .field("provider", r#"{"only":["TypeSafe"]}"#)
```

`.image` sends the `assets` shape that TypeSafe and OpenRouter read, and adds
TypeSafe's opt-in header. Endpoints with another image shape, such as Liquid's
`images` array, take it through `.field`.

## Failures

Nothing that goes wrong turns into an answer. Every failure is a
`system_one.Error`:

| Variant | Meaning |
| --- | --- |
| `Invalid` | The client or request can't be sent. Nothing left the process. |
| `Transport`, `Timeout` | No response. A timed-out call may still be billed. |
| `Status` | Non-2xx, with the endpoint's message and `retry_after_ms`. |
| `BadReply` | The response doesn't fit the questions, such as a probability of 1.5. |
| `Unanswered` | This one question is `Missing`, `Refused` or read as the `WrongType`. |

`decide` retries 429, 502, 503 and 529 with backoff, honoring `Retry-After` up
to 10 seconds. It never retries a timeout.

## Your own HTTP

The core package has no host access, so it also builds for WebAssembly. A host
that can't block on a request, such as a Cloudflare Worker, can skip
`Transport`:

```blood
let call = client.prepare(request)?   // url, headers, body, timeout_ms
// send it however the host does
let reply = request.parse(system_one.Response { status, body })?
```

`Call` contains your key. Don't log it or send it to a browser.

## Use it

```sh
blood pkg add github:Hudger/system-one@<tag-or-sha> --path core --name system_one
```

## Choosing thresholds

Probabilities don't transfer between models or question types. Pin a model ID,
log `reply.model`, and set thresholds in your own code from cases you have
checked. Give the uncertain middle its own path instead of rounding it.
