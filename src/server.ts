import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { pickReply } from "./fixtures.ts";
import type { FixtureSet, StubReply } from "./fixtures.ts";

export type StubServerOptions = {
  fixtures: FixtureSet;
  model?: string;
  latencyMs?: number;
};

const MAX_BODY_BYTES = 1_048_576;
const DEFAULT_MODEL = "stub-llm-1";

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new RangeError("request body exceeds 1 MiB");
    }
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (text.length === 0) return {};
  return JSON.parse(text);
}

function flattenPrompt(messages: unknown): string {
  if (!Array.isArray(messages)) return "";
  const parts: string[] = [];
  for (const message of messages) {
    if (typeof message === "object" && message !== null) {
      const content = (message as { content?: unknown }).content;
      if (typeof content === "string") parts.push(content);
    }
  }
  return parts.join("\n");
}

function completionPayload(reply: StubReply, model: string) {
  const now = Date.now();
  return {
    id: `chatcmpl-${now.toString(36)}`,
    object: "chat.completion",
    created: Math.floor(now / 1000),
    model,
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: reply.content },
        finish_reason: reply.finish_reason,
      },
    ],
    usage: reply.usage,
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createStubServer(options: StubServerOptions): Server {
  const fallbackModel = options.model ?? DEFAULT_MODEL;
  const latency = options.latencyMs ?? 0;

  return createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, { status: "ok", rules: options.fixtures.rules.length });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/models") {
      sendJson(res, 200, { object: "list", data: [{ id: fallbackModel, object: "model" }] });
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch (error) {
        const message = error instanceof RangeError ? error.message : "body must be valid JSON";
        sendJson(res, 400, { error: { type: "invalid_request_error", message } });
        return;
      }
      const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
      const model = typeof record.model === "string" ? record.model : fallbackModel;
      const prompt = flattenPrompt(record.messages);
      if (latency > 0) await delay(latency);
      sendJson(res, 200, completionPayload(pickReply(options.fixtures, prompt, model), model));
      return;
    }

    sendJson(res, 404, {
      error: { type: "not_found", message: `no route for ${req.method} ${url.pathname}` },
    });
  });
}
