import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export type Usage = {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
};

export type StubReply = {
  content: string;
  finish_reason: string;
  usage: Usage;
};

export type FixtureRule = {
  id: string;
  match?: { contains?: string; model?: string };
  replies: StubReply[];
};

export type FixtureSet = {
  default_reply: StubReply;
  rules: FixtureRule[];
};

export class FixtureError extends Error {}

const FINISH_REASONS = new Set(["stop", "length", "content_filter"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function parseReply(value: unknown, where: string): StubReply {
  if (!isRecord(value)) {
    throw new FixtureError(`${where} must be an object`);
  }
  if (typeof value.content !== "string" || value.content.length === 0) {
    throw new FixtureError(`${where}.content must be a non-empty string`);
  }
  const finish = value.finish_reason ?? "stop";
  if (typeof finish !== "string" || !FINISH_REASONS.has(finish)) {
    throw new FixtureError(`${where}.finish_reason must be stop, length or content_filter`);
  }
  const prompt = typeof value.prompt_tokens === "number" ? value.prompt_tokens : 0;
  const completion = estimateTokens(value.content);
  return {
    content: value.content,
    finish_reason: finish,
    usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion },
  };
}

function parseRule(value: unknown, index: number): FixtureRule {
  const where = `rules[${index}]`;
  if (!isRecord(value)) {
    throw new FixtureError(`${where} must be an object`);
  }
  const repliesRaw = value.replies;
  if (!Array.isArray(repliesRaw) || repliesRaw.length === 0) {
    throw new FixtureError(`${where}.replies must be a non-empty array`);
  }
  const replies = repliesRaw.map((entry, i) => parseReply(entry, `${where}.replies[${i}]`));
  let match: FixtureRule["match"];
  if (value.match !== undefined) {
    if (!isRecord(value.match)) {
      throw new FixtureError(`${where}.match must be an object`);
    }
    match = {};
    if (typeof value.match.contains === "string") match.contains = value.match.contains;
    if (typeof value.match.model === "string") match.model = value.match.model;
  }
  const id = typeof value.id === "string" && value.id.length > 0 ? value.id : `rule-${index}`;
  return { id, match, replies };
}

export function parseFixtures(raw: unknown): FixtureSet {
  if (!isRecord(raw)) {
    throw new FixtureError("fixtures root must be an object");
  }
  if (!Array.isArray(raw.rules)) {
    throw new FixtureError("fixtures.rules must be an array");
  }
  const defaultReply = raw.default_reply === undefined
    ? parseReply({ content: "stub: no fixture matched" }, "default_reply")
    : parseReply(raw.default_reply, "default_reply");
  return { default_reply: defaultReply, rules: raw.rules.map(parseRule) };
}

export function loadFixtures(path: string): FixtureSet {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new FixtureError(`cannot read fixtures file: ${path}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new FixtureError(`fixtures file is not valid JSON: ${path}`);
  }
  return parseFixtures(raw);
}

function matches(rule: FixtureRule, prompt: string, model: string): boolean {
  if (!rule.match) return false;
  if (rule.match.model && rule.match.model !== model) return false;
  if (rule.match.contains && !prompt.includes(rule.match.contains)) return false;
  return true;
}

export function pickReply(set: FixtureSet, prompt: string, model: string): StubReply {
  const rule = set.rules.find((candidate) => matches(candidate, prompt, model));
  const replies = rule ? rule.replies : [set.default_reply];
  const digest = createHash("sha256").update(`${model}\n${prompt}`).digest();
  return replies[digest[0] % replies.length];
}
