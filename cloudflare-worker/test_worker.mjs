import assert from "node:assert/strict";
import test from "node:test";
import worker from "./worker.js";
import bankData from "./generated/questions.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { validateResult } = require("../web/static/writing.js");

test("GET /api/practice/:category/round returns 5 questions without answer keys", async () => {
  const category = bankData.categories[0];
  const res = await worker.fetch(
    new Request(`https://patternlab.mendresvon.workers.dev/api/practice/${category}/round`),
    {}
  );
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.category, category);
  assert.equal(data.questions.length, 5);
  for (const q of data.questions) {
    assert.equal(q.answer_id, undefined);
    assert.equal(q.accepted_answers, undefined);
    assert.equal(q.explanation_zh, undefined);
  }
});

test("POST /api/practice/check grades answers and rejects invalid input", async () => {
  const bad = await worker.fetch(
    new Request("https://patternlab.mendresvon.workers.dev/api/practice/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: "unknown_id", answer: "test" }),
    }),
    {}
  );
  assert.equal(bad.status, 404);

  const extraField = await worker.fetch(
    new Request("https://patternlab.mendresvon.workers.dev/api/practice/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: "unknown_id", answer: "test", extra: true }),
    }),
    {}
  );
  assert.equal(extraField.status, 422);

  const tooLongId = await worker.fetch(
    new Request("https://patternlab.mendresvon.workers.dev/api/practice/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: "a".repeat(65), answer: "test" }),
    }),
    {}
  );
  assert.equal(tooLongId.status, 422);

  const fillBlank = bankData.questions.find((q) => q.type === "fill_blank");
  const oversized = await worker.fetch(
    new Request("https://patternlab.mendresvon.workers.dev/api/practice/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: fillBlank.id, answer: "test" }) + " ".repeat(4200),
    }),
    {}
  );
  assert.equal(oversized.status, 422);

  const emojiAnswer = await worker.fetch(
    new Request("https://patternlab.mendresvon.workers.dev/api/practice/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: fillBlank.id, answer: "😀".repeat(51) }),
    }),
    {}
  );
  assert.equal(emojiAnswer.status, 200);
});

test("POST /api/diagnose returns canonical demo_limit_reached on upstream 503 HTML", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response("<html>503 Service Unavailable</html>", {
      status: 503,
      headers: { "Content-Type": "text/html" },
    });
  try {
    const text = "I very enjoy quiet mornings.";
    const res = await worker.fetch(
      new Request("https://patternlab.mendresvon.workers.dev/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      }),
      {}
    );
    assert.equal(res.status, 503);
    const data = await res.json();
    assert.equal(data.status, "generation_failed");
    assert.equal(data.reason_code, "demo_limit_reached");
    assert.equal(data.original_text, text);
    // Must pass writing.js validateResult without throwing!
    assert.equal(validateResult(data, text, "live", {}), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GET /health returns graceful unavailable JSON on upstream 503 HTML", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response("<html>503 Service Unavailable</html>", {
      status: 503,
      headers: { "Content-Type": "text/html" },
    });
  try {
    const res = await worker.fetch(
      new Request("https://patternlab.mendresvon.workers.dev/health"),
      {}
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.web_ready, true);
    assert.equal(data.model_ready, false);
    assert.equal(data.demo_limit_reached, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Unknown page fetches /404 asset and returns HTML body with status 404", async () => {
  const seen = [];
  const env = {
    ASSETS: {
      async fetch(req) {
        const path = new URL(req.url).pathname;
        seen.push(path);
        if (path === "/404") {
          return new Response("<html><body>Not Found</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          });
        }
        return new Response("Not Found", { status: 404 });
      },
    },
  };
  const res = await worker.fetch(
    new Request("https://patternlab.mendresvon.workers.dev/does-not-exist"),
    env
  );
  assert.equal(res.status, 404);
  assert.deepEqual(seen, ["/does-not-exist", "/404"]);
  assert.match(await res.text(), /Not Found/);
});

test("POST /api/diagnose rejects bodies larger than 32 KiB at the edge", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return new Response("ok");
  };
  try {
    const oversized = JSON.stringify({ text: "a".repeat(33000) });
    const res = await worker.fetch(
      new Request("https://patternlab.mendresvon.workers.dev/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: oversized,
      }),
      {}
    );
    assert.equal(res.status, 422);
    assert.equal(fetched, false);
    const data = await res.json();
    assert.equal(data.status, "invalid_input");
    assert.equal(data.reason_code, "invalid_input");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("GET /api/practice/:category/round handles malformed percent escapes with 404", async () => {
  const res = await worker.fetch(
    new Request("https://patternlab.mendresvon.workers.dev/api/practice/%E0%A4%A/round"),
    {}
  );
  assert.equal(res.status, 404);
});

test("POST /api/diagnose streams generating event before inference finishes", async () => {
  const originalFetch = globalThis.fetch;
  let releaseResult;
  const resultReady = new Promise((resolve) => {
    releaseResult = resolve;
  });
  globalThis.fetch = async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        controller.enqueue(
          encoder.encode(JSON.stringify({ event: "generating", category: "article_omission" }) + "\n")
        );
        await resultReady;
        controller.enqueue(
          encoder.encode(
            JSON.stringify({ event: "result", status_code: 200, data: { status: "no_target_error" } }) + "\n"
          )
        );
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson" },
    });
  };
  try {
    const res = await worker.fetch(
      new Request("https://patternlab.mendresvon.workers.dev/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({ text: "I bought book." }),
      }),
      {}
    );
    assert.equal(res.status, 200);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    assert.equal(first.done, false);
    const firstMsg = JSON.parse(decoder.decode(first.value).trim());
    assert.equal(firstMsg.event, "generating");
    releaseResult();
    const second = await reader.read();
    assert.equal(second.done, false);
    const secondMsg = JSON.parse(decoder.decode(second.value).trim());
    assert.equal(secondMsg.event, "result");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
