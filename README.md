<!-- readme:header:start -->
[![System One: Typed probabilities from decision models.](docs/readme/system-one.webp)](docs/readme/system-one.webp)
<!-- readme:header:end -->

# System One

Ask several questions about the same text or image in one request. This [Blood](https://github.com/anomalyco/blood) client returns typed probabilities, labels, scores and bounding boxes from [System One models](https://docs.typesafe.ai/concepts/system-one) such as Jev and Liquid D1.3.

[Run the example](#run-the-example) · [Install](#add-to-a-blood-package) · [Image example](#find-an-object-in-an-image) · [API guide](docs/api.md) · [MIT license](LICENSE)

## One message, three answers

> I was charged twice this month. Please refund the extra charge.

The [example app](examples/main.blood) asks whether the customer wants a refund, which team should handle it and how soon to respond. Each answer has its own type, so you don't have to parse generated prose.

```blood
let request = system_one.Request.new(message)
    .noul("refund", "Is the customer asking for a refund?")
    .choice("team", "Which team should handle this?", [
        ("billing", "Charges, refunds and invoices"),
        ("technical", "Bugs and outages"),
        ("other", "Anything else"),
    ])
    .score("urgency", "How urgent is this?", ["Can wait", "This week", "Today"])

let reply = system_one.native.client_from_env()?.decide(request)?
let refund = reply.noul("refund")?
let team = reply.choice("team")?
let urgency = reply.score("urgency")?
```

Here's how to read the [test fixture](tests/curl.test.mjs). These numbers are fixed for the test, not a live prediction.

| Answer | Value | Meaning |
| --- | --- | --- |
| `refund` | `0.97` | Probability of “yes,” not permission to issue a refund. |
| `team.choice` | `billing` | The selected label. Its probability, when supplied, is available through `team.probability("billing")`. |
| `urgency.score` | `1.25` | A position on the three-level scale from 0 to 2, not a probability. |

A refusal or missing answer returns an [error](docs/api.md#failures), never a default zero. Calibrate thresholds on cases you've reviewed for the chosen model. Route uncertain results to a person and keep approvals in your application.

## Run the example

Install [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26), Clang 16+ and curl 7.83+. The integration tests also use Node.js 24+. They run the compiled demo against a local HTTP server, without a provider key.

```sh
git clone https://github.com/Hudger/system-one.git
cd system-one
blood pkg fetch
mkdir -p target
blood build example.main --dev -o target/demo
node --test tests/curl.test.mjs
```

For a live request, set `SYSTEM_ONE_KEY` through your shell or secret manager. The following calls OpenRouter and may incur charges. With no argument, the demo uses the refund message above.

```sh
export SYSTEM_ONE_URL=https://openrouter.ai/api/v1/decisions
export SYSTEM_ONE_MODEL=typesafe/jev-1.16
target/demo
target/demo "My mower hasn't moved since Tuesday."
```

See [endpoints and model support](docs/api.md#endpoints) for TypeSafe, Liquid and custom servers.

## Find an object in an image

<img align="right" width="144" src="examples/truck.png" alt="A purple pickup truck with a green plant in the bed.">

The [sample image](examples/truck.png) ships with the repo. With the same configuration, compare a visible object with an absent one. On models that support `box`, `--locate` also asks for coordinates.

```sh
target/demo --image examples/truck.png "a green plant"
target/demo --image examples/truck.png "a red bicycle"
target/demo --locate examples/truck.png "the green plant"
```

A model can return a box for an object that isn't there. Check presence before using the coordinates. See [image requests](docs/api.md#images) for the wire format and provider differences.

## Add to a Blood package

Run these commands in your project's package directory. The first adds the core client. Add the second for the native curl transport. Your package must grant the listed capabilities in its own `caps`.

```sh
rev=4a21b91e54a8a6ebefea317ed2784aefa90e4e5a
blood pkg add "github:Hudger/system-one@$rev" --path core --name system_one
blood pkg add "github:Hudger/system-one@$rev" --path native --name system_one.native --caps .Process,.Clock,.Env,.Fs
```

Keep both packages on the same revision and commit `package.lock`. The [core](core/) needs no host capabilities. For Workers or another asynchronous host, use [`prepare` and `parse`](docs/api.md#your-own-http) with your own transport. Keep API keys and prepared requests on the server.

## Contributing

From the repository root, run `blood check`, `blood lint` and `blood test --engine native`. Rebuild the demo before running the [curl tests](#run-the-example). For provider changes, include a synthetic request and the expected typed result, without credentials or customer data.

[MIT](LICENSE) · Sample truck adapted from [Hudger Clay](https://github.com/Hudger/loom/tree/main/loom/assets/clay).
