import {
  neon,
  neonConfig,
  type NeonQueryFunction,
} from "@neondatabase/serverless";
import { beforeEach, describe, expect, it, vi } from "vitest";

const telemetryMocks = vi.hoisted(() => ({
  recordCount: vi.fn(),
  recordDistribution: vi.fn(),
}));

vi.mock("./telemetry", () => telemetryMocks);

const { recordCount, recordDistribution } = telemetryMocks;

import { instrumentNeonClient, sqlOperation } from "./neon";

interface FakeHandlers {
  query?: (
    query: string,
    params?: unknown[],
    opts?: unknown,
  ) => Promise<unknown>;
  transaction?: (queries: unknown, opts?: unknown) => Promise<unknown>;
  template?: (
    strings: TemplateStringsArray,
    ...params: unknown[]
  ) => Promise<unknown>;
}

interface FakeNeonFunction {
  (strings: TemplateStringsArray, ...params: unknown[]): Promise<unknown>;
  query(
    query: string,
    params?: unknown[],
    opts?: unknown,
  ): Promise<unknown>;
  unsafe(raw: string): string;
  transaction(queries: unknown, opts?: unknown): Promise<unknown>;
}

function fakeNeon(handlers: FakeHandlers = {}): NeonQueryFunction<false, false> {
  const fn: FakeNeonFunction = Object.assign(
    (strings: TemplateStringsArray, ...params: unknown[]) =>
      handlers.template?.(strings, ...params) ?? Promise.resolve([]),
    {
      query: (query: string, params?: unknown[], opts?: unknown) =>
        handlers.query?.(query, params, opts) ?? Promise.resolve([]),
      unsafe: (raw: string) => raw,
      transaction: (queries: unknown, opts?: unknown) =>
        handlers.transaction?.(queries, opts) ?? Promise.resolve([]),
    },
  );
  return fn as unknown as NeonQueryFunction<false, false>;
}

function lastCall(name: string): unknown[] | undefined {
  const calls = recordDistribution.mock.calls.filter(
    (call) => call[0] === name,
  );
  return calls[calls.length - 1];
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sqlOperation", () => {
  it("extracts only a known first keyword", () => {
    expect(sqlOperation("  SELECT * FROM users")).toBe("select");
    expect(sqlOperation("-- comment\nINSERT INTO t VALUES ($1)")).toBe(
      "insert",
    );
    expect(sqlOperation("/* block */ UPDATE t SET a = 1")).toBe("update");
    expect(sqlOperation("DELETE FROM t")).toBe("delete");
    expect(sqlOperation("(SELECT 1)")).toBe("select");
    expect(sqlOperation("WITH recent AS (SELECT 1) SELECT * FROM recent")).toBe(
      "with",
    );
  });

  it("maps unknown or empty statements to other", () => {
    expect(sqlOperation("VACUUM ANALYZE")).toBe("other");
    expect(sqlOperation("-- only a comment")).toBe("other");
    expect(sqlOperation("")).toBe("other");
    expect(sqlOperation("42")).toBe("other");
  });
});

describe("instrumentNeonClient", () => {
  it("records count, duration, and rows for a successful query", async () => {
    const query = vi.fn(async () => ({
      rows: [{ id: 1 }, { id: 2 }],
      rowCount: 2,
      fields: [],
      command: "SELECT",
      rowAsArray: false,
    }));
    const client = instrumentNeonClient(
      fakeNeon({ query }),
    );

    const result = await client.query(
      "SELECT * FROM users WHERE id = $1",
      [42],
      { fullResults: true },
    );

    expect(query).toHaveBeenCalledWith(
      "SELECT * FROM users WHERE id = $1",
      [42],
      { fullResults: true },
    );
    expect(result).toMatchObject({ rowCount: 2 });
    expect(recordCount).toHaveBeenCalledWith("db.neon.queries", 1, {
      "db.system.name": "postgresql",
      "db.operation.name": "select",
      outcome: "ok",
    });
    expect(recordDistribution).toHaveBeenCalledWith(
      "db.neon.query.duration",
      expect.any(Number),
      {
        "db.system.name": "postgresql",
        "db.operation.name": "select",
        outcome: "ok",
      },
      "millisecond",
    );
    expect(lastCall("db.neon.query.duration")?.[1]).toBeGreaterThanOrEqual(0);
    expect(recordDistribution).toHaveBeenCalledWith(
      "db.neon.query.rows",
      2,
      {
        "db.system.name": "postgresql",
        "db.operation.name": "select",
      },
    );
    expect(JSON.stringify(recordCount.mock.calls)).not.toContain("users");
    expect(JSON.stringify(recordCount.mock.calls)).not.toContain("42");
  });

  it("records error outcome metrics and rethrows a failed query", async () => {
    const client = instrumentNeonClient(
      fakeNeon({
        query: async () => {
          throw new Error("connection refused");
        },
      }),
    );

    await expect(
      client.query("INSERT INTO t (a) VALUES ($1)", [1]),
    ).rejects.toThrow("connection refused");

    expect(recordCount).toHaveBeenCalledWith("db.neon.queries", 1, {
      "db.system.name": "postgresql",
      "db.operation.name": "insert",
      outcome: "error",
    });
    expect(recordDistribution).toHaveBeenCalledWith(
      "db.neon.query.duration",
      expect.any(Number),
      {
        "db.system.name": "postgresql",
        "db.operation.name": "insert",
        outcome: "error",
      },
      "millisecond",
    );
    expect(recordDistribution).not.toHaveBeenCalledWith(
      "db.neon.query.rows",
      expect.anything(),
      expect.anything(),
    );
  });

  it("sums rows and records one transaction metric for a batch", async () => {
    const transaction = vi.fn(async () => [
      { rows: [{ id: 1 }], rowCount: 1 },
      { rows: [{ id: 2 }, { id: 3 }], rowCount: 2 },
    ]);
    const client = instrumentNeonClient(fakeNeon({ transaction }));

    const result = await client.transaction([]);

    expect(result).toHaveLength(2);
    expect(recordCount).toHaveBeenCalledWith("db.neon.queries", 1, {
      "db.system.name": "postgresql",
      "db.operation.name": "transaction",
      outcome: "ok",
    });
    expect(recordDistribution).toHaveBeenCalledWith(
      "db.neon.query.rows",
      3,
      {
        "db.system.name": "postgresql",
        "db.operation.name": "transaction",
      },
    );
  });

  it("records a transaction error outcome and rethrows", async () => {
    const client = instrumentNeonClient(
      fakeNeon({
        transaction: async () => {
          throw new Error("transaction failed");
        },
      }),
    );

    await expect(client.transaction([])).rejects.toThrow("transaction failed");
    expect(recordCount).toHaveBeenCalledWith("db.neon.queries", 1, {
      "db.system.name": "postgresql",
      "db.operation.name": "transaction",
      outcome: "error",
    });
  });

  it("times the lazy tagged-template call when awaited", async () => {
    const template = vi.fn(async () => [{ id: 1 }, { id: 2 }]);
    const client = instrumentNeonClient(fakeNeon({ template }));

    const rows = await client`SELECT * FROM "user" WHERE email = ${"a@b.c"}`;

    expect(rows).toHaveLength(2);
    expect(recordCount).toHaveBeenCalledWith("db.neon.queries", 1, {
      "db.system.name": "postgresql",
      "db.operation.name": "select",
      outcome: "ok",
    });
    expect(recordDistribution).toHaveBeenCalledWith(
      "db.neon.query.rows",
      2,
      {
        "db.system.name": "postgresql",
        "db.operation.name": "select",
      },
    );
  });

  it("measures a plain array result by its row length", async () => {
    const client = instrumentNeonClient(
      fakeNeon({ query: async () => [{ id: 1 }, { id: 2 }, { id: 3 }] }),
    );

    await client.query("SELECT 1");
    expect(lastCall("db.neon.query.rows")?.[1]).toBe(3);
  });

  it("keeps real Neon query promises transaction-compatible", async () => {
    const originalFetch = neonConfig.fetchFunction;
    const fetchStub: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        queries?: unknown[];
      };
      const result = {
        fields: [{ name: "n", dataTypeID: 23 }],
        rows: [[1]],
        rowCount: 1,
        command: "SELECT",
      };
      const payload = body.queries
        ? { results: body.queries.map(() => result) }
        : result;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    neonConfig.fetchFunction = fetchStub;

    try {
      const client = instrumentNeonClient(
        neon("postgres://user:pass@example.neon.tech/db"),
      );

      const rows = await client.query("SELECT 1 AS n", [], {
        fullResults: false,
      });
      expect(rows).toEqual([{ n: 1 }]);

      const batch = await client.transaction(
        [client.query("SELECT 1"), client.query("SELECT 2")],
        { fullResults: false },
      );
      expect(batch).toHaveLength(2);

      const counts = recordCount.mock.calls.filter(
        (call) => call[0] === "db.neon.queries",
      );
      expect(counts.map((call) => call[2]?.outcome)).toEqual(["ok", "ok"]);
      expect(counts.map((call) => call[2]?.["db.operation.name"])).toEqual([
        "select",
        "transaction",
      ]);
    } finally {
      neonConfig.fetchFunction = originalFetch;
    }
  });
});
