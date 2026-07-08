import { pathToFileURL } from "node:url";
import { createStubServer } from "./server.ts";
import { FixtureError, loadFixtures } from "./fixtures.ts";

export type CliOptions = {
  port: number;
  host: string;
  fixtures: string;
  latencyMs: number;
};

const USAGE = "stubllm --port 8787 --fixtures fixtures.json [--host 127.0.0.1] [--latency 0]";

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    port: 8787,
    host: "127.0.0.1",
    fixtures: "fixtures.json",
    latencyMs: 0,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const next = argv[i + 1];
    if (flag === "--port") {
      options.port = Number(next);
      i += 1;
    } else if (flag === "--host") {
      options.host = next;
      i += 1;
    } else if (flag === "--fixtures") {
      options.fixtures = next;
      i += 1;
    } else if (flag === "--latency") {
      options.latencyMs = Number(next);
      i += 1;
    } else if (flag === "--help" || flag === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else {
      throw new Error(`unknown flag: ${flag}`);
    }
  }

  if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
    throw new Error("--port must be an integer between 0 and 65535");
  }
  if (!Number.isFinite(options.latencyMs) || options.latencyMs < 0) {
    throw new Error("--latency must be a non-negative number of milliseconds");
  }
  return options;
}

export function main(argv: string[]): number {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`stubllm: ${(error as Error).message}`);
    return 2;
  }

  let fixtures;
  try {
    fixtures = loadFixtures(options.fixtures);
  } catch (error) {
    const message = error instanceof FixtureError ? error.message : "failed to load fixtures";
    console.error(`stubllm: ${message}`);
    return 1;
  }

  const server = createStubServer({ fixtures, latencyMs: options.latencyMs });
  server.listen(options.port, options.host, () => {
    console.log(`stubllm listening on http://${options.host}:${options.port}`);
  });
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
