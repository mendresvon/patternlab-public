/* Safe text rendering and one request at a time. No sentence or result persistence. */
(() => {
  "use strict";
  const STATUSES = ["ok", "no_target_error", "abstained", "invalid_input", "unsupported_prediction", "generation_failed"];

  function editParts(text, edit, kind) {
    // Python offsets count Unicode code points; JS string.slice() counts UTF-16 units.
    if (!edit || !Array.isArray(edit.span) || edit.span.length !== 2 || typeof edit.replacement !== "string") throw new Error("Invalid edit");
    const [start, end] = edit.span;
    const points = Array.from(text);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > points.length ||
        (kind !== "span" && kind !== "insertion") || (kind === "insertion") !== (start === end)) throw new Error("Invalid span");
    const before = points.slice(0, start).join("");
    const removed = points.slice(start, end).join("");
    const after = points.slice(end).join("");
    const corrected = before + edit.replacement + after;
    if (corrected === text || !corrected.trim()) throw new Error("No usable correction");
    return { before, removed, after, replacement: edit.replacement, corrected };
  }

  function validateResult(data, text, mode, categories) {
    if (!data || data.mode !== mode || !STATUSES.includes(data.status) ||
        (data.original_text !== text && !(data.status === "invalid_input" && data.original_text === null))) throw new Error("Invalid response");
    if (data.status !== "ok") {
      if (["category", "corrected_text", "edit", "location_kind", "explanation_zh"].some(key => data[key] !== null)) throw new Error("Unsafe failure response");
      return null;
    }
    if (!Object.hasOwn(categories, data.category) || typeof data.explanation_zh !== "string" || !/[\u3400-\u9fff]/.test(data.explanation_zh) || data.reason_code !== null) throw new Error("Invalid success");
    const parts = editParts(text, data.edit, data.location_kind);
    if (data.corrected_text !== parts.corrected) throw new Error("Inconsistent correction");
    return parts;
  }

  // Pure helpers are also exercised by Node's built-in test runner, with no build step.
  if (typeof module !== "undefined" && module.exports) module.exports = { editParts, validateResult };
  if (typeof document === "undefined") return;
  const root = document.querySelector("#writing-lab");
  if (!root) return;
  const find = id => document.getElementById(id);
  const input = find("sentence-input");
  const submit = find("analyze-sentence");
  const form = find("writing-form");
  const result = find("diagnosis-result");
  const mode = root.dataset.mode;
  const limit = Number(root.dataset.maxLength);
  const categories = JSON.parse(find("category-metadata").textContent);
  const samples = Array.from(root.querySelectorAll("[data-sample-text]"));
  const bank = find("bank-sentence");
  const englishExplanation = find("diagnosis-explanation-en");
  let busy = false;
  let current = null;

  const messages = {
    no_target_error: [
      "太棒了！沒有偵測到目標錯誤。· No target error detected.",
      mode === "sample"
        ? "這則預寫範例未偵測到支援類別的目標錯誤。如果想繼續精進英文語感，也可以選一個主題練習。No target error was detected in this sample. You can also pick a grammar topic to practice."
        : "模型檢查後未偵測到支援類別的目標錯誤（不代表完整文法檢查）。如果想繼續精進英文語感，也可以選一個主題練習。No supported target error was detected (not a full grammar check). You can also pick a topic to practice.",
    ],
    abstained: [
      "這次的線索還不夠明確。· Not enough confidence.",
      "目前無法提供有把握的診斷，因此不顯示推測的修正。試著用更短、更單純的一句英文。We cannot provide a confident diagnosis, so no speculative edit is shown. Try a shorter, simpler English sentence.",
    ],
    invalid_input: [
      "先調整一下輸入，再試一次。· Please adjust your input.",
      `請輸入一句非空白的英文，最多 ${limit} 個字元。你的原句會完整保留，不會自動截斷。Please enter a non-empty English sentence up to ${limit} characters. Your text is preserved without truncation.`,
    ],
    unsupported_prediction: [
      "這次的內容超出支援範圍。· Outside supported scope.",
      "目前每次只處理一句英文中的一個支援類別目標錯誤。請簡化句子，或直接選擇文法練習。Only one supported target error per sentence is handled at a time. Simplify the sentence or try a grammar practice topic.",
    ],
    generation_failed: [
      "診斷服務暫時無法使用。· Diagnosis service unavailable.",
      "目前無法提供經過驗證的修正。你的原句已保留，可以稍後再試，或先做文法練習。A verified correction could not be produced right now. Your sentence is preserved; try again later or practice a grammar topic.",
    ],
  };

  function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function resetResult() {
    current = null;
    result.hidden = true;
    find("original-sentence").replaceChildren();
    find("corrected-sentence").replaceChildren();
    find("diagnosis-explanation").textContent = "";
    if (englishExplanation) englishExplanation.textContent = "";
    find("targeted-practice").href = "/practice";
    find("copy-status").textContent = "";
    find("copy-correction").textContent = "複製修正";
    find("copy-correction").disabled = false;
  }

  function updateInput() {
    const length = Array.from(input.value).length;
    find("writing-count").textContent = `${length} / ${limit} 字`;
    find("writing-count").classList.toggle("over-limit", length > limit);
    find("input-error").hidden = true;
    input.setAttribute("aria-invalid", "false");
    resetResult();
  }

  function setLoadingStage(stage, category = null) {
    const loading = find("analysis-loading");
    const checking = find("analysis-checking");
    const banner = find("analysis-generating-banner");
    const badge = find("analysis-generating-category");
    const isGenerating = stage === "generating";
    loading.classList.toggle("is-generating", isGenerating);
    if (checking) checking.hidden = isGenerating;
    if (banner) banner.hidden = !isGenerating;
    if (badge) {
      if (isGenerating && category && Object.hasOwn(categories, category)) {
        badge.textContent = `偵測類別：${categories[category].name}（${categories[category].english}）`;
        badge.hidden = false;
      } else {
        badge.textContent = "";
        badge.hidden = true;
      }
    }
    if (isGenerating) submit.textContent = "正在生成分析…";
  }

  function setBusy(value) {
    busy = value;
    input.disabled = submit.disabled = value;
    samples.forEach(button => { button.disabled = value; });
    if (bank) bank.disabled = value;
    find("retry-analysis").disabled = value;
    find("try-another").disabled = value;
    form.setAttribute("aria-busy", String(value));
    submit.textContent = value ? "正在檢查句子…" : "分析句子 →";
    if (value) setLoadingStage("checking");
    else setLoadingStage("checking");
    find("analysis-loading").hidden = !value;
  }

  function showResult(data, parts, connectionError = false) {
    current = data;
    const success = data.status === "ok";
    const clean = data.status === "no_target_error";
    find("analysis-loading").hidden = true;
    find("diagnosis-success").hidden = !success;
    find("diagnosis-alternatives").hidden = success;
    find("retry-analysis").hidden = data.status !== "generation_failed";
    result.classList.toggle("is-success", success);
    result.classList.toggle("is-clean", clean);
    result.classList.toggle("is-error", data.status === "generation_failed");
    const sparkIcon = find("result-symbol-spark");
    const checkIcon = find("result-symbol-check");
    const cleanBadge = find("result-clean-badge");
    if (sparkIcon) sparkIcon.hidden = clean;
    if (checkIcon) checkIcon.hidden = !clean;
    if (cleanBadge) cleanBadge.hidden = !clean;
    find("result-kicker").textContent = success ? "A SMALL DISCOVERY" : clean ? "LOOKS GREAT" : "ONE STEP AT A TIME";
    let title, message;
    if (success) {
      title = "找到一個文法小線索。";
      message = "先看看修改前後的差別，再用練習把觀念留下來。";
      const original = find("original-sentence");
      const corrected = find("corrected-sentence");
      original.replaceChildren(document.createTextNode(parts.before));
      if (data.location_kind === "insertion") {
        const caret = element("span", "▏", "insertion-caret");
        caret.setAttribute("role", "img");
        caret.setAttribute("aria-label", "此處需要補上文字");
        caret.title = "此處需要補上文字";
        original.append(caret);
      } else original.append(element("mark", parts.removed, "original-error"));
      original.append(document.createTextNode(parts.after));
      corrected.replaceChildren(document.createTextNode(parts.before));
      if (parts.replacement) corrected.append(element("mark", parts.replacement));
      corrected.append(document.createTextNode(parts.after));
      find("insertion-label").hidden = data.location_kind !== "insertion";
      find("diagnosis-category").textContent = categories[data.category].name;
      find("diagnosis-category-en").textContent = categories[data.category].english;
      find("diagnosis-explanation").textContent = data.explanation_zh;
      if (englishExplanation) englishExplanation.textContent = typeof data.explanation_en === "string" ? data.explanation_en : "";
      find("targeted-practice").href = `/practice/${data.category}`;
    } else {
      [title, message] = messages[data.status];
      if (data.reason_code === "sample_not_found") {
        title = "這句還沒有預先編寫的示範結果。· No prewritten sample result.";
        message = "示範模式不會分析新的句子。請選取頁面中的範例原句，再按「分析句子」。Sample mode does not analyze new sentences. Pick one of the sample sentences on the page and click Analyze.";
      } else if (data.reason_code === "input_too_long") {
        message = "這句超過模型可以完整處理的長度。請改寫成更短的一句英文；原文沒有被截斷。This sentence exceeds the model's length limit. Please shorten it; your text was not truncated.";
      } else if (data.reason_code === "service_busy") {
        title = "系統忙碌中，請稍後再試。· Service is busy.";
        message = "目前正在處理另一個診斷請求。你的原句已保留，請稍後按「再試分析」。Another diagnosis request is currently running. Your sentence is preserved; please retry shortly.";
      } else if (data.reason_code === "invalid_prediction") {
        title = "這次的診斷結果沒有通過檢查。· Diagnosis did not pass verification.";
        message = "系統無法提供經過驗證的診斷，因此不顯示推測的修正。你的原句已保留，可以稍後再試，或先做文法練習。No verified diagnosis could be produced, so no speculative edit is shown. Your sentence is preserved; try again later or practice a topic.";
      } else if (data.reason_code === "invalid_generation") {
        message = "這次的修正結果沒有通過檢查，因此不會顯示。你的原句已保留，可以再試一次，或先做文法練習。The generated correction did not pass verification and was hidden. Your sentence is preserved; try again or practice a topic.";
      } else if (data.reason_code === "model_loading") {
        title = "模型載入中，請稍候。· Models are loading.";
        message = "即時模型仍在載入中，約需數分鐘。你的原句已保留，請稍後按「再試分析」；文法練習可以照常使用。Live models are still warming up (a few minutes). Your sentence is preserved; retry shortly or use grammar practice in the meantime.";
        watchModels();
      } else if (data.reason_code === "service_unavailable") {
        title = "診斷服務暫時無法使用。· Service unavailable.";
        message = "即時診斷服務暫時無法回應。你的原句已保留，請稍後再試，或先做文法練習。The live diagnosis service is temporarily unavailable. Your sentence is preserved; try again later or use grammar practice.";
        showModelState(false, "診斷服務暫時無法使用 · Service unavailable");
      } else if (data.reason_code === "demo_limit_reached") {
        title = "線上 GPU 額度已用完 · No GPU Credits Available";
        message = "目前沒有可用的 GPU 額度，即時診斷暫時停止服務。你的原句已保留；文法練習與課程仍可照常使用。No more GPU credits are available right now, so live diagnosis is paused. Practice quizzes and lessons still work normally.";
        showModelState(false, "GPU 額度已用完 · No GPU credits");
      } else if (mode === "live" && data.status === "generation_failed" && !connectionError && root.dataset.modelReady === "true") {
        message = "目前無法完成這次的修正。你的原句已保留；不會顯示未通過檢查的內容，文法練習可以照常使用。Could not complete this correction. Your sentence is preserved; unverified output is never shown, and grammar practice still works.";
      } else if (mode === "live" && data.status === "generation_failed" && !connectionError) {
        message = "目前尚未連接即時模型，因此無法分析或提供修正。你的原句已保留；文法練習可以照常使用。Live models are not connected yet, so analysis is unavailable. Your sentence is preserved; grammar practice still works.";
      } else if (connectionError) {
        title = "連線暫時出了點問題。· Connection error.";
        message = "尚未取得可用的診斷結果。你的原句已保留，請確認連線後再試一次。Could not reach the diagnosis service. Your sentence is preserved; please check your connection and try again.";
      }
    }
    find("diagnosis-title").textContent = title;
    find("diagnosis-message").textContent = message;
    result.hidden = false;
    find("diagnosis-title").focus({ preventScroll: true });
    const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scrollToResult = () => result.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(scrollToResult);
    } else {
      scrollToResult();
    }
  }

  async function readNdjsonStream(response) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalEvent = null;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        if (msg.event === "generating") setLoadingStage("generating", msg.category);
        else if (msg.event === "result") finalEvent = msg;
      }
    }
    if (buffer.trim()) {
      const msg = JSON.parse(buffer);
      if (msg.event === "generating") setLoadingStage("generating", msg.category);
      else if (msg.event === "result") finalEvent = msg;
    }
    if (!finalEvent) throw new Error("Empty stream");
    return finalEvent;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const text = input.value;
    const length = Array.from(text).length;
    if (!text.trim() || length > limit) {
      find("input-error").textContent = !text.trim()
        ? "先寫一句英文，再開始分析。Please enter an English sentence first."
        : `這句超過 ${limit} 個字元，請縮短後再試。原文沒有被截斷。Exceeds ${limit} characters; please shorten it (your text was not truncated).`;
      find("input-error").hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    resetResult();
    find("input-error").hidden = true;
    setBusy(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 65000);
    try {
      const response = await fetch("/api/diagnose", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify({ text }), signal: controller.signal, cache: "no-store",
      });
      let data, statusCode, ok;
      const contentType = response.headers && typeof response.headers.get === "function"
        ? (response.headers.get("content-type") || "") : "";
      if (contentType.includes("application/x-ndjson") && response.body && typeof response.body.getReader === "function") {
        const finalEvent = await readNdjsonStream(response);
        data = finalEvent.data;
        statusCode = finalEvent.status_code;
        ok = statusCode >= 200 && statusCode < 300;
      } else {
        data = await response.json();
        statusCode = response.status;
        ok = response.ok;
      }
      if (!ok && !((statusCode === 503 && data.status === "generation_failed") ||
          (statusCode === 422 && data.status === "invalid_input"))) throw new Error("Service failed");
      const parts = validateResult(data, text, mode, categories);
      showResult(data, parts);
    } catch (error) {
      showResult({ status: "generation_failed", mode, reason_code: "connection_failed" }, null, true);
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  });

  input.addEventListener("input", updateInput);
  if (bank) bank.addEventListener("change", () => {
    if (busy || !bank.value) return;
    input.value = bank.value;
    bank.value = "";
    updateInput();
    input.focus();
  });
  samples.forEach(button => button.addEventListener("click", () => {
    if (busy) return;
    input.value = button.dataset.sampleText;
    updateInput();
    input.focus();
  }));
  find("try-another").addEventListener("click", () => {
    if (busy) return;
    input.value = "";
    updateInput();
    input.focus();
  });
  find("retry-analysis").addEventListener("click", () => { if (!busy) form.requestSubmit(); });
  find("copy-correction").addEventListener("click", async () => {
    if (!current || current.status !== "ok") return;
    const copying = current;
    const button = find("copy-correction");
    if (button.disabled) return;
    button.disabled = true;
    try {
      await navigator.clipboard.writeText(copying.corrected_text);
      if (current === copying) {
        button.textContent = "已複製 ✓";
        find("copy-status").textContent = "修正後的句子已複製。Copied to clipboard.";
        window.setTimeout(() => { if (current === copying) button.textContent = "複製修正"; }, 2500);
      }
    } catch (error) {
      if (current === copying) find("copy-status").textContent = "無法自動複製，請選取上方的修正句手動複製。Could not copy automatically; please copy the corrected sentence manually.";
    } finally {
      if (current === copying) button.disabled = false;
    }
  });
  // While the models warm up, check /health every 15 s and update the status in place.
  // Stop after about 10 minutes, so a forgotten tab cannot keep the GPU awake.
  // A tab opened before the service scaled to zero learns of the new warm-up from
  // the model_loading reason, and starts checking then.
  function showModelState(ready, label = null) {
    root.dataset.modelLoading = "false";
    root.dataset.modelReady = String(ready);
    find("service-indicator").classList.toggle("is-ready", ready);
    find("service-indicator-text").textContent = label || (ready ? "即時診斷已就緒 · Live ready" : "即時診斷尚未連接 · Offline");
    const availability = find("live-availability");
    if (availability) availability.textContent = ready
      ? "即時模型已連接，支援七大類別。只顯示通過檢查的修正；沒有偵測到目標錯誤，也不代表句子完全正確。Live models are connected (7 categories)."
      : "目前尚未連接診斷服務。送出時會如實顯示無法分析，不會產生範例修正。Live diagnosis is currently disconnected.";
  }

  let checksLeft = 0;
  async function checkModels() {
    checksLeft -= 1;
    try {
      const response = await fetch("/health", { cache: "no-store" });
      const health = await response.json();
      if (response.ok && typeof health.model_loading === "boolean" && (health.model_ready === true || !health.model_loading)) {
        checksLeft = 0;
        return showModelState(health.model_ready === true);
      }
    } catch (error) { /* Try again on the next check. */ }
    if (checksLeft > 0) window.setTimeout(checkModels, 15000);
  }
  function watchModels() {
    root.dataset.modelLoading = "true";
    root.dataset.modelReady = "false";
    find("service-indicator").classList.toggle("is-ready", false);
    find("service-indicator-text").textContent = "模型載入中，約需數分鐘 · Loading models...";
    const availability = find("live-availability");
    if (availability) availability.textContent = "即時模型正在載入，約需數分鐘。載入完成後，本頁會自動更新。Live models are warming up (a few minutes); this page will update automatically.";
    const idle = checksLeft <= 0;
    checksLeft = 40;
    if (idle) window.setTimeout(checkModels, 15000);
  }
  if (mode === "live" && root.dataset.modelLoading === "true") watchModels();

  submit.hidden = false;
  updateInput();
})();
