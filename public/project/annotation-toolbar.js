(() => {
  "use strict";

  const source = document.currentScript;
  const hostName = "prototype-annotation-toolbar";
  if (!source || window.top !== window || document.querySelector(hostName)) return;

  const positionKey = "prototype.annotation.position";
  const settingsKey = "prototype.annotation.settings";
  const palette = [
    ["红色", "#ed454d"], ["橙色", "#f97316"], ["琥珀色", "#f59e0b"], ["绿色", "#22c55e"],
    ["青色", "#06b6d4"], ["蓝色", "#3478e6"], ["紫色", "#a855f7"], ["粉色", "#ec4899"],
  ];
  const pinStyles = [["circle", "圆形"], ["square", "圆角方块"], ["bookmark", "书签"], ["bubble", "气泡"], ["gradient", "渐变"]];
  const detailLevels = [["compact", "简洁"], ["standard", "标准"], ["detailed", "详细"]];
  const preferences = readPreferences();
  const scope = source.dataset.prototypeAnnotationScope;
  const defaultVersion = source.dataset.prototypeVersion;
  const teamApi = source.dataset.prototypeTeamApi;
  const focusAnnotation = source.dataset.prototypeFocusAnnotation;
  const reviewPath = source.dataset.prototypeReviewPath;
  const previewFrame = teamApi && document.getElementById("prototype-team-preview");
  const frameUrl = previewFrame ? new URL(previewFrame.src) : null;
  const channel = "prototype-team-review";
  const assetUrl = new URL("annotation-toolbar.css", source.src);
  const host = document.createElement(hostName);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = assetUrl.href;
  shadow.innerHTML = [
    '<div class="canvas" hidden><div class="highlight" hidden></div><div class="pins"></div></div>',
    '<div class="toolbar" role="toolbar" aria-label="原型标注工具">',
    ' <div class="tools" inert hidden>',
    '  <button class="icon selected" type="button" data-icon="select" title="文本标注" aria-label="文本标注" aria-pressed="true"></button>',
    '  <button class="icon" type="button" data-icon="image" title="图片模式" aria-label="图片模式" aria-pressed="false"></button>',
    '  <div class="separator"></div>',
    '  <button class="icon" type="button" data-icon="eye" title="显示标注" aria-label="显示标注" aria-pressed="true"></button>',
    '  <button class="icon" type="button" data-icon="copy" title="复制全部" aria-label="复制全部"></button>',
    '  <button class="icon" type="button" data-icon="download" title="导出 Markdown" aria-label="导出 Markdown"></button>',
    '  <button class="icon" type="button" data-icon="camera" title="截取当前标签页" aria-label="截取当前标签页" hidden></button>',
    '  <button class="icon" type="button" data-icon="trash" title="清空本页" aria-label="清空本页"></button>',
    '  <button class="icon" type="button" data-icon="list" title="本页标注" aria-label="本页标注"></button>',
    '  <button class="icon" type="button" data-icon="settings" title="标注设置" aria-label="标注设置"></button>',
    ' </div>',
    ' <button class="launcher icon" type="button" data-icon="open" title="展开标注工具" aria-label="展开标注工具" aria-expanded="false"></button>',
    '</div>',
    '<section class="popover editor" aria-label="编辑标注" hidden>',
    ' <div class="heading"><h2></h2><button class="icon" type="button" data-icon="close" title="关闭编辑" aria-label="关闭编辑"></button></div>',
    ' <label class="image-title" for="annotation-title" hidden>标注标题</label><input id="annotation-title" maxlength="120" hidden>',
    ' <label for="annotation-note">修改意见</label>',
    ' <textarea id="annotation-note" maxlength="2000" placeholder="例如：提交后禁用按钮，防止重复提交"></textarea>',
    ' <div id="annotation-mention-options" class="mention-options" role="listbox" aria-label="可提及人员" hidden></div>',
    ' <p class="mention-feedback" role="status" hidden></p>',
    ' <div class="image-actions" hidden><label class="file-label">添加图片<input type="file" accept="image/png,image/jpeg,image/webp"></label><button type="button" data-action="capture">截取当前标签页</button></div>',
    ' <div class="image-preview" hidden>',
    '  <button class="image-thumbnail" type="button" aria-label="放大查看标注图片" aria-haspopup="dialog" title="放大查看标注图片"><img alt="标注图片预览"></button>',
    '  <div class="actions"><button type="button" data-action="copy-image">复制图片</button><button type="button" data-action="save-image">下载图片</button><button type="button" data-action="remove-image">移除图片</button></div>',
    ' </div>',
    ' <div class="actions"><button type="button" data-action="delete" hidden>删除</button><button type="button" data-action="cancel">取消</button><button type="button" data-action="copy">复制</button><button type="button" class="primary" data-action="save">添加</button></div>',
    '</section>',
    '<section class="popover list-panel" aria-label="本页标注列表" hidden><div class="heading"><h2>本页标注</h2></div><ul></ul></section>',
    '<section class="popover settings" aria-label="标注设置" hidden><div class="heading"><h2>标注设置</h2></div>',
    ' <div class="settings-options"></div><button type="button" data-action="disable">关闭标注工具</button><p>关闭仅对当前页面生效。点击右下角小按钮恢复。</p>',
    '</section>',
    '<section class="popover clear-panel" role="dialog" aria-labelledby="annotation-clear-title" aria-describedby="annotation-clear-message" hidden>',
    ' <div class="heading"><h2 id="annotation-clear-title">清空本页标注</h2></div>',
    ' <p id="annotation-clear-message" role="status"></p>',
    ' <div class="actions"><button type="button" data-action="cancel-clear">取消</button><button type="button" class="destructive" data-action="confirm-clear" disabled>清空</button></div>',
    '</section>',
    '<dialog class="image-viewer" aria-label="标注图片大图">',
    ' <div class="image-viewer-panel">',
    '  <div class="image-viewer-actions">',
    '   <button type="button" data-action="toggle-image-size">原始大小</button>',
    '   <button class="icon" type="button" data-icon="close" aria-label="关闭大图" title="关闭大图" autofocus></button>',
    '  </div>',
    '  <div class="image-viewer-viewport" role="region" aria-label="图片查看区域" tabindex="-1"><img alt="标注图片"></div>',
    ' </div>',
    '</dialog>',
    '<div class="status" role="status" hidden></div>',
    '<div class="undo-toasts"></div>',
  ].join("\n");

  const icons = {
    open: '<rect x="5" y="5" width="3" height="14" rx="1"/><rect x="16" y="5" width="3" height="14" rx="1"/><path d="M10.5 12h3"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    select: '<path d="M4 4h6M4 4v6m16-6h-6m6 0v6M4 20h6m-6 0v-6m16 6h-6m6 0v-6"/><circle cx="12" cy="12" r="2"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>',
    eyeOff: '<path d="M3 3l18 18M10.5 6.1 12 6c6.5 0 10 6 10 6a15 15 0 0 1-3.1 3.4M7.1 7.3A15.4 15.4 0 0 0 2 12s3.5 6 10 6c1.3 0 2.5-.2 3.5-.6"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    trash: '<path d="M3 6h18m-2 0-1 14H6L5 6m4 0V3h6v3m-5 4v6m4-6v6"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h1m-1 6h1m-1 6h1"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="m10 3-1 3-3 1-3 3 2 2-1 3 2 3 3-1 2 4h3l1-3 3-1 3-3-2-2 1-3-2-3-3 1-2-4z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m3.5 17 5-4 3 2 4-5 5 5"/>',
    camera: '<path d="M4 7h4l2-3h4l2 3h4a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3"/>',
  };
  function setIcon(button, name) {
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
  }
  for (const button of shadow.querySelectorAll("[data-icon]")) setIcon(button, button.dataset.icon);
  shadow.append(style);

  const toolbar = shadow.querySelector(".toolbar");
  const launcher = shadow.querySelector(".launcher");
  const tools = shadow.querySelector(".tools");
  const canvas = shadow.querySelector(".canvas");
  const highlight = shadow.querySelector(".highlight");
  const pins = shadow.querySelector(".pins");
  const editor = shadow.querySelector(".editor");
  const noteInput = editor.querySelector("textarea");
  const mentionOptions = editor.querySelector(".mention-options");
  const mentionFeedback = editor.querySelector(".mention-feedback");
  const editorTitle = editor.querySelector("h2");
  const settings = shadow.querySelector(".settings");
  const settingsOptions = settings.querySelector(".settings-options");
  const listPanel = shadow.querySelector(".list-panel");
  const clearPanel = shadow.querySelector(".clear-panel");
  const clearMessage = clearPanel.querySelector("p");
  const clearConfirm = clearPanel.querySelector('[data-action="confirm-clear"]');
  const clearCancel = clearPanel.querySelector('[data-action="cancel-clear"]');
  const status = shadow.querySelector(".status");
  const undoToasts = shadow.querySelector(".undo-toasts");
  const eye = tools.querySelector('[data-icon="eye"]');
  const select = tools.querySelector('[data-icon="select"]');
  const imageMode = tools.querySelector('[data-icon="image"]');
  const camera = tools.querySelector('[data-icon="camera"]');
  const copyAll = tools.querySelector('[data-icon="copy"]');
  const exportMarkdown = tools.querySelector('[data-icon="download"]');
  const clearPage = tools.querySelector('[data-icon="trash"]');
  const listToggle = tools.querySelector('[data-icon="list"]');
  const titleInput = editor.querySelector("#annotation-title");
  const imageActions = editor.querySelector(".image-actions");
  const imagePreview = editor.querySelector(".image-preview");
  const imageThumbnail = imagePreview.querySelector(".image-thumbnail");
  const imageElement = imageThumbnail.querySelector("img");
  const imageViewer = shadow.querySelector(".image-viewer");
  const imageViewport = imageViewer.querySelector(".image-viewer-viewport");
  const fullImage = imageViewport.querySelector("img");
  const imageSizeButton = imageViewer.querySelector('[data-action="toggle-image-size"]');
  const annotations = [];
  const bindings = new Map();
  let minimized = false;
  let expanded = false;
  let selecting = true;
  let mode = "text";
  let database;
  let loaded = false;
  let loading;
  let saving = false;
  let captureRunning = false;
  let draftImage = null;
  let previewUrl;
  let pinsVisible = true;
  let nextNumber = 1;
  let pending = null;
  let clearLookup;
  let clearIds = [];
  let pointer = null;
  let hover = null;
  let launcherDrag = null;
  let position = getPosition();
  let startingFocus = null;
  let paintId = 0;
  let messageTimer = 0;
  let swallowedClick = null;
  let remotePages = [];
  let remotePins = new Map();
  let draftMentions = [];
  let previousNote = "";
  let beforeEdit;
  let mentionSearch;

  function hideMentionOptions() {
    mentionSearch?.controller.abort();
    mentionSearch = undefined;
    mentionOptions.hidden = true;
    mentionOptions.replaceChildren();
    mentionFeedback.hidden = true;
    noteInput.removeAttribute("aria-activedescendant");
  }

  function mentionAtCaret() {
    const end = noteInput.selectionStart;
    if (end !== noteInput.selectionEnd) return null;
    const match = /[@＠]([^@＠\r\n]{0,80})$/u.exec(noteInput.value.slice(0, end));
    if (!match || draftMentions.some(({ start, end }) => start <= match.index && match.index < end)) return null;
    return { start: match.index, end, query: match[1] };
  }

  function sameMentionQuery(a, b) {
    return a && b && a.start === b.start && a.end === b.end && a.query === b.query;
  }

  function updateMentionSearch() {
    const match = mentionAtCaret();
    if (sameMentionQuery(mentionSearch, match)) return;
    hideMentionOptions();
    if (!match || !pending || noteInput.readOnly) return;
    const search = { ...match, controller: new AbortController(), candidates: [], active: -1 };
    mentionSearch = search;
    const { signal } = search.controller;
    const timer = setTimeout(async () => {
      try {
        const { candidates } = await requestTeam("/mention-candidates?" + new URLSearchParams({ q: match.query }), { signal });
        if (mentionSearch !== search || !sameMentionQuery(search, mentionAtCaret())) return;
        search.candidates = candidates;
        for (const [index, candidate] of candidates.entries()) {
          const option = document.createElement("div");
          option.id = "annotation-mention-" + index;
          option.setAttribute("role", "option");
          option.setAttribute("aria-selected", "false");
          const name = document.createElement("strong");
          name.textContent = candidate.name;
          const details = document.createElement("small");
          details.textContent = candidate.departmentName + " · " + candidate.account;
          option.append(name, details);
          option.addEventListener("pointerdown", (event) => event.preventDefault());
          option.addEventListener("click", () => selectMention(search, candidate));
          mentionOptions.append(option);
        }
        mentionOptions.hidden = !candidates.length;
        mentionFeedback.textContent = "未找到匹配人员";
        mentionFeedback.hidden = Boolean(candidates.length);
        popoverPosition(editor, targetRect(pending));
      } catch {
        if (signal.aborted || mentionSearch !== search) return;
        mentionFeedback.textContent = "暂时无法搜索人员";
        mentionFeedback.hidden = false;
      }
    }, match.query ? 150 : 0);
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  }

  function trackMentionEdit() {
    const value = noteInput.value;
    const collapsed = beforeEdit?.start === beforeEdit?.end;
    const backwardDeletion = collapsed && beforeEdit?.type?.startsWith("delete") && beforeEdit.type.endsWith("Backward");
    const maxPrefix = backwardDeletion ? noteInput.selectionStart : beforeEdit?.start ?? Math.min(previousNote.length, value.length);
    const minSuffix = beforeEdit?.end ?? 0;
    let start = 0;
    while (start < maxPrefix && start < value.length && previousNote[start] === value[start]) start++;
    let oldEnd = previousNote.length;
    let newEnd = value.length;
    while (oldEnd > Math.max(start, minSuffix) && newEnd > start && previousNote[oldEnd - 1] === value[newEnd - 1]) {
      oldEnd--;
      newEnd--;
    }
    const delta = newEnd - oldEnd;
    draftMentions = draftMentions.flatMap((mention) => {
      if (mention.end <= start) return [mention];
      if (mention.start >= oldEnd) return [{ ...mention, start: mention.start + delta, end: mention.end + delta }];
      return [];
    });
    previousNote = value;
    beforeEdit = undefined;
  }

  function selectMention(search, { id, name }) {
    if (mentionSearch !== search || !sameMentionQuery(search, mentionAtCaret())) return;
    const token = "@" + name;
    if (noteInput.value.length - (search.end - search.start) + token.length > noteInput.maxLength) {
      announce("修改意见字数已达上限");
      return;
    }
    const separator = noteInput.value.length - (search.end - search.start) + token.length < noteInput.maxLength ? " " : "";
    beforeEdit = search;
    noteInput.setRangeText(token + separator, search.start, search.end, "end");
    trackMentionEdit();
    draftMentions.push({ userId: id, name, start: search.start, end: search.start + token.length });
    draftMentions.sort((a, b) => a.start - b.start);
    hideMentionOptions();
    noteInput.focus({ preventScroll: true });
  }

  function handleMentionKey(event) {
    if (!mentionSearch || event.composedPath()[0] !== noteInput) return false;
    if (event.key === "Escape") {
      hideMentionOptions();
      return true;
    }
    const { candidates, active } = mentionSearch;
    if (!candidates.length) return false;
    if (event.key === "Enter" && active >= 0) {
      selectMention(mentionSearch, candidates[active]);
      return true;
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return false;
    const direction = event.key === "ArrowDown" ? 1 : -1;
    const index = active < 0 && direction === -1 ? candidates.length - 1 : (active + direction + candidates.length) % candidates.length;
    mentionSearch.active = index;
    for (const [i, option] of [...mentionOptions.children].entries()) option.setAttribute("aria-selected", String(i === index));
    const option = mentionOptions.children[index];
    noteInput.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
    return true;
  }

  function syncPreview() {
    if (!frameUrl) return;
    const targets = [...annotations, ...(pending && !pending.pin && pending.anchor ? [pending] : [])];
    previewFrame.contentWindow?.postMessage({
      channel, root: frameUrl.pathname, type: "sync", expanded, selection: expanded && selecting &&
        !pending && clearPanel.hidden ? "select" : null,
      anchors: targets.filter((target) => target.anchor).map((target) => ({
        id: target.id, anchor: target.anchor, original: Number(defaultVersion) === target.detail.version,
      })),
    }, frameUrl.origin);
  }

  function remoteRect(rect) {
    return rect && [rect.left, rect.top, rect.width, rect.height].every(Number.isFinite) &&
      rect.left >= 0 && rect.top >= 0 && rect.width > 0 && rect.height > 0 ? rect : null;
  }

  function remoteTarget(anchor, version) {
    return {
      anchor, detail: {
        version, path: anchor.page || "/", page: anchor.page, frame: anchor.frame,
        selector: anchor.selector, text: anchor.label, tag: anchor.tag, id: anchor.id,
        testId: anchor.testId, context: anchor.context,
      },
      region: anchor.kind === "area" ? { left: anchor.x, top: anchor.y, width: anchor.width, height: anchor.height } : undefined,
      viewportOnly: anchor.kind === "viewport",
    };
  }

  if (frameUrl) {
    previewFrame.addEventListener("load", () => {
      remotePages = [];
      remotePins.clear();
      syncPreview();
      schedulePaint();
    });
    window.addEventListener("message", (event) => {
      if (event.origin !== frameUrl.origin || event.source !== previewFrame.contentWindow ||
          event.data?.channel !== channel || event.data.root !== frameUrl.pathname) return;
      const data = event.data;
      if (data.type === "ready") syncPreview();
      if (data.type === "pins" && Array.isArray(data.pins) && Array.isArray(data.pages)) {
        remotePages = data.pages.filter((page) => typeof page?.page === "string" && typeof page?.frame === "string");
        const ids = new Set(annotations.map(({ id }) => id));
        if (pending?.id) ids.add(pending.id);
        remotePins = new Map(data.pins.slice(0, ids.size).filter((pin) => ids.has(pin?.id) && remoteRect(pin)).map((pin) => [pin.id, pin]));
        schedulePaint();
      }
      if (data.type === "selected" && expanded && selecting && !pending && clearPanel.hidden &&
          ["element", "area"].includes(data.anchor?.kind) && typeof data.anchor.page === "string") {
        const target = { ...remoteTarget(data.anchor, Number(defaultVersion)), id: crypto.randomUUID(), mode };
        const rect = remoteRect(data.rect);
        if (rect) remotePins.set(target.id, rect);
        openEditor(target);
      }
      if (data.type === "shortcut" && data.key === "toggle") toggleToolbar();
      if (data.type === "shortcut" && data.key === "escape") {
        if (pending || !settings.hidden || !listPanel.hidden || !clearPanel.hidden) closePopover(true);
        else if (expanded) setExpanded(false);
      }
    });
  }

  function readPreferences() {
    const defaults = {
      textColor: palette[0][1], imageColor: palette[5][1],
      detail: "standard", pinStyle: "circle", autoClear: false,
    };
    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey)) ?? {};
      for (const key of ["textColor", "imageColor"]) {
        if (palette.some(([, color]) => color === saved[key])) defaults[key] = saved[key];
      }
      if (detailLevels.some(([value]) => value === saved.detail)) defaults.detail = saved.detail;
      if (pinStyles.some(([value]) => value === saved.pinStyle)) defaults.pinStyle = saved.pinStyle;
      defaults.autoClear = saved.autoClear === true;
    } catch {
      // The defaults remain available when the browser denies storage access.
    }
    return defaults;
  }

  function applyPreferences() {
    host.style.setProperty("--text-accent", preferences.textColor);
    host.style.setProperty("--image-accent", preferences.imageColor);
    host.dataset.pinStyle = preferences.pinStyle;
    updateToolbar();
  }

  function renderSettings() {
    const row = (label, content) => '<div class="setting-row"><span>' + label + '</span>' + content + '</div>';
    const option = (key, value, label, content = label, extra = "") =>
      '<button type="button" data-preference="' + key + '" data-value="' + value + '" aria-label="' +
      label + '" title="' + label + '" aria-pressed="' + (preferences[key] === value) + '" ' + extra + '>' + content + '</button>';
    const colors = (key, label) => '<div class="swatches">' + palette.map(([name, color]) =>
      option(key, color, label + " · " + name, "", 'style="--swatch:' + color + '"'),
    ).join("") + '</div>';
    const levels = '<div class="segments">' + detailLevels.map(([value, label]) => option("detail", value, label)).join("") + '</div>';
    const help = '<details><summary aria-label="输出详细度说明">?</summary><div class="detail-help">' +
      ["简洁显示目标、原始反馈和简短验收建议。", "标准增加页面、版本和定位信息。", "详细增加计算样式、位置、视口和相邻元素。"]
        .map((label) => '<p>' + label + '</p>').join("") + '</div></details>';
    const shapes = '<div class="pin-options">' + pinStyles.map(([value, label]) =>
      option("pinStyle", value, label, '<span class="pin-shape" data-shape="' + value + '">1</span>'),
    ).join("") + '</div>';
    settingsOptions.innerHTML = [
      row("文本模式颜色", colors("textColor", "文字颜色")),
      row("图片模式颜色", colors("imageColor", "图片颜色")),
      row("文本模式输出详细度", help + levels),
      row("序号样式", shapes),
      teamApi ? '<a class="original-preview">打开原始预览</a>' :
      '<label class="auto-clear"><span>用后自动清除</span><input type="checkbox" data-setting="autoClear"' +
        (preferences.autoClear ? " checked" : "") + '></label><p class="settings-hint">' +
        '成功复制全部、导出 Markdown 或下载或复制已保存的标注图片后清除对应标注。</p>',
    ].join("");
    const original = settingsOptions.querySelector(".original-preview");
    if (original) {
      original.href = frameUrl.href;
      original.target = "_blank";
      original.rel = "noreferrer";
    }
  }

  function savePreferences() {
    try {
      localStorage.setItem(settingsKey, JSON.stringify(preferences));
    } catch {
      // Changes still apply to this page.
    }
  }

  function getPosition() {
    try {
      const saved = JSON.parse(localStorage.getItem(positionKey));
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return saved;
    } catch {
      // Use the default dock if position preferences are unavailable.
    }
    return null;
  }

  function putOnTop() {
    const destination = [...document.querySelectorAll("dialog:modal")].at(-1) ?? document.documentElement;
    if (host.parentNode !== destination) destination.append(host);
  }

  function onDialogChange(event) {
    if (event.target instanceof HTMLDialogElement) putOnTop();
  }

  function updateToolbar() {
    host.hidden = false;
    tools.hidden = !expanded;
    tools.inert = !expanded;
    canvas.hidden = !expanded;
    toolbar.classList.toggle("expanded", expanded);
    toolbar.classList.toggle("minimized", minimized);
    host.classList.toggle("image-mode", mode === "image");
    select.setAttribute("aria-pressed", String(selecting && mode === "text"));
    select.classList.toggle("selected", selecting && mode === "text");
    imageMode.setAttribute("aria-pressed", String(selecting && mode === "image"));
    imageMode.classList.toggle("selected", selecting && mode === "image");
    camera.hidden = mode !== "image";
    copyAll.hidden = mode === "image";
    exportMarkdown.hidden = mode === "image";
    launcher.setAttribute("aria-expanded", String(expanded));
    const label = expanded ? "收起标注工具" : minimized ? "恢复标注工具" : "展开标注工具";
    launcher.setAttribute("aria-label", label);
    launcher.title = label;
    setIcon(launcher, expanded ? "close" : "open");
    syncPreview();
  }

  function setExpanded(value) {
    if (value === expanded) return;
    expanded = value;
    selecting = true;
    closePopover();
    pointer = null;
    hover = null;
    updateToolbar();
    if (position) moveToolbar(position.x, position.y);
    if (expanded) {
      putOnTop();
      if (!teamApi) {
        bindDocument(document);
        syncFrames();
      }
      window.addEventListener("resize", onResize);
      void loadNotes();
      schedulePaint();
    } else {
      for (const binding of bindings.values()) binding.abort();
      bindings.clear();
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(paintId);
      paintId = 0;
      if (startingFocus?.isConnected) startingFocus.focus({ preventScroll: true });
      startingFocus = null;
    }
  }

  function toggleToolbar() {
    minimized = false;
    if (!expanded) startingFocus = activeElement(document);
    setExpanded(!expanded);
  }

  function disableToolbar() {
    setExpanded(false);
    minimized = true;
    updateToolbar();
  }

  function activeElement(doc) {
    const element = doc.activeElement;
    if (element?.localName === "iframe" || element?.localName === "frame") {
      try {
        if (element.contentDocument) return activeElement(element.contentDocument);
      } catch {
        return element;
      }
    }
    return element;
  }

  function isEditable(target) {
    return target?.nodeType === Node.ELEMENT_NODE &&
      (target.matches("input, textarea, select") || target.isContentEditable);
  }

  function onKey(event) {
    if (event.defaultPrevented || event.isComposing) return;
    if (handleMentionKey(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === "Escape" && imageViewer.open) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeImageViewer();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m" &&
        (!isEditable(event.composedPath()[0]) || event.composedPath().includes(host))) {
      event.preventDefault();
      toggleToolbar();
    } else if (event.key === "Escape" && expanded) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (pending || !settings.hidden || !listPanel.hidden || !clearPanel.hidden) closePopover(true);
      else setExpanded(false);
    }
  }

  function syncFrames() {
    if (!expanded) return;
    const reachable = new Set([document]);
    for (const doc of reachable) {
      for (const frame of doc.querySelectorAll("iframe, frame")) {
        try {
          const child = frame.contentDocument;
          if (child?.documentElement) reachable.add(child);
        } catch {
          // A cross-origin frame can still be selected as an element in its parent.
        }
      }
    }
    for (const [doc, binding] of bindings) {
      if (!reachable.has(doc)) {
        binding.abort();
        bindings.delete(doc);
      }
    }
    for (const doc of reachable) bindDocument(doc);
  }

  function bindDocument(doc) {
    if (bindings.has(doc)) return;
    const binding = new AbortController();
    bindings.set(doc, binding);
    const options = { signal: binding.signal, capture: true };
    doc.addEventListener("pointerdown", onPointerDown, options);
    doc.addEventListener("pointermove", onPointerMove, options);
    doc.addEventListener("pointerup", onPointerUp, options);
    doc.addEventListener("pointercancel", clearPointer, options);
    doc.addEventListener("click", onClick, options);
    doc.addEventListener("scroll", schedulePaint, { ...options, passive: true });
    doc.addEventListener("load", syncFrames, options);
    if (doc !== document) doc.addEventListener("keydown", onKey, options);
    const observer = new MutationObserver((changes) => {
      if (changes.some((change) =>
        [...change.addedNodes, ...change.removedNodes].some((node) =>
          node.nodeType === Node.ELEMENT_NODE &&
          node !== host && (node.matches("iframe, frame") || node.querySelector("iframe, frame")),
        ),
      )) syncFrames();
      schedulePaint();
    });
    observer.observe(doc.documentElement, { subtree: true, childList: true, attributes: true });
    binding.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  }

  function candidate(event) {
    if (event.composedPath().includes(host) || event.button > 0) return null;
    const element = event.composedPath()[0];
    return element?.nodeType === Node.ELEMENT_NODE && !element.matches("html, body") ? element : null;
  }

  function onPointerDown(event) {
    const element = candidate(event);
    if (!selecting || pending || !clearPanel.hidden || !element) return;
    settings.hidden = true;
    listPanel.hidden = true;
    const point = pointInDocument(event);
    pointer = { id: event.pointerId, doc: element.ownerDocument, start: point, end: point };
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onPointerMove(event) {
    if (!selecting || pending || !clearPanel.hidden) return;
    const element = candidate(event);
    if (pointer?.id === event.pointerId && pointer.doc === event.currentTarget) {
      pointer.end = pointInDocument(event);
      event.stopImmediatePropagation();
    }
    hover = element;
    schedulePaint();
  }

  function onPointerUp(event) {
    if (pointer?.id !== event.pointerId || pointer.doc !== event.currentTarget) return;
    const completed = pointer;
    completed.end = pointInDocument(event);
    clearPointer();
    event.preventDefault();
    event.stopImmediatePropagation();
    swallowedClick = { doc: completed.doc, time: performance.now() };
    const element = candidate(event);
    const region = toRegion(completed);
    if (region) {
      openEditor({
        doc: completed.doc,
        region,
        element: null,
        detail: snapshot(completed.doc, null),
        mode,
      });
    } else if (element) openEditor({ doc: element.ownerDocument, element, detail: snapshot(element.ownerDocument, element), mode });
  }

  function onClick(event) {
    if (event.composedPath().includes(host)) return;
    const suppress = swallowedClick?.doc === event.currentTarget && performance.now() - swallowedClick.time < 500;
    swallowedClick = null;
    if (suppress || (selecting && !pending && clearPanel.hidden && candidate(event))) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  function clearPointer() {
    pointer = null;
    hover = null;
    schedulePaint();
  }

  function pointInDocument(event) {
    const view = event.currentTarget.defaultView;
    return { x: event.clientX + view.scrollX, y: event.clientY + view.scrollY };
  }

  function toRegion({ start, end }) {
    const width = Math.abs(start.x - end.x);
    const height = Math.abs(start.y - end.y);
    if (Math.max(width, height) < 6) return null;
    return { left: Math.min(start.x, end.x), top: Math.min(start.y, end.y), width: Math.max(2, width), height: Math.max(2, height) };
  }

  function targetRect(target) {
    if (target.viewportOnly) return null;
    if (teamApi) return remotePins.get(target.id) ?? null;
    const doc = targetDocument(target);
    if (!doc) return null;
    if (!target.region) {
      const element = target.element?.isConnected && target.element.ownerDocument === doc
        ? target.element : findElement(doc, target.detail);
      if (!element || !element.getClientRects().length) return null;
      return frameRect(doc, element.getBoundingClientRect());
    }
    const view = doc.defaultView;
    if (!view || (target.detail && versionFor(doc) !== target.detail.version)) return null;
    const { left, top, width, height } = target.region;
    return frameRect(doc, { left: left - view.scrollX, top: top - view.scrollY, width, height });
  }

  function frameRect(doc, rect) {
    // Translate through each same-origin frame, including border and CSS scale.
    let { left, top, width, height } = rect;
    for (let view = doc.defaultView; view !== window; ) {
      if (!view) return null;
      const frame = view.frameElement;
      if (!frame?.isConnected || frame.contentDocument !== view.document) return null;
      const right = Math.min(left + width, view.innerWidth);
      const bottom = Math.min(top + height, view.innerHeight);
      left = Math.max(0, left);
      top = Math.max(0, top);
      width = right - left;
      height = bottom - top;
      if (width <= 0 || height <= 0) return null;
      const box = frame.getBoundingClientRect();
      const x = box.width / (frame.offsetWidth || box.width || 1);
      const y = box.height / (frame.offsetHeight || box.height || 1);
      left = box.left + (left + frame.clientLeft) * x;
      top = box.top + (top + frame.clientTop) * y;
      width *= x;
      height *= y;
      view = frame.ownerDocument.defaultView;
    }
    return { left, top, width, height };
  }

  function selectorFor(element) {
    const parts = [];
    for (let current = element; current; current = current.parentElement) {
      if (current.id) {
        const id = "#" + CSS.escape(current.id);
        if (current.ownerDocument.querySelectorAll(id).length === 1) {
          parts.unshift(id);
          break;
        }
      }
      let position = 1;
      for (let sibling = current.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.localName === current.localName) position++;
      }
      parts.unshift(CSS.escape(current.localName) + ":nth-of-type(" + position + ")");
    }
    return parts.join(" > ");
  }

  function versionFor(doc) {
    return doc.querySelector("script[data-prototype-annotation-scope]")?.dataset.prototypeVersion || defaultVersion;
  }

  function pageKey(doc) {
    const { pathname, hash } = doc.location;
    const relative = pathname.replace(/^.*?\/(?:project\/[^/]+|share\/[^/]+|version-viewer\/[^/]+\/\d+)\/?/, "");
    return (relative === "index.html" ? "" : relative) + (/^#!?\//.test(hash) ? hash.split("?")[0] : "");
  }

  function framePath(doc) {
    const parts = [];
    for (let view = doc.defaultView; view && view !== window; ) {
      const frame = view.frameElement;
      if (!frame) break;
      parts.unshift(frame.id || frame.name || selectorFor(frame));
      view = frame.ownerDocument.defaultView;
    }
    return parts.join(" > ");
  }

  function targetDocument(target) {
    if (!target.detail) return target.doc;
    const matches = [...bindings.keys()].filter((doc) =>
      doc.defaultView && pageKey(doc) === target.detail.page && framePath(doc) === target.detail.frame,
    );
    return matches.length === 1 ? matches[0] : null;
  }

  function elementText(element) {
    return (element.getAttribute("aria-label") || element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 100);
  }

  function snapshot(doc, element) {
    const detail = { path: doc.location.pathname, page: pageKey(doc), frame: framePath(doc), version: versionFor(doc) };
    if (!element) return detail;
    detail.selector = selectorFor(element);
    detail.text = elementText(element);
    detail.tag = element.localName;
    detail.testId = element.getAttribute("data-testid");
    detail.id = element.id;
    const bounds = element.getBoundingClientRect();
    const view = doc.defaultView;
    const style = view.getComputedStyle(element);
    detail.context = {
      size: [bounds.width, bounds.height].map(Math.round).join(" × "),
      position: [bounds.left, bounds.top].map(Math.round).join(", "),
      viewport: [view.innerWidth, view.innerHeight].join(" × "),
      styles: ["display", "font-size", "line-height", "color", "background-color", "padding", "margin"]
        .map((name) => name + ": " + style.getPropertyValue(name)),
      nearby: [element.previousElementSibling, element.nextElementSibling]
        .filter(Boolean).map((item) => item.localName + (elementText(item) ? " · " + elementText(item) : "")),
    };
    return detail;
  }

  function findElement(doc, detail) {
    const { selector, text, tag, testId, id, version } = detail;
    if (!selector || !tag) return null;
    const sameVersion = versionFor(doc) === version;
    const matches = (item) => item.localName === tag && (!text || elementText(item) === text);
    try {
      for (const anchor of [
        testId && '[data-testid="' + CSS.escape(testId) + '"]',
        id && "#" + CSS.escape(id),
        sameVersion && selector,
      ]) {
        if (!anchor) continue;
        const candidates = doc.querySelectorAll(anchor);
        if (candidates.length === 1 && matches(candidates[0]) &&
            (sameVersion || testId || text)) return candidates[0];
      }
      if (!text) return null;
      const candidates = [...doc.querySelectorAll(CSS.escape(tag))].filter(matches);
      return candidates.length === 1 ? candidates[0] : null;
    } catch {
      return null;
    }
  }

  function getDatabase() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open("prototype-annotation-notes", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("notes", { keyPath: "id" }).createIndex("scope", "scope");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      database = undefined;
      throw error;
    });
    return database;
  }

  async function databaseAction(mode, action) {
    if (!scope) throw new Error("Annotation scope unavailable");
    const db = await getDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction("notes", mode);
      const request = action(transaction.objectStore("notes"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error);
    });
  }

  async function requestTeam(suffix, options) {
    const response = await fetch(teamApi + suffix, { ...options, cache: "no-store" });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.message ?? "暂时无法读取团队标注");
    }
    return response.status === 204 ? null : response.json();
  }

  function teamRecord(note) {
    return { ...note, ...remoteTarget(note.anchor, note.version) };
  }

  function loadTeamNotes() {
    if (loading) return loading;
    loading = requestTeam("?version=" + defaultVersion).then(({ annotations: notes }) => {
      const existing = new Map(annotations.map((note) => [note.id, note]));
      removeAnnotations(new Set(annotations.filter(({ id }) => !notes.some((note) => note.id === id)).map(({ id }) => id)));
      for (const note of notes) {
        const previous = existing.get(note.id);
        if (!previous) {
          addPin(teamRecord(note));
        } else if (previous !== pending) {
          const image = previous.imageUrl === note.imageUrl ? previous.image : null;
          Object.assign(previous, teamRecord(note), { image });
        }
        nextNumber = Math.max(nextNumber, note.number + 1);
      }
      if (!listPanel.hidden) renderList();
      syncPreview();
      schedulePaint();
      return true;
    }).catch((error) => {
      announce(error.message);
      return false;
    }).finally(() => { loading = undefined; });
    return loading;
  }

  async function loadTeamImage(target) {
    const imageUrl = target.imageUrl;
    target.loadingImage = true;
    editor.querySelector('[data-action="save"]').disabled = true;
    try {
      const response = await fetch(imageUrl, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const image = await response.blob();
      if (target.imageUrl === imageUrl) {
        target.image = image;
        if (pending === target && !draftImage) setDraftImage(image);
      }
    } catch {
      if (pending === target) announce("无法加载标注图片，请重新打开标注");
    } finally {
      target.loadingImage = false;
      if (pending === target) editor.querySelector('[data-action="save"]').disabled = false;
    }
  }

  async function saveTeamNote(target, { title, text, image }) {
    const trimOffset = noteInput.value.length - noteInput.value.trimStart().length;
    const mentions = draftMentions.map((mention) => ({ ...mention, start: mention.start - trimOffset, end: mention.end - trimOffset }));
    if (loading) await loading;
    const data = new FormData();
    data.set("annotation", JSON.stringify({
      id: target.id, title, text, mode: target.mode, version: target.detail.version, anchor: target.anchor,
      revision: target.revision, removeImage: Boolean(target.image && !image), mentions,
    }));
    if (image && image !== target.image) data.set("image", image, "标注图片");
    const { annotation } = await requestTeam(target.pin ? "/" + target.id : "", {
      method: target.pin ? "PATCH" : "POST", body: data,
    });
    Object.assign(target, teamRecord(annotation), { image });
    if (!target.pin) addPin(target);
    nextNumber = Math.max(nextNumber, target.number + 1);
    syncPreview();
  }

  async function deleteTeamNotes(ids, bulk) {
    if (loading) await loading;
    const notes = annotations.filter((note) => note.canEdit && ids.includes(note.id));
    const results = await Promise.allSettled(notes.map((note) => requestTeam("/" + note.id, { method: "DELETE" })));
    const removed = notes.filter((_, index) => results[index].status === "fulfilled");
    removeAnnotations(new Set(removed.map(({ id }) => id)));
    syncPreview();
    if (removed.length) showUndoNotice(bulk ? "已清空本页标注" : "已删除标注", removed);
    if (removed.length !== notes.length) announce("部分标注删除失败，请重试");
  }

  function viewportTarget() {
    if (!teamApi) return { doc: document, detail: snapshot(document, null), mode: "image", viewportOnly: true };
    const anchor = { kind: "viewport", ...(remotePages[0] ?? { page: "", frame: "" }) };
    return { ...remoteTarget(anchor, Number(defaultVersion)), id: crypto.randomUUID(), mode: "image" };
  }

  function loadNotes() {
    if (teamApi) return loadTeamNotes();
    if (loaded) return Promise.resolve();
    if (loading) return loading;
    loading = databaseAction("readonly", (notes) => notes.index("scope").getAll(scope))
      .then((records) => {
        records.sort((a, b) => a.number - b.number || a.id.localeCompare(b.id));
        for (const record of records) {
          if (!record.detail || !Number.isSafeInteger(record.number)) continue;
          addPin(record);
          nextNumber = Math.max(nextNumber, record.number + 1);
        }
        loaded = true;
        schedulePaint();
      })
      .catch(() => announce("无法读取本机已保存的标注"))
      .finally(() => { loading = undefined; });
    return loading;
  }

  function addPin(annotation) {
    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "pin";
    pin.dataset.mode = annotation.mode;
    if (teamApi) pin.dataset.owner = annotation.canEdit ? "self" : "teammate";
    pin.hidden = true;
    pin.textContent = String(annotation.number);
    pin.setAttribute("aria-label", "标注 " + annotation.number);
    if (teamApi) pin.title = annotation.authorName + " · V" + annotation.detail.version;
    pin.addEventListener("click", () => openEditor(annotation));
    annotation.pin = pin;
    annotations.push(annotation);
    pins.append(pin);
  }

  function pageNotes(entries = versionNotes()) {
    if (teamApi) return entries.filter(({ detail }) => remotePages.some(({ page, frame }) => page === detail.page && frame === detail.frame));
    const pages = new Set([...bindings.keys()].filter((doc) => doc.defaultView).map(pageKey));
    return entries.filter((item) => pages.has(item.detail.page));
  }

  function versionNotes(entries = annotations) {
    return entries.filter((item) => Number(item.detail?.version) <= Number(defaultVersion));
  }

  function place(element, rect) {
    element.style.left = rect.left + "px";
    element.style.top = rect.top + "px";
    if (rect.width !== undefined) element.style.width = rect.width + "px";
    if (rect.height !== undefined) element.style.height = rect.height + "px";
  }

  function schedulePaint() {
    if (expanded && !paintId) paintId = requestAnimationFrame(paint);
  }

  function paint() {
    paintId = 0;
    const region = pointer && toRegion(pointer);
    const target = pending ?? (region ? { doc: pointer.doc, region } :
      hover?.isConnected ? { doc: hover.ownerDocument, element: hover } : null);
    const rect = target && targetRect(target);
    highlight.hidden = !rect;
    highlight.classList.toggle("region", Boolean(region || pending?.region));
    if (rect) place(highlight, rect);

    const visible = new Set(pageNotes());
    for (const annotation of annotations) {
      const bounds = visible.has(annotation) && annotation.mode === mode && pinsVisible && targetRect(annotation);
      annotation.pin.hidden = !bounds || bounds.left >= innerWidth || bounds.top >= innerHeight ||
        bounds.left + bounds.width <= 0 || bounds.top + bounds.height <= 0;
      if (!annotation.pin.hidden) place(annotation.pin, { left: Math.max(0, bounds.left - 10), top: Math.max(0, bounds.top - 12) });
    }
  }

  function popoverPosition(panel, near) {
    const box = panel.getBoundingClientRect();
    const padding = 12;
    const left = near ? near.left + Math.min(near.width, 90) + padding : toolbar.getBoundingClientRect().left - box.width - padding;
    const top = near ? near.top + Math.min(near.height, 32) + padding : toolbar.getBoundingClientRect().top;
    place(panel, {
      left: Math.max(padding, Math.min(left, innerWidth - box.width - padding)),
      top: Math.max(padding, Math.min(top, innerHeight - box.height - padding)),
    });
  }

  function closePopover(restoreFocus = false) {
    const previousFocus = pending?.pin ?? (clearPanel.hidden ? launcher : clearPage);
    pending = null;
    hideMentionOptions();
    draftMentions = [];
    previousNote = "";
    beforeEdit = undefined;
    hover = null;
    editor.hidden = true;
    camera.hidden = mode !== "image";
    setDraftImage(null);
    listPanel.hidden = true;
    settings.hidden = true;
    clearPanel.hidden = true;
    clearLookup = undefined;
    clearIds = [];
    if (restoreFocus) previousFocus.focus({ preventScroll: true });
    syncPreview();
    schedulePaint();
  }

  function openEditor(target) {
    closePopover();
    pending = target;
    const isImage = target.mode === "image";
    const readonly = Boolean(teamApi && target.canEdit === false);
    editorTitle.textContent = (isImage ? "图片标注" : target.region ? "区域标注" : "文本标注") + " #" + (target.number ?? nextNumber);
    titleInput.hidden = !isImage;
    editor.querySelector(".image-title").hidden = !isImage;
    imageActions.hidden = !isImage;
    camera.hidden = true;
    titleInput.value = target.title ?? "";
    noteInput.value = target.text ?? "";
    previousNote = noteInput.value;
    draftMentions = [...(target.mentions ?? [])];
    editor.querySelector(".annotation-author")?.remove();
    if (teamApi && target.authorName) {
      const author = document.createElement("p");
      author.className = "annotation-author";
      author.textContent = target.authorName + " · 来源版本 V" + target.detail.version;
      editorTitle.parentElement.after(author);
    }
    editor.dataset.owner = readonly ? "teammate" : "self";
    titleInput.readOnly = readonly;
    noteInput.readOnly = readonly;
    if (readonly) imageActions.hidden = true;
    setDraftImage(target.image ?? null);
    editor.querySelector('[data-action="save"]').textContent = target.pin ? "保存" : "添加";
    editor.querySelector('[data-action="save"]').disabled = Boolean(target.loadingImage);
    editor.querySelector('[data-action="save"]').hidden = readonly;
    editor.querySelector('[data-action="delete"]').hidden = !target.pin || readonly;
    editor.querySelector('[data-action="remove-image"]').hidden = readonly;
    editor.hidden = false;
    popoverPosition(editor, targetRect(target));
    (isImage ? titleInput : noteInput).focus({ preventScroll: true });
    if (teamApi && target.imageUrl && !target.image && !target.loadingImage) {
      void loadTeamImage(target);
    }
    syncPreview();
    schedulePaint();
  }

  async function saveNote() {
    if (saving || captureRunning || !pending || pending.canEdit === false || pending.loadingImage) return;
    const target = pending;
    const text = noteInput.value.trim();
    const title = target.mode === "image" ? titleInput.value.trim() : "";
    const image = draftImage;
    if (!(text || title || image || (teamApi && target.imageUrl && !target.image))) {
      (target.mode === "image" ? titleInput : noteInput).focus({ preventScroll: true });
      return announce(target.mode === "image" ? "请填写标题或添加图片" : "请填写修改意见");
    }
    saving = true;
    hideMentionOptions();
    try {
      if (teamApi) {
        await saveTeamNote(target, { text, title, image });
        if (pending === target) closePopover(true);
        announce("已保存团队标注");
        return;
      }
      await loadNotes();
      const record = {
        id: target.id ?? crypto.randomUUID(),
        scope,
        number: target.number,
        mode: target.mode,
        text,
        title,
        image,
        region: target.region,
        detail: target.detail,
        viewportOnly: target.viewportOnly,
      };
      await databaseAction("readwrite", (notes) => {
        if (record.number) return notes.put(record);
        const request = notes.index("scope").getAll(scope);
        request.onsuccess = () => {
          record.number = request.result.reduce((number, item) => Math.max(number, item.number + 1), nextNumber);
          notes.add(record);
        };
        return request;
      });
      Object.assign(target, record);
      if (!target.pin) {
        nextNumber = record.number + 1;
        addPin(target);
      }
      if (pending === target) closePopover(true);
      announce("已保存在此浏览器");
    } catch (error) {
      announce(teamApi ? (error.message + "，内容已保留") : "保存失败，内容仍在编辑框，可复制后重试");
    } finally {
      saving = false;
    }
  }

  async function deleteNotes(ids, bulk = false) {
    if (saving || captureRunning || !ids.length) return;
    saving = true;
    if (bulk) closePopover(true);
    const removed = [];
    try {
      if (teamApi) {
        await deleteTeamNotes(ids, bulk);
        return;
      }
      await databaseAction("readwrite", (notes) => {
        let request;
        for (const id of ids) {
          request = notes.get(id);
          request.onsuccess = ({ target }) => {
            const record = target.result;
            if (record?.scope !== scope) return;
            removed.push(record);
            notes.delete(id);
          };
        }
        return request;
      });
      removeAnnotations(new Set(ids));
      if (removed.length) showUndoNotice(bulk ? "已清空本页标注" : "已删除标注", removed);
    } catch {
      announce(bulk ? "清空失败，请重试" : "删除失败，请重试");
    } finally {
      saving = false;
    }
  }

  function removeAnnotations(ids) {
    const listFocused = listPanel.contains(shadow.activeElement);
    if (ids.has(pending?.id)) {
      const editorFocused = editor.contains(shadow.activeElement);
      closePopover();
      if (editorFocused) launcher.focus({ preventScroll: true });
    }
    for (let index = annotations.length - 1; index >= 0; index--) {
      if (ids.has(annotations[index].id)) annotations.splice(index, 1)[0].pin.remove();
    }
    if (!listPanel.hidden) {
      renderList();
      if (listFocused) listToggle.focus({ preventScroll: true });
    }
    schedulePaint();
  }

  async function restoreNotes(records) {
    if (teamApi) {
      for (const record of records) {
        const { annotation } = await requestTeam("/" + record.id + "/restore", { method: "POST" });
        if (!annotations.some(({ id }) => id === record.id)) addPin(teamRecord(annotation));
      }
      syncPreview();
      if (!listPanel.hidden) renderList();
      schedulePaint();
      return;
    }
    const restored = [];
    await databaseAction("readwrite", (notes) => {
      const request = notes.index("scope").getAll(scope);
      request.onsuccess = () => {
        const existing = new Map(request.result.map((record) => [record.id, record]));
        const occupied = new Set(request.result.map((record) => record.number));
        let available = [...occupied, ...records.map((record) => record.number)]
          .reduce((number, used) => Math.max(number, used + 1), nextNumber);
        for (const record of records) {
          if (existing.has(record.id)) {
            restored.push(existing.get(record.id));
            continue;
          }
          const number = occupied.has(record.number) ? available++ : record.number;
          const replacement = { ...record, number };
          notes.add(replacement);
          occupied.add(number);
          restored.push(replacement);
        }
      };
      return request;
    });
    for (const record of restored) {
      if (!annotations.some((item) => item.id === record.id)) addPin(record);
      nextNumber = Math.max(nextNumber, record.number + 1);
    }
    if (!listPanel.hidden) renderList();
    schedulePaint();
  }

  async function showClearConfirmation() {
    const open = clearPanel.hidden;
    closePopover();
    if (!open) return;
    clearMessage.textContent = "正在读取本页标注…";
    clearConfirm.disabled = true;
    clearPanel.hidden = false;
    popoverPosition(clearPanel);
    clearCancel.focus({ preventScroll: true });
    const lookup = teamApi ? loadTeamNotes().then(() => annotations.filter((note) => note.canEdit))
      : databaseAction("readonly", (notes) => notes.index("scope").getAll(scope));
    clearLookup = lookup;
    try {
      const records = await lookup;
      if (clearLookup !== lookup) return;
      syncFrames();
      clearIds = pageNotes(versionNotes(records)).map((record) => record.id);
      if (!clearIds.length) {
        closePopover(true);
        return announce("本页暂无标注");
      }
      clearMessage.textContent = "确定清空本页的 " + clearIds.length + " 条标注？";
      clearConfirm.disabled = false;
      popoverPosition(clearPanel);
    } catch {
      if (clearLookup !== lookup) return;
      closePopover(true);
      announce(teamApi ? "无法读取团队标注" : "无法读取本机已保存的标注");
    }
  }

  async function showList() {
    const open = listPanel.hidden;
    closePopover();
    if (!open) return;
    await loadNotes();
    if (!expanded || pending || !clearPanel.hidden || !settings.hidden) return;
    renderList();
    listPanel.hidden = false;
    popoverPosition(listPanel);
  }

  function renderList() {
    const list = listPanel.querySelector("ul");
    list.replaceChildren();
    const entries = versionNotes().sort((a, b) => a.number - b.number);
    const current = new Set(pageNotes());
    if (!entries.length) {
      const item = document.createElement("li");
      item.textContent = "暂无标注";
      list.append(item);
    }
    for (const annotation of entries) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "list-entry";
      if (teamApi) button.dataset.owner = annotation.canEdit ? "self" : "teammate";
      const hint = !current.has(annotation) ? " · " + (annotation.detail.page || "原型首页") :
        !annotation.viewportOnly && !targetRect(annotation) ? " · " + "待重新定位" : "";
      button.textContent = "#" + annotation.number + " " +
        (annotation.title || annotation.text || "图片标注") + hint +
        (teamApi ? " · " + annotation.authorName + " · V" + annotation.detail.version : "");
      button.addEventListener("click", () => openEditor(annotation));
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon";
      remove.title = "删除标注 " + annotation.number;
      remove.setAttribute("aria-label", remove.title);
      setIcon(remove, "trash");
      remove.addEventListener("click", () => deleteNotes([annotation.id]));
      item.append(button);
      if (!teamApi || annotation.canEdit) item.append(remove);
      if (teamApi && annotation.detail.version !== Number(defaultVersion)) {
        const original = document.createElement("a");
        original.className = "annotation-version";
        original.href = reviewPath + "?version=" + annotation.detail.version;
        original.textContent = "查看原版 V" + annotation.detail.version;
        item.append(original);
      }
      list.append(item);
    }
    if (!listPanel.hidden) popoverPosition(listPanel);
  }

  function showSettings() {
    const open = settings.hidden;
    closePopover();
    if (open) {
      renderSettings();
      settings.hidden = false;
      popoverPosition(settings);
    }
  }

  function suggestedCheck(feedback) {
    if (/字号|字体|间距|对齐|窄屏|font|spacing|align|layout/i.test(feedback)) {
      return "检查调整后的字号、间距和窄屏布局。";
    }
    if (/点击|提交|重复|失败|交互|click|submit|action|interact/i.test(feedback)) {
      return "验证操作只触发预期行为，并检查失败或重复操作。";
    }
    return "检查目标元素是否符合反馈。";
  }

  function markdown(entries) {
    return ["# 项目标注", ...entries.map((entry) => {
      const { detail, region } = entry;
      const location = region ? "区域 " + [region.left, region.top, region.width, region.height].map(Math.round).join(", ") :
        [detail.selector, detail.text].filter(Boolean).join(" · ") || "当前视口";
      const heading = "## " + (entry.number ? "#" + entry.number + " " : "") +
        (entry.title || region ? "区域标注" : "元素标注");
      const lines = [heading, "- 定位：" + location];
      if (teamApi) lines.push("- 作者：" + entry.authorName, "- 来源版本：V" + detail.version);
      if (preferences.detail !== "compact" || entry.mode === "image") {
        lines.push("- 页面：" + detail.path, "- 版本：V" + detail.version);
      }
      if (entry.image) lines.push("- 已附图片");
      if (preferences.detail === "detailed" && detail.context) {
        const details = detail.context;
        lines.push("- 计算样式：" + details.styles.join(" | "),
          "- 屏幕位置：" + details.position + "，" + details.size,
          "- 视口：" + details.viewport);
        if (details.nearby.length) lines.push("- 相邻元素：" + details.nearby.join(" | "));
      }
      if (entry.text) lines.push("", entry.text, "", "- 建议验收：" + suggestedCheck(entry.text));
      return lines.join("\n");
    })].join("\n\n");
  }

  async function clearUsed(entries) {
    if (teamApi) return;
    const saved = entries.filter((entry) => entry.id);
    if (!preferences.autoClear || !saved.length) return;
    try {
      await databaseAction("readwrite", (notes) => {
        let request;
        for (const entry of saved) request = notes.delete(entry.id);
        return request;
      });
      removeAnnotations(new Set(saved.map((entry) => entry.id)));
      announce("已清除本次导出的标注");
    } catch {
      announce("导出成功，自动清除失败");
    }
  }

  async function copyNotes(entries, bulk = false) {
    if (!entries.length) return announce("暂无可复制的标注");
    try {
      await navigator.clipboard.writeText(markdown(entries));
      announce("已复制 Markdown");
      if (bulk) await clearUsed(entries);
    } catch {
      announce("剪贴板不可用，请使用导出");
    }
  }

  function exportNotes() {
    const entries = pageNotes().filter((note) => note.mode === "text");
    if (!entries.length) return announce("暂无可导出的标注");
    downloadFile(new Blob([markdown(entries)], { type: "text/markdown;charset=utf-8" }), "原型标注-V" + defaultVersion + ".md");
    void clearUsed(entries);
  }

  function downloadFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const download = document.createElement("a");
    download.href = url;
    download.download = filename;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function setOriginalImageSize(original) {
    imageViewport.classList.toggle("original-size", original);
    imageViewport.tabIndex = original ? 0 : -1;
    imageSizeButton.textContent = original ? "适应窗口" : "原始大小";
  }

  function closeImageViewer() {
    if (!imageViewer.open) return;
    imageViewer.close();
    fullImage.removeAttribute("src");
  }

  function setDraftImage(blob) {
    closeImageViewer();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    draftImage = blob;
    previewUrl = blob ? URL.createObjectURL(blob) : undefined;
    if (previewUrl) imageElement.src = previewUrl;
    else imageElement.removeAttribute("src");
    imagePreview.hidden = !blob;
    if (!editor.hidden) popoverPosition(editor, pending && targetRect(pending));
  }

  function acceptImage(blob) {
    if (!blob) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type) || blob.size > 10 * 1024 * 1024) {
      return announce("请添加 10 MB 以内的 PNG、JPEG 或 WebP 图片");
    }
    setDraftImage(blob);
  }

  function canvasBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Cannot create PNG")), "image/png");
    });
  }

  async function copyImage() {
    if (!draftImage) return;
    const entry = pending;
    try {
      const blob = draftImage;
      const png = blob.type === "image/png" ? blob : (async () => {
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
        bitmap.close();
        return canvasBlob(canvas);
      })();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      announce("已复制图片");
      if (entry?.image === blob) await clearUsed([entry]);
    } catch {
      announce("剪贴板不可用，请下载图片");
    }
  }

  async function snapshotTab(openAfterCapture = false) {
    if (captureRunning || saving) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      if (openAfterCapture) openEditor(viewportTarget());
      return announce("此浏览器无法截取标签页，请粘贴或添加图片");
    }
    captureRunning = true;
    const target = pending;
    let stream;
    let video;
    let timeout;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: "browser" },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: "include",
        surfaceSwitching: "exclude",
        monitorTypeSurfaces: "exclude",
      });
      const track = stream.getVideoTracks()[0];
      const surface = track?.getSettings().displaySurface;
      if (!track || (surface && surface !== "browser")) {
        announce("请选择当前原型标签页");
        return;
      }
      video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      host.classList.add("capturing");
      await Promise.race([
        (async () => {
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          video.srcObject = stream;
          await video.play();
          // A static tab may stop producing new frames once the first image is ready.
          if (video.requestVideoFrameCallback) await new Promise((resolve) => {
            const frame = video.requestVideoFrameCallback(() => {
              clearTimeout(fallback);
              resolve();
            });
            const fallback = setTimeout(() => {
              video.cancelVideoFrameCallback(frame);
              resolve();
            }, 250);
          });
        })(),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error("No captured frame")), 5000); }),
      ]);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await canvasBlob(canvas);
      if (!expanded || pending !== target) return;
      if (openAfterCapture) openEditor(viewportTarget());
      setDraftImage(blob);
      announce("已截取当前标签页");
    } catch (error) {
      announce(error?.name === "NotAllowedError" ? "已取消截图" : "截图失败，可粘贴或添加图片");
    } finally {
      clearTimeout(timeout);
      stream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
      host.classList.remove("capturing");
      captureRunning = false;
    }
  }

  function announce(content) {
    clearTimeout(messageTimer);
    status.textContent = content;
    status.hidden = false;
    messageTimer = setTimeout(() => { status.hidden = true; }, 2200);
  }

  function showUndoNotice(message, records) {
    const toast = document.createElement("div");
    toast.className = "undo-toast";
    toast.setAttribute("role", "group");
    toast.setAttribute("aria-label", message);
    const label = document.createElement("span");
    label.setAttribute("role", "status");
    const undo = document.createElement("button");
    undo.type = "button";
    undo.textContent = "撤销";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "icon";
    close.title = "关闭提示";
    close.setAttribute("aria-label", close.title);
    setIcon(close, "close");
    toast.append(label, undo, close);
    undoToasts.append(toast);
    label.textContent = message;

    let timer = setTimeout(dismiss, 5000);
    function dismiss() {
      clearTimeout(timer);
      toast.inert = true;
      toast.classList.add("dismissing");
      setTimeout(() => toast.remove(), 150);
    }
    close.addEventListener("click", dismiss);
    undo.addEventListener("click", async () => {
      clearTimeout(timer);
      undo.disabled = true;
      try {
        await restoreNotes(records);
        dismiss();
        announce("已撤销删除");
      } catch {
        announce("撤销失败，请重试");
        undo.disabled = false;
        timer = setTimeout(dismiss, 5000);
      }
    });
  }

  function onResize() {
    if (position) moveToolbar(position.x, position.y);
    if (pending) popoverPosition(editor, targetRect(pending));
    if (!settings.hidden) popoverPosition(settings);
    if (!listPanel.hidden) popoverPosition(listPanel);
    if (!clearPanel.hidden) popoverPosition(clearPanel);
    schedulePaint();
  }

  function moveToolbar(x, y) {
    const bounds = toolbar.getBoundingClientRect();
    position = {
      x: Math.max(8, Math.min(x, innerWidth - bounds.width - 8)),
      y: Math.max(8, Math.min(y, innerHeight - 8)),
    };
    toolbar.style.left = "min(" + position.x + "px, max(8px, calc(100vw - 62px)))";
    toolbar.style.bottom = "min(" + Math.max(innerHeight - position.y, 8) + "px, max(8px, calc(100vh - " + (bounds.height + 8) + "px)))";
    toolbar.style.right = "auto";
  }

  let dragged = false;
  launcher.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const bounds = toolbar.getBoundingClientRect();
    dragged = false;
    launcherDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: bounds.left, bottom: bounds.bottom };
    launcher.setPointerCapture(event.pointerId);
  });
  launcher.addEventListener("pointermove", (event) => {
    if (launcherDrag?.id !== event.pointerId) return;
    const dx = event.clientX - launcherDrag.x;
    const dy = event.clientY - launcherDrag.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;
    dragged = true;
    moveToolbar(launcherDrag.left + dx, launcherDrag.bottom + dy);
  });
  launcher.addEventListener("pointerup", () => {
    if (dragged) {
      try {
        localStorage.setItem(positionKey, JSON.stringify(position));
      } catch {
        // The new position still applies to this document.
      }
    }
    launcherDrag = null;
  });
  launcher.addEventListener("pointercancel", () => { launcherDrag = null; });
  launcher.addEventListener("click", () => {
    if (!dragged) toggleToolbar();
    dragged = false;
  });

  function setMode(value) {
    closePopover();
    selecting = mode !== value || !selecting;
    mode = value;
    updateToolbar();
    schedulePaint();
  }
  select.addEventListener("click", () => setMode("text"));
  imageMode.addEventListener("click", () => setMode("image"));
  camera.addEventListener("click", () => { void snapshotTab(true); });
  eye.addEventListener("click", () => {
    pinsVisible = !pinsVisible;
    eye.setAttribute("aria-pressed", String(pinsVisible));
    setIcon(eye, pinsVisible ? "eye" : "eyeOff");
    schedulePaint();
  });
  copyAll.addEventListener("click", () => copyNotes(pageNotes().filter((note) => note.mode === "text"), true));
  exportMarkdown.addEventListener("click", exportNotes);
  listToggle.addEventListener("click", showList);
  clearPage.addEventListener("click", showClearConfirmation);
  clearCancel.addEventListener("click", () => closePopover(true));
  clearConfirm.addEventListener("click", () => deleteNotes(clearIds, true));
  tools.querySelector('[data-icon="settings"]').addEventListener("click", showSettings);
  settings.querySelector('[data-action="disable"]').addEventListener("click", disableToolbar);
  settingsOptions.addEventListener("click", (event) => {
    const choice = event.target.closest("button[data-preference]");
    if (!choice) return;
    preferences[choice.dataset.preference] = choice.dataset.value;
    savePreferences();
    applyPreferences();
    const selector = '[data-preference="' + choice.dataset.preference + '"][data-value="' + choice.dataset.value + '"]';
    renderSettings();
    settingsOptions.querySelector(selector)?.focus({ preventScroll: true });
    popoverPosition(settings);
  });
  settingsOptions.addEventListener("change", (event) => {
    if (event.target.dataset.setting !== "autoClear") return;
    preferences.autoClear = event.target.checked;
    savePreferences();
  });
  editor.querySelector('[data-icon="close"]').addEventListener("click", () => closePopover(true));
  editor.querySelector('[data-action="cancel"]').addEventListener("click", () => closePopover(true));
  editor.querySelector('[data-action="delete"]').addEventListener("click", () => {
    if (pending?.id) void deleteNotes([pending.id]);
  });
  editor.querySelector('[data-action="save"]').addEventListener("click", saveNote);
  if (teamApi) {
    noteInput.setAttribute("aria-controls", mentionOptions.id);
    noteInput.setAttribute("aria-autocomplete", "list");
    noteInput.addEventListener("beforeinput", (event) => {
      beforeEdit = { start: noteInput.selectionStart, end: noteInput.selectionEnd, type: event.inputType };
    });
    noteInput.addEventListener("input", (event) => {
      trackMentionEdit();
      if (!event.isComposing) updateMentionSearch();
    });
    noteInput.addEventListener("compositionstart", hideMentionOptions);
    noteInput.addEventListener("compositionend", updateMentionSearch);
    noteInput.addEventListener("selectionchange", () => {
      if (mentionSearch && !sameMentionQuery(mentionSearch, mentionAtCaret())) hideMentionOptions();
    });
    noteInput.addEventListener("blur", hideMentionOptions);
  }
  imageElement.addEventListener("load", () => {
    if (!editor.hidden) popoverPosition(editor, pending && targetRect(pending));
  });
  imageThumbnail.addEventListener("click", () => {
    if (!previewUrl || imageViewer.open) return;
    setOriginalImageSize(false);
    fullImage.src = previewUrl;
    imageThumbnail.focus({ preventScroll: true });
    imageViewer.showModal();
  });
  imageSizeButton.addEventListener("click", () => {
    setOriginalImageSize(!imageViewport.classList.contains("original-size"));
  });
  imageViewer.querySelector('[data-icon="close"]').addEventListener("click", closeImageViewer);
  imageViewer.addEventListener("click", (event) => {
    if (event.target === imageViewer) closeImageViewer();
  });
  imageViewer.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeImageViewer();
  });
  editor.querySelector('[data-action="capture"]').addEventListener("click", () => { void snapshotTab(); });
  editor.querySelector('[data-action="copy-image"]').addEventListener("click", copyImage);
  editor.querySelector('[data-action="save-image"]').addEventListener("click", () => {
    if (!draftImage) return;
    downloadFile(draftImage, "原型截图." + draftImage.type.split("/")[1]);
    if (pending?.image === draftImage) void clearUsed([pending]);
  });
  editor.querySelector('[data-action="remove-image"]').addEventListener("click", () => setDraftImage(null));
  editor.querySelector('input[type="file"]').addEventListener("change", (event) => {
    acceptImage(event.target.files[0]);
    event.target.value = "";
  });
  editor.addEventListener("paste", (event) => {
    if (pending?.mode !== "image" || pending.canEdit === false) return;
    const image = [...(event.clipboardData?.files ?? [])].find((file) => file.type.startsWith("image/"));
    if (image) {
      event.preventDefault();
      acceptImage(image);
    }
  });
  editor.querySelector('[data-action="copy"]').addEventListener("click", () => {
    const value = noteInput.value.trim();
    if (pending && value) void copyNotes([{ ...pending, text: value }]);
    else announce("请填写修改意见");
  });

  host.hidden = true;
  if (teamApi) window.addEventListener("focus", () => { if (expanded && !saving) void loadTeamNotes(); });
  style.addEventListener("load", () => {
    applyPreferences();
    if (position) moveToolbar(position.x, position.y);
    document.addEventListener("toggle", onDialogChange, true);
    document.addEventListener("close", onDialogChange, true);
    document.addEventListener("keydown", onKey, true);
    if (teamApi && focusAnnotation) {
      setExpanded(true);
      void loadTeamNotes().then((loaded) => {
        if (!loaded || !expanded || pending) return;
        const target = annotations.find(({ id }) => id === focusAnnotation);
        if (target) {
          mode = target.mode;
          selecting = false;
          updateToolbar();
          openEditor(target);
        } else announce("标注已不可用");
      });
    }
  }, { once: true });
  style.addEventListener("error", () => host.remove(), { once: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", putOnTop, { once: true });
  } else {
    putOnTop();
  }
})();
