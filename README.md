# stubllm-server

Deterministic stub server for local LLM prompt tests. Same prompt in, same
canned answer out, so snapshot tests stop flapping.

## Why

Real providers are slow, rate limited and non-deterministic. This serves a
fixtures file over the chat completions shape so app code keeps its normal
client and just swaps the base URL.

## Behaviour

- `POST /v1/chat/completions` flattens message contents and matches rules in order.
- A rule matches on `contains` (substring) and/or `model`; first match wins.
- Replies inside a rule are picked by sha256 of model plus prompt, so a prompt is stable across restarts.
- `GET /health` returns `{"status":"ok","rules":N}`.
- `GET /v1/models` lists the configured model id.
- Unknown routes return 404 with an `error` object.

## Usage

    npm start -- --port 8787 --fixtures fixtures.json

fixtures.json:

    {
      "default_reply": { "content": "stub: no fixture matched" },
      "rules": [
        {
          "id": "refund",
          "match": { "contains": "refund" },
          "replies": [{ "content": "refunds take 3 days" }]
        }
      ]
    }

Then hit it:

    curl -s localhost:8787/v1/chat/completions \
      -H 'content-type: application/json' \
      -d '{"messages":[{"role":"user","content":"where is my refund"}]}'

## Caveats

- No streaming, no tool calls, no auth. Text content only.
- Token counts are estimated at four characters per token, not real tokenizer output.
- Fixture files are validated on load; bad shapes exit 1 before the port binds.

## Tests

    npm test
