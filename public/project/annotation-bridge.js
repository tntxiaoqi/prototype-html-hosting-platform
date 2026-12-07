(() => {
  "use strict";
  const origin = document.currentScript?.dataset.reviewOrigin;
  if (!origin || window.parent === window || window.parent !== window.top) return;
  const channel = "prototype-team-review";
  const root = location.pathname.match(/^.*?\/version-viewer\/[^/]+\/\d+\//)?.[0];
  if (!root) return;

  const docs = new Map();
  let selection = null;
  let toolbarExpanded = false;
  let anchors = [];
  let drag = null;
  let paint = 0;
  let suppressClick = false;

  function send(type, payload = {}) {
    window.parent.postMessage({ channel, root, type, ...payload }, origin);
  }

  function label(element) {
    return (element.getAttribute("aria-label") || element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160);
  }

  function selector(element) {
    const parts = [];
    for (let node = element; node && node !== element.ownerDocument.documentElement; node = node.parentElement) {
      let index = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.localName === node.localName) index++;
      }
      parts.unshift(CSS.escape(node.localName) + ":nth-of-type(" + index + ")");
    }
    return "html" + (parts.length ? " > " + parts.join(" > ") : "");
  }

  function frameLocation(doc, frames) {
    const view = doc.defaultView;
    const { pathname, hash } = view.location;
    const page = pathname.startsWith(root) ? pathname.slice(root.length) : "";
    const fragment = /^#!?\//.test(hash) ? hash.split("?")[0] : "";
    return { page: (page === "index.html" ? "" : page) + fragment, frame: frames.join(" > ") };
  }

  function matchElement(doc, anchor, original) {
    const sameKind = (node) => node.localName === anchor.tag && (!anchor.label || label(node) === anchor.label);
    try {
      const candidates = [
        anchor.testId && '[data-testid="' + CSS.escape(anchor.testId) + '"]',
        anchor.id && "#" + CSS.escape(anchor.id),
        original && anchor.selector,
      ];
      for (const query of candidates) {
        if (!query) continue;
        const matches = doc.querySelectorAll(query);
        if (matches.length === 1 && sameKind(matches[0])) return matches[0];
      }
      if (!anchor.label) return null;
      const matches = [...doc.querySelectorAll(CSS.escape(anchor.tag))].filter(sameKind);
      return matches.length === 1 ? matches[0] : null;
    } catch {
      return null;
    }
  }

  function position(doc, box) {
    let { left, top, width, height } = box;
    if (width <= 0 || height <= 0) return null;
    for (let view = doc.defaultView; view; ) {
      const right = Math.min(left + width, view.innerWidth);
      const bottom = Math.min(top + height, view.innerHeight);
      left = Math.max(0, left);
      top = Math.max(0, top);
      width = right - left;
      height = bottom - top;
      if (width <= 0 || height <= 0) return null;
      const frame = view.frameElement;
      if (!frame) return { left, top, width, height };
      const bounds = frame.getBoundingClientRect();
      left += bounds.left + frame.clientLeft;
      top += bounds.top + frame.clientTop;
      view = frame.ownerDocument.defaultView;
    }
    return null;
  }

  function schedule() {
    if (!paint) paint = requestAnimationFrame(update);
  }

  function update() {
    paint = 0;
    const visible = [];
    for (const { id, anchor, original } of anchors) {
      if (anchor.kind === "viewport" || (!original && anchor.kind === "area")) continue;
      const candidates = [...docs].filter(([doc, { frames }]) => {
        const where = frameLocation(doc, frames);
        return where.page === anchor.page && where.frame === anchor.frame;
      });
      if (candidates.length !== 1) continue;
      const [doc] = candidates[0];
      let rect;
      if (anchor.kind === "area") {
        rect = { left: anchor.x - doc.defaultView.scrollX, top: anchor.y - doc.defaultView.scrollY, width: anchor.width, height: anchor.height };
      } else {
        rect = matchElement(doc, anchor, original)?.getBoundingClientRect();
      }
      const box = rect && position(doc, rect);
      if (box) visible.push({ id, ...box });
    }
    send("pins", { pins: visible, pages: [...docs].map(([doc, binding]) => frameLocation(doc, binding.frames)) });
  }

  function clearHighlight(binding) {
    if (binding.highlight) binding.highlight.hidden = true;
  }

  function highlight(doc, binding, left, top, width, height) {
    if (!binding.highlight) {
      const box = doc.createElement("div");
      box.setAttribute("aria-hidden", "true");
      box.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #2683ff;background:#2683ff25;box-sizing:border-box";
      binding.highlight = box;
      doc.documentElement.append(box);
    }
    Object.assign(binding.highlight.style, { left: left + "px", top: top + "px", width: width + "px", height: height + "px" });
    binding.highlight.hidden = false;
  }

  function bind(doc, frames) {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const binding = { controller, frames, highlight: null, observer: null };
    docs.set(doc, binding);
    const view = doc.defaultView;
    view.addEventListener("scroll", schedule, options);
    view.addEventListener("resize", schedule, options);
    view.addEventListener("hashchange", schedule, options);
    doc.addEventListener("load", discover, options);
    doc.addEventListener("pointermove", (event) => {
      if (!selection || !event.isTrusted) return;
      if (drag?.doc === doc) {
        highlight(doc, binding, Math.min(drag.x, event.clientX), Math.min(drag.y, event.clientY),
          Math.abs(drag.x - event.clientX), Math.abs(drag.y - event.clientY));
      } else if (event.target instanceof view.Element) {
        const rect = event.target.getBoundingClientRect();
        highlight(doc, binding, rect.left, rect.top, rect.width, rect.height);
      }
    }, options);
    doc.addEventListener("pointerdown", (event) => {
      if (!selection || !event.isTrusted || event.button !== 0 ||
          !(event.target instanceof view.Element) || event.target.matches("html, body")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      drag = { doc, x: event.clientX, y: event.clientY };
    }, options);
    doc.addEventListener("pointerup", (event) => {
      if (!selection || !event.isTrusted || event.button !== 0 || drag?.doc !== doc) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const where = frameLocation(doc, frames);
      const start = drag;
      drag = null;
      const width = Math.abs(event.clientX - start.x);
      const height = Math.abs(event.clientY - start.y);
      if (Math.max(width, height) >= 6) {
        const left = Math.min(start.x, event.clientX);
        const top = Math.min(start.y, event.clientY);
        const box = { left, top, width: Math.max(2, width), height: Math.max(2, height) };
        send("selected", { anchor: {
          ...where, kind: "area", x: Math.max(0, left + view.scrollX), y: Math.max(0, top + view.scrollY),
          width: box.width, height: box.height,
        }, rect: position(doc, box) });
      } else {
        const element = event.target;
        if (!(element instanceof view.Element)) return;
        const bounds = element.getBoundingClientRect();
        const style = view.getComputedStyle(element);
        send("selected", { anchor: {
          ...where, kind: "element", tag: element.localName, selector: selector(element).slice(0, 2000),
          id: element.id.slice(0, 300), testId: (element.getAttribute("data-testid") || "").slice(0, 300), label: label(element),
          context: {
            size: [bounds.width, bounds.height].map(Math.round).join(" × "),
            position: [bounds.left, bounds.top].map(Math.round).join(", "),
            viewport: [view.innerWidth, view.innerHeight].join(" × "),
            styles: ["display", "font-size", "line-height", "color", "background-color", "padding", "margin"]
              .map((name) => (name + ": " + style.getPropertyValue(name)).slice(0, 220)),
            nearby: [element.previousElementSibling, element.nextElementSibling]
              .filter(Boolean).map((item) => (item.localName + (label(item) ? " · " + label(item) : "")).slice(0, 180)),
          },
        }, rect: position(doc, bounds) });
      }
      selection = null;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      clearHighlight(binding);
    }, options);
    doc.addEventListener("click", (event) => {
      if (!suppressClick && (!selection || !(event.target instanceof view.Element) || event.target.matches("html, body"))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, options);
    doc.addEventListener("pointercancel", () => { drag = null; clearHighlight(binding); }, options);
    doc.addEventListener("keydown", (event) => {
      const edit = event.target instanceof view.HTMLElement &&
        (event.target.matches("input, textarea, select") || event.target.isContentEditable);
      if (!event.defaultPrevented && !event.isComposing && (event.ctrlKey || event.metaKey) &&
          event.shiftKey && event.key.toLowerCase() === "m" && !edit) {
        event.preventDefault();
        send("shortcut", { key: "toggle" });
      } else if (event.key === "Escape" && toolbarExpanded && !doc.querySelector("dialog:modal")) {
        event.preventDefault();
        event.stopImmediatePropagation();
        send("shortcut", { key: "escape" });
      }
    }, options);
    binding.observer = new MutationObserver((records) => {
      if (records.every(({ target }) => target === binding.highlight)) return;
      if (records.some(({ type, attributeName }) => type === "childList" || attributeName === "src")) discover();
      schedule();
    });
    binding.observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  }

  function discover() {
    const active = new Set();
    function visit(doc, frames) {
      if (!doc?.documentElement || !doc.defaultView || active.has(doc)) return;
      if (doc !== document && !doc.location.pathname.startsWith(root)) return;
      active.add(doc);
      if (!docs.has(doc)) bind(doc, frames);
      for (const frame of doc.querySelectorAll("iframe, frame")) {
        try { visit(frame.contentDocument, [...frames, frame.id || frame.name || selector(frame)]); } catch {
          // A third-party frame can be selected by its outer element.
        }
      }
    }
    visit(document, []);
    for (const [doc, binding] of docs) {
      if (active.has(doc)) continue;
      binding.controller.abort();
      binding.observer.disconnect();
      docs.delete(doc);
    }
    schedule();
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== origin || event.source !== window.parent || event.data?.channel !== channel || event.data.root !== root) return;
    if (event.data.type === "sync" && Array.isArray(event.data.anchors)) {
      anchors = event.data.anchors;
      selection = event.data.selection === "select" ? "select" : null;
      toolbarExpanded = event.data.expanded === true;
      if (!selection) {
        drag = null;
        docs.forEach(clearHighlight);
      }
      discover();
    }
  });
  send("ready");
})();
