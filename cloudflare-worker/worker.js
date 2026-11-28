import bankData from "./generated/questions.js";

const ORIGIN = "https://patternlab-qvpfuytmia-as.a.run.app";
const MAX_DIAGNOSE_BODY_BYTES = 32768;
const MAX_PRACTICE_BODY_BYTES = 4096;

const CATEGORIES = new Set(bankData.categories);
const QUESTIONS_BY_ID = new Map(bankData.questions.map((q) => [q.id, q]));

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function normalizeAnswer(answer) {
  return answer.trim().toLowerCase();
}

function sampleWithoutReplacement(items, count) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

function handlePracticeRound(categoryId) {
  if (!CATEGORIES.has(categoryId)) {
    return jsonResponse({ detail: "找不到這個練習主題。" }, 404);
  }
  const mcPool = bankData.questions.filter(
    (q) => q.category === categoryId && q.type === "multiple_choice"
  );
  const fbPool = bankData.questions.filter(
    (q) => q.category === categoryId && q.type === "fill_blank"
  );
  const selected = sampleWithoutReplacement(
    [
      ...sampleWithoutReplacement(mcPool, 3),
      ...sampleWithoutReplacement(fbPool, 2),
    ],
    5
  );
  const questions = selected.map((q) => {
    const item = {
      id: q.id,
      type: q.type,
      prompt_zh: q.prompt_zh,
      sentence: q.sentence,
    };
    if (q.options) item.options = q.options;
    return item;
  });
  return jsonResponse({ category: categoryId, questions }, 200);
}

async function handlePracticeCheck(request) {
  const rawBytes = await readBoundedBytes(request, MAX_PRACTICE_BODY_BYTES);
  if (rawBytes === null) {
    return jsonResponse({ detail: "請先作答。" }, 422);
  }
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(rawBytes));
  } catch {
    return jsonResponse({ detail: "請先作答。" }, 422);
  }
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== 2 ||
    typeof body.question_id !== "string" ||
    body.question_id.length > 64 ||
    typeof body.answer !== "string" ||
    !body.answer.trim() ||
    Array.from(body.answer).length > 100 ||
    !/^[a-z][a-z0-9_]*$/.test(body.question_id)
  ) {
    return jsonResponse({ detail: "請先作答。" }, 422);
  }

  const question = QUESTIONS_BY_ID.get(body.question_id);
  if (!question) {
    return jsonResponse({ detail: "找不到這一題。" }, 404);
  }

  if (question.type === "multiple_choice") {
    const options = new Map(question.options.map((o) => [o.id, o.text]));
    if (!options.has(body.answer)) {
      return jsonResponse({ detail: "請選擇題目提供的選項。" }, 422);
    }
    return jsonResponse({
      correct: body.answer === question.answer_id,
      correct_answer: options.get(question.answer_id),
      explanation_zh: question.explanation_zh,
    });
  }

  const accepted = question.accepted_answers || [];
  const normalized = normalizeAnswer(body.answer);
  const correct = accepted.some((a) => normalizeAnswer(a) === normalized);
  return jsonResponse({
    correct,
    correct_answer: accepted.join(" / "),
    explanation_zh: question.explanation_zh,
  });
}

function diagnoseFailureResponse(originalText, reasonCode, status = 503) {
  return jsonResponse(
    {
      status: status === 422 ? "invalid_input" : "generation_failed",
      mode: "live",
      original_text: originalText,
      category: null,
      location_kind: null,
      edit: null,
      corrected_text: null,
      explanation_zh: null,
      explanation_en: null,
      reason_code: reasonCode,
    },
    status
  );
}

function unavailableHealthResponse(demoLimitReached) {
  return jsonResponse(
    {
      web_ready: true,
      catalogue_ready: true,
      practice_ready: true,
      model_ready: false,
      model_loading: false,
      diagnosis_categories: [],
      mode: "live",
      demo_limit_reached: demoLimitReached,
    },
    200
  );
}

async function readBoundedBytes(request, maxBytes) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function proxyToGpu(request, isDiagnose) {
  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, ORIGIN);

  const proxyHeaders = new Headers(request.headers);
  proxyHeaders.set("Host", new URL(ORIGIN).host);
  proxyHeaders.set("X-Forwarded-Host", incomingUrl.host);

  let rawBytes = null;
  let originalText = null;
  if (isDiagnose && request.method === "POST") {
    rawBytes = await readBoundedBytes(request, MAX_DIAGNOSE_BODY_BYTES);
    if (rawBytes === null) {
      return diagnoseFailureResponse(null, "invalid_input", 422);
    }
    try {
      const parsed = JSON.parse(new TextDecoder().decode(rawBytes));
      if (parsed && typeof parsed.text === "string") {
        originalText = parsed.text;
      }
    } catch {
      // Let upstream FastAPI return its standard 422 validation error.
    }
  }

  const init = {
    method: request.method,
    headers: proxyHeaders,
    redirect: "manual",
  };
  if (rawBytes !== null) {
    init.body = rawBytes;
  } else if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  let response;
  try {
    response = await fetch(targetUrl.toString(), init);
  } catch {
    return isDiagnose
      ? diagnoseFailureResponse(originalText, "service_unavailable", 503)
      : unavailableHealthResponse(false);
  }

  // Only intercept Cloud Run / Google Frontend 503 (HTML error page),
  // not FastAPI's own JSON or NDJSON responses.
  const contentType = response.headers.get("content-type") || "";
  const isUpstreamOutage =
    response.status === 503 &&
    !contentType.includes("application/json") &&
    !contentType.includes("application/x-ndjson");

  if (isUpstreamOutage) {
    return isDiagnose
      ? diagnoseFailureResponse(originalText, "service_unavailable", 503)
      : unavailableHealthResponse(false);
  }

  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === "/api/diagnose") {
      return proxyToGpu(request, true);
    }
    if (pathname === "/health") {
      return proxyToGpu(request, false);
    }

    const roundMatch = pathname.match(/^\/api\/practice\/([^/]+)\/round$/);
    if (roundMatch && request.method === "GET") {
      let categoryId;
      try {
        categoryId = decodeURIComponent(roundMatch[1]);
      } catch {
        return jsonResponse({ detail: "找不到這個練習主題。" }, 404);
      }
      return handlePracticeRound(categoryId);
    }
    if (pathname === "/api/practice/check" && request.method === "POST") {
      return handlePracticeCheck(request);
    }

    if (env && env.ASSETS) {
      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status !== 404) {
        return assetResponse;
      }
      const notFoundUrl = new URL("/404", request.url);
      const notFound = await env.ASSETS.fetch(new Request(notFoundUrl, { method: "GET" }));
      const headers = new Headers(notFound.headers);
      headers.delete("Location");
      return new Response(notFound.body, {
        status: 404,
        headers,
      });
    }

    return new Response("Not Found", { status: 404 });
  },
};
