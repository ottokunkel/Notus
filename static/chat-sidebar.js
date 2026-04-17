(function () {
  const tutorConfig = window.NOTUS_TUTOR || {};
  const STATE_KEY = "tutor.sidebar.state";
  const WIDTH_KEY = "tutor.sidebar.width";
  const HIST_KEY = "tutor.sidebar.history";
  const LEN_KEY = "tutor.sidebar.maxTokens";
  const MIN_WIDTH = 280;
  const LENGTH_STEPS = [
    { tokens: 256,  label: "Very short" },
    { tokens: 512,  label: "Short" },
    { tokens: 1024, label: "Medium" },
    { tokens: 2048, label: "Long" },
    { tokens: 4096, label: "Very long" },
    { tokens: 8192, label: "Max" },
  ];

  function el(tag, attrs = {}, children = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v;
      else if (k === "html") e.innerHTML = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v);
    }
    for (const c of [].concat(children)) {
      if (c == null) continue;
      e.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return e;
  }

  // Load marked + DOMPurify from CDN so we get real markdown rendering.
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  const libsReady = Promise.all([
    loadScript("https://cdn.jsdelivr.net/npm/marked@12/marked.min.js"),
    loadScript("https://cdn.jsdelivr.net/npm/dompurify@3/dist/purify.min.js"),
  ]).then(() => {
    if (window.marked) {
      window.marked.setOptions({ breaks: true, gfm: true });
    }
  }).catch(() => {});

  let html2canvasPromise = null;
  function ensureHtml2Canvas() {
    if (!html2canvasPromise) {
      html2canvasPromise = loadScript(
        "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js"
      );
    }
    return html2canvasPromise;
  }

  const MATH_OPEN = "zzTUTORMATHOPEN";
  const MATH_CLOSE = "TUTORMATHCLOSEzz";
  function renderMarkdown(src) {
    // Protect math from the markdown parser (ASCII sentinels survive DOMPurify).
    const math = [];
    src = src.replace(/\$\$[\s\S]+?\$\$|\$[^\n$]+?\$/g, (m) => {
      math.push(m);
      return `${MATH_OPEN}${math.length - 1}${MATH_CLOSE}`;
    });

    let html;
    if (window.marked && window.DOMPurify) {
      html = window.DOMPurify.sanitize(window.marked.parse(src));
    } else {
      // Fallback: escape + minimal line breaks until libs load.
      html = src
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/\n/g, "<br>");
    }
    const restoreRe = new RegExp(MATH_OPEN + "(\\d+)" + MATH_CLOSE, "g");
    html = html.replace(restoreRe, (_, i) => math[+i]);
    return html;
  }

  function loadHistory() {
    try { return JSON.parse(localStorage.getItem(HIST_KEY) || "[]"); }
    catch { return []; }
  }
  function saveHistory(h) {
    localStorage.setItem(HIST_KEY, JSON.stringify(h.slice(-40)));
  }

  const root = el("div", { id: "tutor-root" });
  const resizeHandle = el("div", { class: "tutor-resize", title: "Drag to resize" });
  const titleEl = el(
    "div",
    { class: "tutor-title" },
    tutorConfig.title || document.body.getAttribute("data-tutor-title") || "Tutor"
  );
  const pickBtn = el("button", { class: "tutor-btn tutor-btn-pick", title: "Pick a section of the page (Esc to cancel)" }, "\u2316");
  const fullBtn = el("button", { class: "tutor-btn tutor-btn-full", title: "Toggle full screen" }, "\u2922");
  const clearBtn = el("button", { class: "tutor-btn tutor-btn-clear", title: "Clear conversation" }, "\u232B");
  const collapseBtn = el("button", { class: "tutor-btn tutor-btn-collapse", title: "Collapse / expand" }, "\u203A");
  const header = el("div", { class: "tutor-header" }, [titleEl, pickBtn, clearBtn, fullBtn, collapseBtn]);

  const body = el("div", { class: "tutor-body" });

  // Response-length slider.
  const savedLenIdx = (() => {
    const n = parseInt(localStorage.getItem(LEN_KEY) || "", 10);
    const idx = LENGTH_STEPS.findIndex((s) => s.tokens === n);
    return idx >= 0 ? idx : 2; // default Medium
  })();
  const lenSlider = el("input", {
    type: "range",
    min: "0",
    max: String(LENGTH_STEPS.length - 1),
    step: "1",
    value: String(savedLenIdx),
    class: "tutor-len-slider",
  });
  const lenLabel = el("span", { class: "tutor-len-label" }, LENGTH_STEPS[savedLenIdx].label);
  const lenRow = el("div", { class: "tutor-len-row", title: "Response length (max tokens)" }, [
    el("span", { class: "tutor-len-caption" }, "Length"),
    lenSlider,
    lenLabel,
  ]);
  lenSlider.addEventListener("input", () => {
    const step = LENGTH_STEPS[parseInt(lenSlider.value, 10)];
    lenLabel.textContent = step.label;
    localStorage.setItem(LEN_KEY, String(step.tokens));
  });

  const thumbsRow = el("div", { class: "tutor-thumbs" });
  const input = el("textarea", {
    id: "tutor-input",
    placeholder: "Ask the tutor\u2026 (Enter to send, Shift+Enter for newline, paste images)",
    rows: "2",
  });
  const sendBtn = el("button", { id: "tutor-send" }, "Send");
  const inputRow = el("div", { class: "tutor-input-row" }, [input, sendBtn]);

  root.append(resizeHandle, header, body, thumbsRow, lenRow, inputRow);
  document.body.appendChild(root);

  // Width persistence.
  function applyWidth(px) {
    const clamped = Math.max(MIN_WIDTH, Math.min(px, Math.round(window.innerWidth * 0.9)));
    document.documentElement.style.setProperty("--tutor-width", clamped + "px");
    localStorage.setItem(WIDTH_KEY, String(clamped));
  }
  const savedWidth = parseInt(localStorage.getItem(WIDTH_KEY) || "0", 10);
  if (savedWidth) applyWidth(savedWidth);

  // State: "collapsed" | "normal" | "full"
  let state = localStorage.getItem(STATE_KEY) || "normal";
  function applyState() {
    root.classList.toggle("tutor-collapsed", state === "collapsed");
    root.classList.toggle("tutor-full", state === "full");
    document.body.classList.toggle("tutor-collapsed", state === "collapsed");
    document.body.classList.toggle("tutor-open-normal", state === "normal");
    document.body.classList.toggle("tutor-open-full", state === "full");
    collapseBtn.textContent = state === "collapsed" ? "\u2039" : "\u203A";
    fullBtn.textContent = state === "full" ? "\u2923" : "\u2922";
    localStorage.setItem(STATE_KEY, state);
  }
  collapseBtn.addEventListener("click", () => {
    state = state === "collapsed" ? "normal" : "collapsed";
    applyState();
  });
  fullBtn.addEventListener("click", () => {
    if (state === "collapsed") state = "normal";
    state = state === "full" ? "normal" : "full";
    applyState();
  });
  applyState();

  // Resize drag.
  resizeHandle.addEventListener("mousedown", (e) => {
    if (state !== "normal") return;
    e.preventDefault();
    resizeHandle.classList.add("active");
    document.body.classList.add("tutor-resizing");
    const onMove = (ev) => {
      const newWidth = window.innerWidth - ev.clientX;
      applyWidth(newWidth);
    };
    const onUp = () => {
      resizeHandle.classList.remove("active");
      document.body.classList.remove("tutor-resizing");
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });

  // Page-section picker (Cursor-style).
  let pendingSelections = []; // { label, text }
  const pickOverlay = el("div", { class: "tutor-pick-overlay" });
  document.body.appendChild(pickOverlay);
  let pickActive = false;
  let pickTarget = null;

  function setPickTarget(elm) {
    pickTarget = elm;
    if (!elm) {
      pickOverlay.style.display = "none";
      return;
    }
    const r = elm.getBoundingClientRect();
    pickOverlay.style.display = "block";
    pickOverlay.style.left = r.left + "px";
    pickOverlay.style.top = r.top + "px";
    pickOverlay.style.width = r.width + "px";
    pickOverlay.style.height = r.height + "px";
  }
  function labelFor(elm) {
    const tag = elm.tagName.toLowerCase();
    const id = elm.id ? `#${elm.id}` : "";
    const cls = elm.className && typeof elm.className === "string"
      ? "." + elm.className.trim().split(/\s+/).slice(0, 2).join(".")
      : "";
    let heading = "";
    const h = elm.querySelector("h1,h2,h3,h4");
    if (h) heading = ` \u2014 "${h.textContent.trim().slice(0, 40)}"`;
    return `${tag}${id}${cls}${heading}`;
  }
  function onPickMove(e) {
    const t = document.elementFromPoint(e.clientX, e.clientY);
    if (!t || root.contains(t) || pickOverlay === t) {
      setPickTarget(null);
      return;
    }
    setPickTarget(t);
  }
  async function onPickClick(e) {
    if (!pickTarget) { exitPick(); return; }
    e.preventDefault();
    e.stopPropagation();
    const target = pickTarget;
    const label = labelFor(target);
    exitPick();
    await capturePickedElement(target, label);
  }

  async function capturePickedElement(target, label) {
    // Placeholder chip while rendering.
    const placeholder = { label: label + " (rendering\u2026)", text: "", pending: true };
    pendingImages.push({ url: "", label, placeholder });
    renderThumbs();
    try {
      await ensureHtml2Canvas();
      if (!window.html2canvas) throw new Error("html2canvas failed to load");
      // Hide sidebar temporarily so it doesn't appear in the capture.
      const prevVisibility = root.style.visibility;
      root.style.visibility = "hidden";
      const canvas = await window.html2canvas(target, {
        backgroundColor: "#ffffff",
        scale: Math.min(2, window.devicePixelRatio || 1),
        logging: false,
        useCORS: true,
        windowWidth: document.documentElement.clientWidth,
      });
      root.style.visibility = prevVisibility;
      const url = canvas.toDataURL("image/png");
      const idx = pendingImages.findIndex((p) => p && p.placeholder === placeholder);
      if (idx !== -1) pendingImages[idx] = url;
      renderThumbs();
    } catch (err) {
      const idx = pendingImages.findIndex((p) => p && p.placeholder === placeholder);
      if (idx !== -1) pendingImages.splice(idx, 1);
      // Fall back to text capture so the user doesn't lose the selection.
      const text = (target.innerText || target.textContent || "").trim().slice(0, 4000);
      if (text) pendingSelections.push({ label: label + " (text fallback)", text });
      renderThumbs();
    }
  }
  function onPickKey(e) {
    if (e.key === "Escape") exitPick();
  }
  function enterPick() {
    if (pickActive) return;
    pickActive = true;
    document.body.classList.add("tutor-picking");
    pickBtn.classList.add("active");
    window.addEventListener("mousemove", onPickMove, true);
    window.addEventListener("click", onPickClick, true);
    window.addEventListener("keydown", onPickKey, true);
    window.addEventListener("scroll", onPickScroll, true);
  }
  function exitPick() {
    pickActive = false;
    document.body.classList.remove("tutor-picking");
    pickBtn.classList.remove("active");
    setPickTarget(null);
    window.removeEventListener("mousemove", onPickMove, true);
    window.removeEventListener("click", onPickClick, true);
    window.removeEventListener("keydown", onPickKey, true);
    window.removeEventListener("scroll", onPickScroll, true);
  }
  function onPickScroll() { if (pickTarget) setPickTarget(pickTarget); }
  pickBtn.addEventListener("click", () => (pickActive ? exitPick() : enterPick()));

  // Pending pasted images (data URLs).
  let pendingImages = [];
  function renderThumbs() {
    thumbsRow.innerHTML = "";
    pendingSelections.forEach((sel, i) => {
      const x = el("button", {
        class: "tutor-thumb-x",
        title: "Remove",
        onclick: () => {
          pendingSelections.splice(i, 1);
          renderThumbs();
        },
      }, "\u00D7");
      const chip = el("div", { class: "tutor-chip", title: sel.text.slice(0, 300) }, [
        el("span", { class: "tutor-chip-icon" }, "\u2316"),
        el("span", { class: "tutor-chip-label" }, sel.label),
        x,
      ]);
      thumbsRow.appendChild(chip);
    });
    pendingImages.forEach((entry, i) => {
      const isPending = entry && typeof entry === "object" && entry.placeholder;
      const url = isPending ? "" : (typeof entry === "string" ? entry : entry.url);
      const x = el("button", {
        class: "tutor-thumb-x",
        title: "Remove",
        onclick: () => {
          pendingImages.splice(i, 1);
          renderThumbs();
        },
      }, "\u00D7");
      const children = [x];
      if (isPending) {
        children.unshift(el("div", { class: "tutor-thumb-pending", title: entry.label }, "\u22EF"));
      } else {
        children.unshift(el("img", { src: url, alt: "" }));
      }
      thumbsRow.appendChild(el("div", { class: "tutor-thumb" }, children));
    });
  }
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
  }
  input.addEventListener("paste", async (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    const images = [];
    for (const it of items) {
      if (it.kind === "file" && it.type.startsWith("image/")) {
        const f = it.getAsFile();
        if (f) images.push(f);
      }
    }
    if (images.length === 0) return;
    e.preventDefault();
    for (const f of images) {
      try {
        const url = await readFileAsDataUrl(f);
        pendingImages.push(url);
      } catch {}
    }
    renderThumbs();
  });

  // Page context — sent to server so tutor knows where the student is.
  let lastSentPageKey = null;
  function collectPageContext() {
    const headings = Array.from(document.querySelectorAll("h1,h2,h3"))
      .map((h) => {
        const level = parseInt(h.tagName.slice(1), 10);
        const t = (h.textContent || "").trim().replace(/\s+/g, " ");
        return t ? `${"#".repeat(level)} ${t}` : "";
      })
      .filter(Boolean)
      .slice(0, 40)
      .join("\n");

    const main = document.querySelector("main, article, .wrap, .content") || document.body;
    let text = (main.innerText || main.textContent || "").replace(/\s+\n/g, "\n").trim();
    const MAX = 6000;
    if (text.length > MAX) text = text.slice(0, MAX) + "\n\u2026[truncated]";

    return {
      url: location.pathname + location.search + location.hash,
      title: document.title,
      headings,
      text,
    };
  }
  function pageContextKey(ctx) {
    return ctx.url + "|" + ctx.title + "|" + ctx.text.length;
  }

  // Render messages.
  let history = loadHistory();
  function extractText(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .filter((p) => p && p.type === "text")
        .map((p) => p.text || "")
        .join("\n");
    }
    return "";
  }
  function extractImages(content) {
    if (!Array.isArray(content)) return [];
    return content
      .filter((p) => p && p.type === "image_url")
      .map((p) => (p.image_url && p.image_url.url) || "");
  }
  function appendMsg(role, content, opts = {}) {
    const cls = opts.error ? "error" : role === "user" ? "user" : "bot";
    const text = extractText(content);
    const needsDeferred = text && !(window.marked && window.DOMPurify);
    const node = el("div", { class: `tutor-msg ${cls}`, html: renderMarkdown(text) });
    const imgs = extractImages(content);
    if (imgs.length) {
      const row = el("div", { class: "tutor-msg-images" });
      imgs.forEach((u) => row.appendChild(el("img", { src: u, alt: "" })));
      node.appendChild(row);
    }
    body.appendChild(node);
    body.scrollTop = body.scrollHeight;
    if (needsDeferred) {
      libsReady.then(() => {
        if (window.marked && window.DOMPurify) {
          node.innerHTML = renderMarkdown(text);
          if (imgs.length) {
            const row = el("div", { class: "tutor-msg-images" });
            imgs.forEach((u) => row.appendChild(el("img", { src: u, alt: "" })));
            node.appendChild(row);
          }
        }
        if (window.MathJax && window.MathJax.typesetPromise) {
          window.MathJax.typesetPromise([node]).catch(() => {});
        }
      });
    } else if (text && window.MathJax && window.MathJax.typesetPromise) {
      window.MathJax.typesetPromise([node]).catch(() => {});
    }
    return node;
  }

  function scheduleTypeset(node) {
    if (!window.MathJax || !window.MathJax.typesetPromise) return;
    if (node._typesetPending) return;
    node._typesetPending = true;
    setTimeout(() => {
      node._typesetPending = false;
      try {
        if (window.MathJax.typesetClear) window.MathJax.typesetClear([node]);
        window.MathJax.typesetPromise([node]).catch(() => {});
      } catch {}
    }, 120);
  }
  function renderAll() {
    body.innerHTML = "";
    for (const m of history) appendMsg(m.role, m.content);
  }
  renderAll();

  clearBtn.addEventListener("click", () => {
    if (!confirm("Clear the conversation?")) return;
    history = [];
    saveHistory(history);
    renderAll();
  });

  async function send() {
    const text = input.value.trim();
    // Only count fully-rendered images (string data URLs).
    const readyImages = pendingImages.filter((e) => typeof e === "string");
    if (!text && readyImages.length === 0 && pendingSelections.length === 0) return;
    if (readyImages.length !== pendingImages.length) {
      // Still rendering a selection - let user know.
      appendMsg("bot", "*Still rendering a page selection\u2026 try again in a moment.*", { error: true });
      sendBtn.disabled = false;
      return;
    }
    input.value = "";
    sendBtn.disabled = true;

    // Prepend picked page sections as quoted context.
    let composedText = text;
    if (pendingSelections.length) {
      const ctx = pendingSelections
        .map((s) => `From page section \`${s.label}\`:\n\n> ${s.text.replace(/\n/g, "\n> ")}`)
        .join("\n\n---\n\n");
      composedText = ctx + (text ? `\n\n---\n\n${text}` : "");
    }

    // Build content: string if text-only, array if images attached.
    let content;
    if (readyImages.length === 0) {
      content = composedText;
    } else {
      content = [];
      if (composedText) content.push({ type: "text", text: composedText });
      for (const url of readyImages) {
        content.push({ type: "image_url", image_url: { url } });
      }
    }
    pendingImages = [];
    pendingSelections = [];
    renderThumbs();

    history.push({ role: "user", content });
    saveHistory(history);
    appendMsg("user", content);

    const typing = el("div", { class: "tutor-msg bot tutor-typing" }, "thinking\u2026");
    body.appendChild(typing);
    body.scrollTop = body.scrollHeight;

    try {
      const pageCtx = collectPageContext();
      const ctxKey = pageContextKey(pageCtx);
      const includeCtx = ctxKey !== lastSentPageKey;
      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({
          messages: history,
          page_context: includeCtx ? pageCtx : null,
          max_tokens: LENGTH_STEPS[parseInt(lenSlider.value, 10)].tokens,
        }),
      });
      if (includeCtx && r.ok) lastSentPageKey = ctxKey;
      typing.remove();
      if (!r.ok) {
        const err = await r.text();
        appendMsg("bot", `**Error ${r.status}:** ${err}`, { error: true });
        return;
      }

      const node = appendMsg("bot", "");
      let acc = "";
      const reader = r.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buf = "";
      let lastRender = 0;

      const renderNow = (force) => {
        const now = performance.now();
        if (!force && now - lastRender < 80) return;
        lastRender = now;
        node.innerHTML = renderMarkdown(acc);
        body.scrollTop = body.scrollHeight;
        scheduleTypeset(node);
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const event = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of event.split("\n")) {
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            try {
              const obj = JSON.parse(payload);
              if (obj.delta) {
                acc += obj.delta;
                renderNow(false);
              }
            } catch {}
          }
        }
      }
      renderNow(true);

      if (acc) {
        history.push({ role: "assistant", content: acc });
        saveHistory(history);
      }
    } catch (e) {
      typing.remove();
      appendMsg("bot", `**Network error:** ${e.message}`, { error: true });
    } finally {
      sendBtn.disabled = false;
      input.focus();
    }
  }

  sendBtn.addEventListener("click", send);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
})();
