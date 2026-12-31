import type { APIContext } from "astro";
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";

import { DELETE, POST } from "@/pages/api/v1/admin/images";
import { LIMITS, clear } from "./rateLimit";

/** 测试不放在 `src/pages/` 下：那里每个 `.ts` 都是路由。 */

const ORIGIN = "https://exam.ceruleanavi.net";
const KEY = "exam/2026/12/AAAAAAAAAAAAAAAAAAAAAA.png";
const IP = "203.0.113.86";

const realFetch = globalThis.fetch;
const saved = {
  api: process.env.CAN_API_ORIGIN,
  site: process.env.PUBLIC_ORIGIN,
};
let calls: { url: URL; init: RequestInit }[] = [];

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function stub(status: number, body: unknown) {
  globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
    calls.push({ url: new URL(input), init });
    return Response.json(body, { status });
  }) as unknown as typeof fetch;
}

function context(query: string, origin: string | null = ORIGIN): APIContext {
  const url = new URL(`${ORIGIN}/api/v1/admin/images${query}`);
  return {
    url,
    clientAddress: IP,
    cookies: { get: () => ({ value: "signed" }) },
    request: new Request(url, {
      method: "DELETE",
      headers: origin ? { origin } : {},
    }),
  } as unknown as APIContext;
}

beforeEach(() => {
  process.env.CAN_API_ORIGIN = "https://api.test";
  process.env.PUBLIC_ORIGIN = ORIGIN;
  calls = [];
  clear(`admin:ip:${IP}`);
});

afterEach(() => {
  globalThis.fetch = realFetch;
  restore("CAN_API_ORIGIN", saved.api);
  restore("PUBLIC_ORIGIN", saved.site);
  clear(`admin:ip:${IP}`);
});

test("DELETE forwards the key and the session, and no other parameter", async () => {
  stub(200, { data: { deleted: true } });
  const response = await DELETE(
    context(`?key=${encodeURIComponent(KEY)}&force=1&key=other`),
  );

  expect(response.status).toBe(200);
  expect(calls).toHaveLength(1);
  const { url, init } = calls[0];
  expect(url.origin + url.pathname).toBe(
    "https://api.test/api/v1/super/exam/images",
  );
  expect([...url.searchParams]).toEqual([["key", KEY]]);
  expect(init.method).toBe("DELETE");
  expect(init.body).toBeUndefined();
  expect((init.headers as Record<string, string>).Cookie).toBe(
    "can_session=signed",
  );
});

test("DELETE keeps a key from adding upstream parameters", async () => {
  stub(400, { error: "invalid_request", message: "" });
  await DELETE(context(`?key=${encodeURIComponent("a&force=1#x")}`));
  expect([...calls[0].url.searchParams]).toEqual([["key", "a&force=1#x"]]);
});

test("DELETE relays the upstream refusal unchanged", async () => {
  const body = { error: "image_in_use", message: "still used" };
  stub(409, body);
  const response = await DELETE(context(`?key=${KEY}`));
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual(body);
});

test("DELETE refuses a missing or foreign Origin before calling upstream", async () => {
  stub(200, {});
  for (const origin of [null, "https://evil.ceruleanavi.net"]) {
    expect((await DELETE(context(`?key=${KEY}`, origin))).status).toBe(403);
  }
  expect(calls).toHaveLength(0);
});

test("DELETE stops at the admin rate limit", async () => {
  stub(200, {});
  for (let i = 0; i < LIMITS.admin.limit; i++) {
    await DELETE(context(`?key=${KEY}`));
  }
  const response = await DELETE(context(`?key=${KEY}`));
  expect(response.status).toBe(429);
  expect(calls).toHaveLength(LIMITS.admin.limit);
});

test("image writes wait longer than the 30 seconds can-api may take", async () => {
  stub(200, {});
  const timeout = spyOn(AbortSignal, "timeout");
  try {
    await DELETE(context(`?key=${KEY}`));
    const upload = context("");
    upload.request = new Request(upload.url, {
      method: "POST",
      headers: { origin: ORIGIN },
      body: "x",
    });
    await POST(upload);
    expect(timeout.mock.calls).toEqual([[35_000], [35_000]]);
  } finally {
    timeout.mockRestore();
  }
});
