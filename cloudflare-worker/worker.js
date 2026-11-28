const ORIGIN = "https://patternlab-qvpfuytmia-as.a.run.app";
const REPO_URL = "https://github.com/mendresvon/patternlab-public";

export default {
  async fetch(request) {
    const incomingUrl = new URL(request.url);
    const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, ORIGIN);

    const proxyHeaders = new Headers(request.headers);
    proxyHeaders.set("Host", new URL(ORIGIN).host);
    proxyHeaders.set("X-Forwarded-Host", incomingUrl.host);

    const init = {
      method: request.method,
      headers: proxyHeaders,
      redirect: "manual",
    };

    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
    }

    let response;
    try {
      response = await fetch(targetUrl.toString(), init);
    } catch {
      return limitReachedResponse(request);
    }

    // Only intercept Cloud Run / Google Frontend 503 (HTML error page),
    // not FastAPI's own JSON 503 responses from /api/diagnose.
    const contentType = response.headers.get("content-type") || "";
    const isUpstreamOutage =
      response.status === 503 && !contentType.includes("application/json");

    if (isUpstreamOutage) {
      return limitReachedResponse(request);
    }

    return response;
  },
};

function limitReachedResponse(request) {
  const url = new URL(request.url);
  const accept = request.headers.get("accept") || "";
  const isApi =
    url.pathname.startsWith("/api/") ||
    (!accept.includes("text/html") && accept.includes("application/json"));

  if (isApi) {
    return new Response(
      JSON.stringify({
        status: "generation_failed",
        reason_code: "demo_limit_reached",
        message:
          "PatternLab has reached the live demo usage limit set by the owner.",
      }),
      {
        status: 503,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  return new Response(LIMIT_HTML, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

const LIMIT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f6faf2">
  <title>PatternLab · Live Demo Limit Reached</title>
  <style>
    :root {
      --page: #f6faf2;
      --surface: #ffffff;
      --primary: #27673b;
      --primary-hover: #1d4f2e;
      --primary-soft: #e8f5df;
      --ink: #17342b;
      --muted: #4c655a;
      --border: #d1e0cb;
      --button-fill: #69c650;
      --button-hover: #7bd65e;
      --button-edge: #3c7a31;
      --warm: #fff4e4;
      --warm-border: #edd7b4;
      --warm-ink: #7d5321;
      --font: "Noto Sans TC", "PingFang TC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100svh;
      display: flex;
      flex-direction: column;
      background:
        radial-gradient(900px 500px at 15% 0%, #e4f5dc 0%, transparent 60%),
        radial-gradient(800px 500px at 90% 100%, #e3f4f8 0%, transparent 60%),
        var(--page);
      color: var(--ink);
      font-family: var(--font);
      font-size: 15px;
      line-height: 1.7;
      -webkit-font-smoothing: antialiased;
    }
    .site-header {
      background: #fcfef9;
      border-bottom: 1px solid var(--border);
    }
    .nav-shell {
      width: min(1120px, calc(100% - 48px));
      margin-inline: auto;
      min-height: 76px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .brand {
      display: flex;
      align-items: center;
      font-family: ui-monospace, "SFMono-Regular", Consolas, monospace;
      font-size: 24px;
      letter-spacing: -1.3px;
      font-weight: 800;
      line-height: 1;
      color: var(--ink);
      text-decoration: none;
    }
    .brand-light { font-weight: 650; }
    .brand-dot { color: var(--primary); }
    .brand-mark {
      display: grid;
      grid-template-columns: 8px 8px;
      grid-template-rows: 8px 8px;
      gap: 3px;
      margin-right: 11px;
    }
    .brand-mark span { background: var(--primary); }
    .brand-mark span:last-child { background: var(--button-fill); }
    .status-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 999px;
      background: var(--warm);
      border: 1px solid var(--warm-border);
      color: var(--warm-ink);
      font-size: 12px;
      font-weight: 650;
    }
    .status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #d9822b;
    }
    main {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 40px 24px 56px;
    }
    .card {
      width: min(100%, 600px);
      background: var(--surface);
      border: 1px solid #c6d9bb;
      border-radius: 16px;
      padding: 36px 34px 32px;
      box-shadow: 0 6px 0 #3b763322, 0 18px 40px #245e2812;
    }
    .eyebrow {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--primary);
      margin: 0 0 10px;
    }
    h1 {
      margin: 0 0 14px;
      font-size: clamp(24px, 3.2vw, 32px);
      line-height: 1.3;
      letter-spacing: -0.03em;
      font-weight: 750;
    }
    p {
      margin: 0 0 14px;
      color: var(--muted);
    }
    .zh {
      padding-top: 14px;
      margin-top: 16px;
      border-top: 1px dashed #d3e0c9;
      font-size: 14px;
    }
    .note-box {
      margin: 22px 0 26px;
      padding: 14px 16px;
      border-radius: 10px;
      background: var(--primary-soft);
      border: 1px solid var(--border);
      font-size: 13px;
      color: var(--ink);
    }
    .note-box strong { color: var(--primary-hover); }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
    }
    .button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 46px;
      padding: 10px 18px;
      border-radius: 6px;
      border: 1px solid transparent;
      font: inherit;
      font-size: 14px;
      font-weight: 650;
      text-decoration: none;
      cursor: pointer;
      transition: background-color 160ms ease, transform 160ms ease, box-shadow 160ms ease;
    }
    .button-primary {
      background: var(--button-fill);
      border-color: var(--button-edge);
      color: var(--ink);
      box-shadow: 0 4px 0 var(--button-edge);
    }
    .button-primary:hover {
      background: var(--button-hover);
      transform: translateY(-1px);
      box-shadow: 0 5px 0 var(--button-edge);
    }
    .button-secondary {
      background: var(--surface);
      border-color: #b8cdb0;
      color: var(--ink);
      box-shadow: 0 4px 0 #c3d4ba;
    }
    .button-secondary:hover {
      background: #f4ffe9;
      transform: translateY(-1px);
    }
    .button:active {
      transform: translateY(3px);
      box-shadow: none;
    }
    footer {
      text-align: center;
      padding: 18px 24px 28px;
      font-size: 12px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <header class="site-header">
    <div class="nav-shell">
      <a class="brand" href="/">
        <span class="brand-mark" aria-hidden="true"><span></span><span></span><span></span><span></span></span>
        Pattern<span class="brand-light">Lab</span><span class="brand-dot">.</span>
      </a>
      <span class="status-pill"><span class="status-dot" aria-hidden="true"></span>GPU Demo Paused</span>
    </div>
  </header>
  <main>
    <section class="card" aria-labelledby="limit-heading">
      <p class="eyebrow">Live Inference Limit Reached</p>
      <h1 id="limit-heading">PatternLab is taking a short break.</h1>
      <p>
        This live site runs a GPU-backed two-model pipeline (RoBERTa + Qwen3.5-4B) funded out of pocket by a student.
        It has been tested heavily and reached the spending limit set by the owner.
      </p>
      <p class="zh" lang="zh-Hant">
        這個線上版本由學生自費租用 GPU 運行雙模型推論，目前因測試次數眾多，已達到站主設定的費用上限並暫時休眠。
      </p>
      <div class="note-box">
        <strong>Want to explore PatternLab anyway?</strong> You can watch the demo video on the project page or run PatternLab locally in sample mode with built-in examples.
      </div>
      <div class="actions">
        <a class="button button-primary" href="${REPO_URL}" target="_blank" rel="noopener">View Project on GitHub</a>
        <button class="button button-secondary" type="button" onclick="location.reload()">Try Again</button>
      </div>
    </section>
  </main>
  <footer>PatternLab · Bilingual L1-Transfer English Diagnostics</footer>
</body>
</html>`;
