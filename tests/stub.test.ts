import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createStubServer } from "../src/server.ts";
import { FixtureError, parseFixtures, pickReply } from "../src/fixtures.ts";

const FIXTURES = parseFixtures({
  default_reply: { content: "fallback reply" },
  rules: [
    {
      id: "refund",
      match: { contains: "refund" },
      replies: [{ content: "refunds take 3 days" }, { content: "refund window is 30 days" }],
    },
  ],
});

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const server = createStubServer({ fixtures: FIXTURES });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("health reports the rule count", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok", rules: 1 });
  });
});

test("chat completion uses the matched rule", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "stub-llm-1",
        messages: [{ role: "user", content: "where is my refund" }],
      }),
    });
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      choices: { message: { content: string } }[];
      usage: { total_tokens: number };
    };
    assert.match(payload.choices[0].message.content, /refund/);
    assert.ok(payload.usage.total_tokens > 0);
  });
});

test("malformed bodies are rejected", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    assert.equal(response.status, 400);
    const payload = (await response.json()) as { error: { type: string } };
    assert.equal(payload.error.type, "invalid_request_error");
  });
});

test("the same prompt always picks the same reply", () => {
  const first = pickReply(FIXTURES, "where is my refund", "stub-llm-1");
  const second = pickReply(FIXTURES, "where is my refund", "stub-llm-1");
  assert.equal(first.content, second.content);
});

test("unknown routes answer 404", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/nope`);
    assert.equal(response.status, 404);
  });
});

test("empty reply lists are rejected", () => {
  assert.throws(() => parseFixtures({ rules: [{ replies: [] }] }), FixtureError);
});
