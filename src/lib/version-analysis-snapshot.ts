import "server-only";

import { lstat, opendir } from "node:fs/promises";
import path from "node:path";
import { defaultTreeAdapter, parse, parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { readStoredFile, storedFileAbsolutePath } from "@/lib/file-storage";
import { isPrototypeEntryName } from "@/lib/prototype-entry";
import { collectRenderedMarkup } from "@/lib/version-analysis-markup";
import { inlineLayout, parseAnalysisSelector, stylesheetHiddenSelectors, stylesheetLayout, type LayoutElement } from "@/lib/version-analysis-layout";
import type { VersionReport } from "@/lib/version-history-types";

const MAX_DIRECTORY_ENTRIES = 512;
const MAX_DIRECTORY_DEPTH = 8;
const MAX_FILES = 64;
const MAX_FILE_BYTES = 384 * 1024;
const MAX_SNAPSHOT_BYTES = 3 * 1024 * 1024;
const MAX_HTML_NODES = 20_000;
const MAX_FACTS = 120;
const HTML_EXTENSION = /\.html?$/i;
const DOCUMENT_EXTENSION = /\.(?:md|txt)$/i;
const UI_ASSET_EXTENSION = /\.(?:css|[cm]?js)$/i;
const BUTTON_TYPES = new Set(["button", "reset", "submit"]);
const CONTROL_TAGS = new Set(["button", "input", "select", "textarea"]);
const TEXT_TAGS = new Set(["caption", "dd", "dt", "figcaption", "label", "legend", "li", "output", "p", "summary", "td", "th", "title"]);
const INLINE_TAGS = new Set(["b", "code", "em", "i", "mark", "small", "span", "strong", "sub", "sup", "u"]);
const REGION_TAGS = new Set(["article", "aside", "details", "dialog", "fieldset", "footer", "form", "header", "main", "nav", "section"]);
const INPUT_TYPES = new Set(["button", "checkbox", "color", "date", "datetime-local", "email", "file", "image", "month", "number", "password", "radio", "range", "reset", "search", "submit", "tel", "text", "time", "url", "week"]);
const SKIPPED_TAGS = new Set(["noscript", "script", "style", "template"]);
const TEXT_LIMIT = 120;

type Element = DefaultTreeAdapterTypes.Element;
type HtmlNode = DefaultTreeAdapterTypes.Node;

interface SnapshotFile {
  facts: string[];
  title?: string;
  pages?: string[];
  tableButtons?: Map<string, TableButton>;
  conditionalRegions?: ConditionalRegion[];
  incomplete: boolean;
}

interface TableButton {
  location: string;
  label: string;
  conditional: boolean;
  fromTemplate: boolean;
  disabled: boolean;
}

type ConditionalRegion = {
  identity: string | undefined;
  orderKey: string | undefined;
  name: string;
  instruction: string;
  evidence: string[];
  copy: { tag: string; kind: string; text: string }[];
  incomplete: boolean;
};

interface Snapshot {
  files: Map<string, SnapshotFile>;
  omitted: Set<string>;
  inventoryIncomplete: boolean;
}

export interface SnapshotChange {
  id: string;
  file: string;
  pages: string[];
  before: string[] | null;
  after: string[] | null;
}

export function redactAnalysisText(value: string, apiKey: string) {
  return (apiKey ? value.replaceAll(apiKey, "［已隐藏］") : value)
    .replace(/(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|www\.)[^\s<>]+/gi, "［网址］")
    .replace(/\bBearer\s+[^\s<>]+/gi, "［已隐藏］")
    .replace(/\b(?:sk-([a-z0-9_-]{12,})|gh[pousr]_[a-z0-9]{12,}|AIza[a-z0-9_-]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+)\b/gi, "［已隐藏］")
    .replace(/\b(?:api[_ -]?key|access[_ -]?token|authorization|secret|password|token)\s*[:=]\s*["']?[^\s"'<>]+/gi, "［已隐藏］")
    .replace(/\p{C}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function textLabel(value: string, apiKey: string) {
  return redactAnalysisText(value, apiKey).slice(0, TEXT_LIMIT);
}

function normalizeReference(value: string, file: string, extension: RegExp) {
  const target = value.trim();
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)|[\\\p{C}]/iu.test(target)) return undefined;
  const [destination, fragment] = target.split("#", 2);
  const rawPath = destination.split("?", 1)[0];
  try {
    const decoded = decodeURIComponent(rawPath);
    if (/[\\:?%#\p{C}]/u.test(decoded)) return undefined;
    const relative = !decoded ? file : decoded.startsWith("/")
      ? path.posix.normalize(decoded.slice(1))
      : path.posix.join(path.posix.dirname(file), decoded);
    if (relative.startsWith("../") || relative.startsWith("/") || !extension.test(relative)) return undefined;
    const hash = fragment && /^[\p{L}\p{N}_-]{1,48}$/u.test(fragment) ? `#${fragment}` : "";
    return `${relative}${hash}`;
  } catch {
    return undefined;
  }
}

function attr(element: Element, name: string) {
  return element.attrs.find((attribute) => attribute.name === name)?.value;
}

function isHidden(node: Element) {
  return SKIPPED_TAGS.has(node.tagName) || attr(node, "hidden") !== undefined ||
    /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:!important\s*)?(?:;|$)/i.test(attr(node, "style") ?? "");
}

function overlayKind(node: Element) {
  const role = attr(node, "role");
  const styles = (attr(node, "class") ?? "").split(/\s+/);
  if (styles.some((name) => /^(?:drawer|offcanvas|ant-drawer)$/.test(name))) return "抽屉";
  if (node.tagName === "dialog" || role === "dialog" || role === "alertdialog" ||
      styles.some((name) => /^(?:modal|dialog|ant-modal|el-dialog)$/.test(name))) return "弹窗";
  if (attr(node, "popover") !== undefined) return "浮层";
  return "";
}

function* walkHtml(root: HtmlNode, ignored?: Set<Element>, includeSources = false, includeOverlays = false, hidden = isHidden) {
  const pending = [root];
  while (pending.length) {
    const node = pending.pop()!;
    if (defaultTreeAdapter.isElementNode(node) && (hidden(node) || ignored?.has(node))) {
      if (includeSources && (node.tagName === "script" || node.tagName === "style")) { yield node; continue; }
      if (ignored?.has(node) || !includeOverlays || SKIPPED_TAGS.has(node.tagName) || !overlayKind(node)) continue;
    }
    yield node;
    if (defaultTreeAdapter.isElementNode(node) && node.tagName === "textarea") continue;
    if ("childNodes" in node) {
      for (let index = node.childNodes.length - 1; index >= 0; index -= 1) pending.push(node.childNodes[index]);
    }
  }
}

function visibleText(element: Element, apiKey: string, ignored?: Set<Element>, hidden = isHidden) {
  const parts: string[] = [];
  let length = 0;
  let visited = 0;
  for (const node of walkHtml(element, ignored, false, !!overlayKind(element), hidden)) {
    if (++visited > 512) break;
    if (!defaultTreeAdapter.isTextNode(node)) continue;
    parts.push(node.value.slice(0, 1_024));
    length += node.value.length;
    if (length > 1_024 || parts.length >= 48) break;
  }
  return redactAnalysisText(parts.join(" "), apiKey);
}

function innerText(element: Element, apiKey: string, hidden = isHidden) {
  return visibleText(element, apiKey, undefined, hidden).slice(0, TEXT_LIMIT);
}

function isHeading(node: Element) {
  return /^h[1-6]$/.test(node.tagName) || attr(node, "role") === "heading";
}

function isModuleTitle(node: Element) {
  return isHeading(node) || (attr(node, "class") ?? "").split(/\s+/).some((name) =>
    /^(?:card|section|panel|module|page)[-_]title$/.test(name));
}

function regionName(node: Element, labels: Map<string, string>, apiKey: string) {
  return textLabel(attr(node, "aria-label") || labels.get(attr(node, "aria-labelledby") ?? "") ||
    attr(node, "data-label") || "", apiKey);
}

function sectionOf(node: Element, labels: Map<string, string>, headings: Map<Element, string>, apiKey: string) {
  let depth = 0;
  for (let parent = node.parentNode; parent && "tagName" in parent && depth++ < 64; parent = parent.parentNode) {
    if (!REGION_TAGS.has(parent.tagName) && parent.tagName !== "body" && !overlayKind(parent)) continue;
    const label = regionName(parent, labels, apiKey) || headings.get(parent);
    if (label) return label;
  }
  return "";
}

function directlyVisibleText(node: Element, apiKey: string, hidden = isHidden) {
  const parts: string[] = [];
  for (const child of node.childNodes) {
    if (defaultTreeAdapter.isTextNode(child)) parts.push(child.value);
    else if (defaultTreeAdapter.isElementNode(child) && INLINE_TAGS.has(child.tagName)) parts.push(visibleText(child, apiKey, undefined, hidden));
  }
  return redactAnalysisText(parts.join(" "), apiKey);
}

function textFacts(text: string) {
  const parts: string[] = [];
  for (let offset = 0; offset < text.length; offset += TEXT_LIMIT) parts.push(text.slice(offset, offset + TEXT_LIMIT));
  return parts;
}

function visibleChildren(node: Element, tags: string[]) {
  return node.childNodes.filter((child): child is Element =>
    defaultTreeAdapter.isElementNode(child) && tags.includes(child.tagName) && !isHidden(child));
}

function tableActions(
  elements: Element[], apiKey: string, getModule: (table: Element) => string,
  fromTemplate = false, ignored?: Set<Element>,
) {
  const actions = new Map<string, TableButton>();
  const tables = elements.filter((element) => element.tagName === "table");
  for (const [index, table] of tables.entries()) {
    const rows = visibleChildren(table, ["thead", "tbody", "tfoot"]).flatMap((group) => visibleChildren(group, ["tr"]));
    const header = rows.find((row) => visibleChildren(row, ["th"]).length);
    if (!header) continue;
    const headerCells = visibleChildren(header, ["th", "td"]);
    const hasSpan = (cell: Element) => ["colspan", "rowspan"].some((name) => Number(attr(cell, name) ?? 1) !== 1);
    if (headerCells.some(hasSpan)) continue;
    const moduleName = getModule(table);
    const captionNode = visibleChildren(table, ["caption"])[0];
    const hidden = (node: Element) => isHidden(node) || ignored?.has(node) === true;
    const caption = textLabel(attr(table, "aria-label") || (captionNode ? innerText(captionNode, apiKey, hidden) : ""), apiKey);
    const group = [moduleName, caption].filter((name, offset, names) => name && names.indexOf(name) === offset).join(" → ");
    for (const row of rows) {
      const cells = visibleChildren(row, ["td", "th"]);
      if (row === header || cells.length !== headerCells.length || cells.some(hasSpan)) continue;
      for (const [column, cell] of cells.entries()) {
        const heading = innerText(headerCells[column], apiKey, hidden);
        if (!heading) continue;
        for (const node of walkHtml(cell, undefined, false, false, hidden)) {
          if (!defaultTreeAdapter.isElementNode(node) || (node.tagName !== "button" && attr(node, "role") !== "button")) continue;
          const label = innerText(node, apiKey, hidden) || textLabel(attr(node, "aria-label") || attr(node, "title") || "", apiKey);
          if (!label) continue;
          const location = [group, heading.endsWith("列") ? heading : `${heading}列`].filter(Boolean).join(" → ");
          const key = JSON.stringify([attr(table, "id") || index, heading, label]);
          const disabled = attr(node, "disabled") !== undefined || attr(node, "aria-disabled") === "true";
          const previous = actions.get(key);
          actions.set(key, { location, label, fromTemplate, conditional: false, disabled: previous ? previous.disabled && disabled : disabled });
          ignored?.add(node);
        }
      }
    }
  }
  return actions;
}

function templateActions(fragments: ReturnType<typeof collectRenderedMarkup>["fragments"], getModule: (target: string) => string, apiKey: string, title: string) {
  const templates = fragments.map(({ target, variants }) => ({
    target,
    variants: variants.map((variant) => {
      const elements = [...walkHtml(parseFragment(variant))].filter(defaultTreeAdapter.isElementNode);
      const headings = new Map<Element, string>();
      for (const heading of elements.filter(isModuleTitle)) {
        const text = innerText(heading, apiKey);
        for (let parent = heading.parentNode; text && parent && "tagName" in parent; parent = parent.parentNode) {
          if (!headings.has(parent)) headings.set(parent, text);
        }
      }
      return { elements, headings };
    }),
  }));
  const modules = new Map<string, string>();
  for (const { variants } of templates) {
    for (const { elements, headings } of variants) {
      for (const element of elements) {
        const id = attr(element, "id");
        if (!id || modules.has(id)) continue;
        for (let parent = element.parentNode; parent && "tagName" in parent; parent = parent.parentNode) {
          const heading = headings.get(parent);
          if (heading) { modules.set(id, heading); break; }
        }
      }
    }
  }
  const actions = new Map<string, TableButton>();
  const layoutElements: LayoutElement[] = [];
  for (const [index, { target, variants }] of templates.entries()) {
    const variantActions = variants.map(({ elements, headings }) => {
      const location = (node: Element) => headings.get(node) ||
        (node.parentNode && "tagName" in node.parentNode ? headings.get(node.parentNode) : "") ||
        (target && (modules.get(target) || getModule(target))) || title;
      for (const node of elements) {
        if (layoutElements.length >= 800) break;
        if (isLayoutElement(node) && location(node)) layoutElements.push({ node, location: location(node) });
      }
      return target === null ? new Map<string, TableButton>() : tableActions(elements, apiKey, location, true);
    });
    for (const [key, action] of new Map(variantActions.flatMap((variant) => [...variant]))) {
      const identity = JSON.stringify([target || index, key]);
      const previous = actions.get(identity);
      actions.set(identity, { ...action, conditional: !!previous || variantActions.some((variant) => !variant.has(key)) });
    }
  }
  return { actions, layoutElements };
}

function isLayoutElement(element: Element) {
  return REGION_TAGS.has(element.tagName) || ["div", "table", "body"].includes(element.tagName) || !!overlayKind(element);
}

function interfaceState(element: Element) {
  const states: string[] = [];
  const expanded = attr(element, "aria-expanded");
  const pressed = attr(element, "aria-pressed");
  if (expanded === "true" || expanded === "false") states.push(expanded === "true" ? "初始展开" : "初始收起");
  if (pressed === "true" || pressed === "false" || pressed === "mixed") states.push(pressed === "true" ? "初始按下" : pressed === "mixed" ? "初始混合" : "初始未按下");
  if (element.tagName === "details") states.push(attr(element, "open") === undefined ? "默认折叠" : "默认展开");
  return states.join("，");
}

function elementSource(element: Element) {
  return element.childNodes.filter(defaultTreeAdapter.isTextNode).map((text) => text.value).join("");
}

function assetReference(element: Element, file: string) {
  const css = element.tagName === "link" && (attr(element, "rel") ?? "").toLowerCase().split(/\s+/).includes("stylesheet");
  const js = element.tagName === "script" && /^(?:|module|(?:text|application)\/(?:java|ecma)script)$/i.test(attr(element, "type") ?? "");
  if (!css && !js) return undefined;
  const reference = attr(element, css ? "href" : "src");
  return reference ? normalizeReference(reference.split("#", 1)[0], file, css ? /\.css$/i : /\.[cm]?js$/i) : undefined;
}

type RevealClue = { instruction: string; source: string; page?: number; orderKey?: string };

function collectConditionalRegions(
  document: HtmlNode, file: string, apiKey: string,
  scripts: { source: string; file: string }[], styles: { source: string; file: string }[],
  visibility: ReturnType<typeof collectRenderedMarkup>["visibility"],
) {
  const rules = styles.slice(0, 16).map(({ source }) => stylesheetHiddenSelectors(source));
  const hiddenSelectors = [...new Set(rules.flatMap(({ selectors }) => selectors))];
  const matchers = hiddenSelectors.slice(0, 120).flatMap((selector) => {
    const match = parseAnalysisSelector(selector);
    return match ? [{ match, files: rules.flatMap((rule, index) => rule.selectors.includes(selector) ? [styles[index].file] : []) }] : [];
  });
  const hiddenNodes = new Map<Element, string[]>();
  const hiddenByCss = (element: Element) => hiddenNodes.has(element);
  const hidden = (element: Element) => isHidden(element) || hiddenByCss(element);
  const elements: Element[] = [];
  const ids = new Map<string, Element>();
  const seenIds = new Set<string>();
  let incomplete = hiddenSelectors.length > 120 || rules.some((rule) => rule.incomplete);
  let visited = 0;
  for (const node of walkHtml(document, undefined, false, false, (element) => SKIPPED_TAGS.has(element.tagName))) {
    if (++visited > MAX_HTML_NODES) { incomplete = true; break; }
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    elements.push(node);
    const cssFiles = matchers.flatMap(({ match, files }) => match(node) ? files : []);
    if (cssFiles.length) hiddenNodes.set(node, cssFiles);
    const id = attr(node, "id");
    if (!id) continue;
    if (seenIds.has(id)) ids.delete(id);
    else { seenIds.add(id); ids.set(id, node); }
  }
  const clues = new Map<Element, RevealClue[]>();
  function add(element: Element, clue: RevealClue) {
    const previous = clues.get(element) ?? [];
    if (previous.length < 8) clues.set(element, [...previous, clue]);
  }
  for (const clue of visibility.slice(0, 64)) {
    const match = parseAnalysisSelector(clue.selector);
    if (!match) { incomplete = true; continue; }
    const matched = elements.filter(match);
    const ordered = clue.list && matched.length > 1 && matched.every((element) =>
      element.parentNode === matched[0].parentNode && element.tagName === matched[0].tagName);
    for (const [index, element] of (clue.list ? matched : matched.slice(0, 1)).entries()) {
      if (!hidden(element)) continue;
      if (clue.kind === "class" && !hiddenByCss(element) && !attr(element, "class")?.split(/\s+/).includes(clue.className)) continue;
      const page = ordered ? index + 1 : undefined;
      add(element, {
        source: scripts[clue.source].file,
        instruction: page ? `按页面顺序切换到第 ${page} 页` : "操作显隐控件以显示该区域",
        page,
        orderKey: page ? `${clue.selector}:${matched.length}:${page}` : undefined,
      });
    }
  }
  incomplete ||= visibility.length > 64;
  for (const element of elements) {
    if (element.tagName === "details" && attr(element, "open") === undefined && !hidden(element)) {
      const summary = visibleChildren(element, ["summary"])[0];
      const label = summary && innerText(summary, apiKey);
      add(element, { source: file, instruction: label ? `展开「${label}」` : "展开折叠区块" });
    }
    const role = attr(element, "role");
    if (element.tagName !== "button" && element.tagName !== "a" && role !== "tab" && role !== "button") continue;
    const explicitTarget = attr(element, "popovertarget") || attr(element, "commandfor") ||
      attr(element, "data-bs-target") || attr(element, "data-target");
    const tab = role === "tab";
    const expanded = attr(element, "aria-expanded") !== undefined;
    if (!explicitTarget && !tab && !expanded) continue;
    const targetIds = (explicitTarget || attr(element, "aria-controls") || (tab && attr(element, "href")?.startsWith("#") ? attr(element, "href") : "") || "")
      .trim().split(/\s+/).slice(0, 4);
    const label = textLabel(attr(element, "aria-label") || innerText(element, apiKey), apiKey);
    for (const id of targetIds) {
      const target = ids.get(id.replace(/^#/, ""));
      if (target && target !== element && hidden(target) && !hidden(element)) {
        add(target, { source: file, instruction: label ? `点击「${label}」` : "打开关联控件" });
      }
    }
  }

  const regions: ConditionalRegion[] = [];
  const excluded = new Set<Element>();
  for (const [element, evidence] of clues) {
    if (regions.length >= 64) { incomplete = true; break; }
    let blocked = false;
    for (let parent = element.parentNode; parent && "tagName" in parent; parent = parent.parentNode) {
      if (hidden(parent) && !clues.has(parent)) { blocked = true; break; }
    }
    if (blocked) continue;
    const id = attr(element, "id");
    const labelledBy = attr(element, "aria-labelledby");
    const summary = element.tagName === "details" && visibleChildren(element, ["summary"])[0];
    const summaryLabel = summary ? innerText(summary, apiKey, hidden) : "";
    const identity = id && ids.has(id) ? `id:${id}` : labelledBy && ids.has(labelledBy) ? `label:${labelledBy}` :
      summaryLabel ? `summary:${summaryLabel}` : undefined;
    const pagination = evidence.find((item) => item.page);
    const nameNode = labelledBy && ids.get(labelledBy);
    const activeHidden = (node: Element) => node !== element && (hidden(node) || clues.has(node));
    const copy: ConditionalRegion["copy"] = [];
    const captured = new Set<Element>();
    let regionIncomplete = false;
    let nodes = 0;
    let heading = "";
    for (const node of walkHtml(element, undefined, false, false, activeHidden)) {
      if (++nodes > 2_000 || copy.length >= 160) { regionIncomplete = true; break; }
      if (!defaultTreeAdapter.isElementNode(node)) continue;
      if (node.tagName === "input" && attr(node, "type")?.toLowerCase() === "hidden") continue;
      const tag = node.tagName;
      if (element.tagName === "details" && tag === "summary") { captured.add(node); continue; }
      const fixed = isHeading(node) || TEXT_TAGS.has(tag) || CONTROL_TAGS.has(tag) || tag === "a" || tag === "option";
      let parent = node.parentNode;
      while (parent && "tagName" in parent && INLINE_TAGS.has(parent.tagName) && !captured.has(parent)) parent = parent.parentNode;
      if (parent && "tagName" in parent && captured.has(parent)) continue;
      const text = fixed ? visibleText(node, apiKey, undefined, activeHidden) || textLabel(attr(node, "aria-label") || attr(node, "placeholder") || "", apiKey)
        : directlyVisibleText(node, apiKey, activeHidden);
      if (!text) continue;
      captured.add(node);
      if (isHeading(node) && !heading) heading = text;
      const kind = isHeading(node) ? "标题" : tag === "button" || tag === "a" ? "操作文案" : "文案";
      if (text.length >= 1_024) regionIncomplete = true;
      for (const part of text.match(/[\s\S]{1,560}/gu) ?? []) {
        if (copy.length >= 160) { regionIncomplete = true; break; }
        copy.push({ tag, kind, text: part });
      }
    }
    const label = textLabel(attr(element, "aria-label") || (nameNode ? innerText(nameNode, apiKey, activeHidden) : "") || summaryLabel || heading || id || "", apiKey);
    const name = [pagination?.page && `第 ${pagination.page} 页`, label].filter(Boolean).join(" → ") || "交互区块";
    regions.push({ identity, orderKey: pagination?.orderKey, name, instruction: pagination?.instruction ?? evidence.at(-1)!.instruction,
      evidence: [...new Set([file, ...evidence.map(({ source }) => source), ...(hiddenNodes.get(element) ?? [])])], copy, incomplete: regionIncomplete });
    if (element.tagName === "details") for (const child of element.childNodes.filter(defaultTreeAdapter.isElementNode)) {
      if (child.tagName !== "summary") excluded.add(child);
    }
  }
  return { regions, hiddenByCss, excluded, incomplete };
}

function collectHtml(document: HtmlNode, file: string, apiKey: string, assets: Map<string, string>) {
  const elements: Element[] = [];
  let visited = 0;
  const scripts: { source: string; file: string }[] = [];
  const styles: { source: string; file: string }[] = [];
  for (const node of walkHtml(document, undefined, true, true)) {
    if (++visited > MAX_HTML_NODES) break;
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    const reference = assetReference(node, file);
    const source = reference && assets.get(reference);
    if (source && reference) (node.tagName === "script" ? scripts : styles).push({ source, file: reference });
    if (node.tagName === "style") styles.push({ source: elementSource(node), file });
    else if (node.tagName !== "script") elements.push(node);
    else if (!attr(node, "src") && /^(?:|module|(?:text|application)\/(?:java|ecma)script)$/i.test(attr(node, "type") ?? "")) {
      scripts.push({ source: elementSource(node), file });
    }
  }
  const template = collectRenderedMarkup(scripts.map((script) => script.source));
  const conditional = collectConditionalRegions(document, file, apiKey, scripts, styles, template.visibility);
  const initiallyHidden = (element: Element) => isHidden(element) || conditional.hiddenByCss(element) || conditional.excluded.has(element);
  const visible = elements.filter((element) => {
    let depth = 0;
    for (let node: HtmlNode | null = element; node && "tagName" in node; node = node.parentNode) {
      if (conditional.hiddenByCss(node) || conditional.excluded.has(node)) return false;
      if (++depth > 128) { conditional.incomplete = true; return false; }
    }
    return true;
  });

  const facts = new Set<string>();
  const featureFacts = new Set<string>();
  const assetFacts = new Map<string, Set<string>>();
  function addFact(fact: string, origin = file) {
    const target = origin === file ? featureFacts : assetFacts.get(origin) ?? new Set<string>();
    if (target.size < MAX_FACTS) target.add(redactAnalysisText(fact, apiKey).slice(0, 360));
    if (origin !== file) assetFacts.set(origin, target);
  }
  const labels = new Map<string, string>();
  const ids = new Map<string, Element>();
  const formLabels = new Map<string, string>();
  const headings = new Map<Element, string>();
  const capturedText = new Set<Element>();
  const titleElement = visible.find((element) => element.tagName === "title");
  const title = titleElement ? innerText(titleElement, apiKey, initiallyHidden) : undefined;
  for (const element of visible) {
    const id = attr(element, "id");
    const labelFor = attr(element, "for");
    if (id) { ids.set(id, element); labels.set(id, innerText(element, apiKey, initiallyHidden)); }
    if (element.tagName === "label" && labelFor) formLabels.set(labelFor, innerText(element, apiKey, initiallyHidden));
    if (isModuleTitle(element)) {
      for (let parent = element.parentNode; parent && "tagName" in parent; parent = parent.parentNode) {
        if (!REGION_TAGS.has(parent.tagName) && parent.tagName !== "body" && !overlayKind(parent)) continue;
        if (!headings.has(parent)) headings.set(parent, innerText(element, apiKey, initiallyHidden));
        break;
      }
    }
  }
  const ignored = new Set(conditional.excluded);
  for (const element of elements) if (conditional.hiddenByCss(element)) ignored.add(element);
  const moduleOf = (element?: Element) => (element ? sectionOf(element, labels, headings, apiKey) : "") || title || "";
  const tableButtons = tableActions(visible, apiKey, moduleOf, false, ignored);
  const generated = templateActions(template.fragments, (target) => ids.has(target) ? moduleOf(ids.get(target)) : "", apiKey, title || "");
  for (const [key, action] of generated.actions) tableButtons.set(key, action);
  const nodeName = (node: Element) => regionName(node, labels, apiKey) || headings.get(node) || "";
  const visibleName = (node: Element) => nodeName(node) || innerText(node, apiKey, initiallyHidden);
  const layoutElements: LayoutElement[] = [];
  for (const element of visible) {
    if (overlayKind(element)) {
      const name = nodeName(element);
      if (name) addFact(`${overlayKind(element)} [${moduleOf(element) || "页面"}] ${name}，${isHidden(element) || element.tagName === "dialog" && attr(element, "open") === undefined || attr(element, "popover") !== undefined ? "默认隐藏" : "页面声明"}`);
    }
    if (CONTROL_TAGS.has(element.tagName) || element.tagName === "a" || attr(element, "role") === "button" || attr(element, "role") === "tab") {
      const nativeTarget = attr(element, "popovertarget") || attr(element, "commandfor");
      const triggerTarget = attr(element, "data-bs-target") || attr(element, "data-target");
      const controlTargets = (nativeTarget || triggerTarget || attr(element, "aria-controls") || "").trim().split(/\s+/).slice(0, 4);
      for (const id of controlTargets) {
        const target = ids.get(id.startsWith("#") ? id.slice(1) : id);
        const label = target && visibleName(element);
        if (label && target && nodeName(target)) addFact(`交互 [${moduleOf(element)}] 「${label}」${nativeTarget || triggerTarget ? "操作" : "关联"}${overlayKind(target) || "区块"}「${nodeName(target)}」`);
      }
    }
    const state = interfaceState(element);
    if (state && visibleName(element)) addFact(`交互状态 [${moduleOf(element)}] 「${visibleName(element)}」${state}`);
    const children = visibleChildren(element, ["section", "article", "nav", "aside", "header", "main", "footer", "div"]);
    const order = children.filter((node) => !overlayKind(node)).map(nodeName).filter(Boolean).slice(0, 16);
    if (order.length > 1) addFact(`区块顺序 [${nodeName(element) || moduleOf(element) || "页面"}] ${order.join(" → ")}`);
    if (layoutElements.length < 1_500 && isLayoutElement(element)) {
      const location = nodeName(element) || moduleOf(element);
      if (!location) continue;
      layoutElements.push({ node: element, location });
      const inline = attr(element, "style");
      if (inline) for (const value of inlineLayout(inline)) addFact(`布局 [${location}] ${value}`);
    }
  }
  layoutElements.push(...generated.layoutElements);
  for (const dialog of template.dialogs) {
    const origin = scripts[dialog.source].file;
    const location = `[${title || file} → ${dialog.title}]`;
    addFact(`${dialog.kind} ${location} 由交互调用声明，触发及显示条件待核对`, origin);
    if (dialog.buttons.length) addFact(`${dialog.kind}按钮 ${location} ${dialog.buttons.join(" → ")}`, origin);
    for (const variant of dialog.variants) {
      const root = parseFragment(variant);
      let seen = 0;
      for (const node of walkHtml(root)) {
        if (++seen > 400) break;
        if (defaultTreeAdapter.isTextNode(node) && node.parentNode && !("tagName" in node.parentNode)) {
          const text = textLabel(node.value, apiKey);
          if (text) addFact(`${dialog.kind}文案 ${location} ${text}`, origin);
        }
        if (!defaultTreeAdapter.isElementNode(node)) continue;
        const label = innerText(node, apiKey) || textLabel(attr(node, "aria-label") || attr(node, "placeholder") || "", apiKey);
        const control = CONTROL_TAGS.has(node.tagName) && (attr(node, "type") ?? "").toLowerCase() !== "hidden";
        if (label && (TEXT_TAGS.has(node.tagName) || isHeading(node) || node.tagName === "option" || control)) {
          addFact(`${dialog.kind}内容 ${location} ${node.tagName} ${label}${attr(node, "required") !== undefined ? "，必填" : ""}`, origin);
        } else if (node.tagName === "div" || node.tagName === "span") {
          for (const part of textFacts(directlyVisibleText(node, apiKey))) {
            addFact(`${dialog.kind}文案 ${location} ${part}`, origin);
          }
        }
      }
    }
  }
  const events: Record<string, string> = { click: "点击", dblclick: "双击", change: "更改", input: "输入", submit: "提交" };
  for (const interaction of template.interactions) {
    const trigger = ids.get(interaction.trigger);
    const label = trigger && visibleName(trigger);
    if (!trigger || !label) continue;
    for (const effect of interaction.effects) {
      const target = /^(打开|关闭|切换)目标#(.+)$/.exec(effect);
      const destination = target && ids.get(target[2]);
      const description = target ? (destination && nodeName(destination) ? `${target[1]}${overlayKind(destination) || "区域"}「${nodeName(destination)}」` : "") : effect;
      if (description) addFact(`交互 [${moduleOf(trigger)}] ${events[interaction.event]}「${label}」 → ${description}，实际条件待核对`, scripts[interaction.source].file);
    }
  }
  let layoutIncomplete = false;
  for (const style of styles.slice(0, 16)) {
    const layout = stylesheetLayout(style.source, layoutElements);
    for (const fact of layout.facts) addFact(fact, style.file);
    layoutIncomplete ||= layout.incomplete;
  }
  for (const element of visible) {
    if (facts.size >= MAX_FACTS) break;
    const tag = element.tagName;
    const role = attr(element, "role");
    if (ignored.has(element)) { capturedText.add(element); continue; }
    const uiControl = CONTROL_TAGS.has(tag) || role === "button" || role === "tab" || role === "switch" || role === "checkbox";
    const container = REGION_TAGS.has(tag) || tag === "div" || tag === "span" || tag === "blockquote" || tag === "pre";
    const section = sectionOf(element, labels, headings, apiKey);
    const location = section ? " [" + section + "]" : "";
    if (REGION_TAGS.has(tag)) {
      const region = regionName(element, labels, apiKey) || headings.get(element);
      if (region) facts.add("区域 " + tag + " " + region);
    }
    if (tag === "nav" || role === "tablist") {
      const items: string[] = [];
      for (const node of walkHtml(element, ignored, false, false, initiallyHidden)) {
        if (!defaultTreeAdapter.isElementNode(node)) continue;
        if (node.tagName !== "button" && node.tagName !== "a" && attr(node, "role") !== "tab") continue;
        const label = innerText(node, apiKey, initiallyHidden) || regionName(node, labels, apiKey);
        if (label) items.push(label);
        if (items.length >= 16) break;
      }
      if (items.length) facts.add("顺序" + location + " " + items.join(" → ").slice(0, 300));
    }
    if (tag === "a") {
      const href = attr(element, "href");
      const label = innerText(element, apiKey, initiallyHidden) || regionName(element, labels, apiKey);
      const target = href && normalizeReference(href, file, HTML_EXTENSION);
      if (label || target) facts.add("navigation" + location + " " + label + (target ? " → " + textLabel(target, apiKey) : ""));
      capturedText.add(element);
    }
    if (tag === "img") {
      const description = textLabel(attr(element, "alt") || attr(element, "aria-label") || "", apiKey);
      if (description) facts.add("图片" + location + " " + description);
    }
    if (tag === "option") {
      const label = textLabel(attr(element, "label") ?? innerText(element, apiKey, initiallyHidden), apiKey);
      const selected = attr(element, "selected") !== undefined;
      const disabled = attr(element, "disabled") !== undefined;
      facts.add("option" + location + " " + label + " selected=" + selected + " disabled=" + disabled);
    }
    if (uiControl) {
      const type = (attr(element, "type") ?? "").toLowerCase();
      if (tag === "input" && type === "hidden") continue;
      const id = attr(element, "id");
      const parent = element.parentNode;
      const wrappedLabel = parent && "tagName" in parent && parent.tagName === "label" ? innerText(parent, apiKey, initiallyHidden) : "";
      const label = innerText(element, apiKey, initiallyHidden) || regionName(element, labels, apiKey) ||
        (id && formLabels.get(id)) || wrappedLabel || textLabel(attr(element, "placeholder") || "", apiKey);
      const controlType = tag === "input" ? "/" + (INPUT_TYPES.has(type) ? type : "text")
        : tag === "button" ? "/" + (BUTTON_TYPES.has(type) ? type : "submit") : "";
      const required = attr(element, "required") !== undefined || attr(element, "aria-required") === "true";
      const disabled = attr(element, "disabled") !== undefined || attr(element, "aria-disabled") === "true";
      const checked = attr(element, "checked") !== undefined || attr(element, "aria-checked") === "true";
      const selected = attr(element, "aria-selected") === "true";
      facts.add("control" + location + " " + (role || tag) + controlType + " " + label +
        " required=" + required + " disabled=" + disabled + (checked ? " checked=true" : "") + (selected ? " selected=true" : ""));
      capturedText.add(element);
    }
    if (!uiControl && (TEXT_TAGS.has(tag) || isHeading(element) || container)) {
      let parent = element.parentNode;
      while (parent && "tagName" in parent && INLINE_TAGS.has(parent.tagName) && !capturedText.has(parent)) parent = parent.parentNode;
      if (parent && "tagName" in parent && capturedText.has(parent)) continue;
      const text = container ? directlyVisibleText(element, apiKey, initiallyHidden) : visibleText(element, apiKey, ignored, initiallyHidden);
      if (text) {
        for (const part of textFacts(text)) {
          if (facts.size >= MAX_FACTS) break;
          facts.add(tag + location + " " + part);
        }
        capturedText.add(element);
      }
    }
  }
  return {
    facts: [...featureFacts, ...facts], title, tableButtons, assetFacts, conditionalRegions: conditional.regions,
    incomplete: template.incomplete || conditional.incomplete || layoutIncomplete || styles.length > 16 || visited > MAX_HTML_NODES ||
      featureFacts.size >= MAX_FACTS || facts.size >= MAX_FACTS,
  };
}

function collectDocument(source: string, apiKey: string): SnapshotFile {
  const prose = source.replace(/<!--[\s\S]*?-->/g, "");
  const facts: string[] = [];
  let fence: string | undefined;
  let section = "";
  for (const line of prose.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
      continue;
    }
    if (fence) continue;
    const heading = /^\s*#{1,6}\s+(.+)/.exec(line)?.[1];
    if (heading) section = textLabel(heading, apiKey);
    const text = redactAnalysisText(line, apiKey);
    if (!text) continue;
    for (const part of textFacts(text)) {
      if (facts.length >= MAX_FACTS) return { facts, incomplete: true };
      facts.push("说明文档" + (section ? " [" + section + "]" : "") + " " + part);
    }
  }
  return { facts, incomplete: false };
}

async function listSnapshotFiles(entryPath: string) {
  const entry = path.posix.basename(entryPath);
  const assets = new Set<string>();
  if (!isPrototypeEntryName(entry)) return { names: [entry], assets, incomplete: false, singleFile: true };

  const root = storedFileAbsolutePath(path.posix.dirname(entryPath));
  if (!(await lstat(root)).isDirectory()) throw new Error("Invalid snapshot directory");
  const names = [entry];
  const folders = [{ name: "", depth: 0 }];
  let remaining = MAX_DIRECTORY_ENTRIES;
  let incomplete = false;
  while (folders.length && remaining && names.length < MAX_FILES) {
    const { name: folder, depth } = folders.shift()!;
    const directory = await opendir(path.join(root, folder));
    for await (const item of directory) {
      if (!remaining || names.length >= MAX_FILES) { incomplete = true; break; }
      remaining -= 1;
      const name = path.posix.join(folder, item.name);
      if (item.isDirectory()) {
        if (depth < MAX_DIRECTORY_DEPTH) folders.push({ name, depth: depth + 1 });
        else incomplete = true;
      } else if (item.isFile() && name !== entry && (HTML_EXTENSION.test(name) || DOCUMENT_EXTENSION.test(name))) {
        names.push(name);
      } else if (item.isFile() && UI_ASSET_EXTENSION.test(name)) {
        assets.add(name);
      }
    }
  }
  return { names: [entry, ...names.slice(1).sort()], assets, incomplete: incomplete || folders.length > 0, singleFile: false };
}

async function collectSnapshot(entryPath: string, apiKey: string): Promise<Snapshot> {
  const normalizedEntry = entryPath.replaceAll("\\", "/");
  if (!HTML_EXTENSION.test(normalizedEntry) || normalizedEntry.split("/").some((part) => !part || part === "." || part === ".." || part.includes(":"))) {
    throw new Error("Invalid snapshot entry");
  }
  const entry = await lstat(storedFileAbsolutePath(normalizedEntry));
  if (!entry.isFile()) throw new Error("Invalid snapshot entry");

  const list = await listSnapshotFiles(normalizedEntry);
  const snapshot: Snapshot = { files: new Map(), omitted: new Set(), inventoryIncomplete: list.incomplete };
  const loadedAssets = new Map<string, string>();
  const root = path.posix.dirname(normalizedEntry);
  let remaining = MAX_SNAPSHOT_BYTES;
  async function readSource(name: string, file: string) {
    const storedPath = path.posix.join(root, name);
    const stats = await lstat(storedFileAbsolutePath(storedPath));
    if (!stats.isFile() || stats.size > MAX_FILE_BYTES || stats.size > remaining) {
      snapshot.omitted.add(file);
      return undefined;
    }
    const contents = await readStoredFile(storedPath);
    remaining -= contents.byteLength;
    return contents.toString("utf8");
  }
  for (const name of list.names) {
    const file = list.singleFile ? "index.html" : name;
    const source = await readSource(name, file);
    if (source === undefined) continue;
    if (!HTML_EXTENSION.test(file)) {
      snapshot.files.set(file, collectDocument(source, apiKey));
      continue;
    }
    const document = parse(source);
    const references = new Set<string>();
    for (const node of walkHtml(document, undefined, true)) {
      if (references.size >= 24) { snapshot.inventoryIncomplete = true; break; }
      if (!defaultTreeAdapter.isElementNode(node)) continue;
      const reference = assetReference(node, file);
      if (reference && list.assets.has(reference)) references.add(reference);
    }
    for (const reference of references) {
      if (loadedAssets.has(reference) || snapshot.omitted.has(reference)) continue;
      if (loadedAssets.size >= 64) { snapshot.omitted.add(reference); continue; }
      const asset = await readSource(reference, reference);
      if (asset !== undefined) loadedAssets.set(reference, asset);
    }
    const assets = new Map([...references].flatMap((reference) => loadedAssets.has(reference) ? [[reference, loadedAssets.get(reference)!] as const] : []));
    const { assetFacts, ...html } = collectHtml(document, file, apiKey, assets);
    snapshot.files.set(file, html);
    for (const [assetFile, facts] of assetFacts) {
      const existing = snapshot.files.get(assetFile);
      const merged = [...new Set([...(existing?.facts ?? []), ...facts])];
      snapshot.files.set(assetFile, {
        facts: merged.slice(0, MAX_FACTS),
        pages: [...new Set([...(existing?.pages ?? []), html.title || file])].slice(0, 16),
        incomplete: merged.length >= MAX_FACTS,
      });
    }
  }
  return snapshot;
}

function isIncomplete(snapshot: Snapshot) {
  return snapshot.inventoryIncomplete || snapshot.omitted.size > 0 ||
    [...snapshot.files.values()].some((file) => file.incomplete);
}

function buttonDescription(label: string, button?: TableButton) {
  if (!button) return `未显示「${label}」按钮`;
  if (button.conditional) return `「${label}」按钮按条件显示${button.disabled ? "，按钮禁用" : ""}`;
  return `显示「${label}」按钮${button.disabled ? "，按钮禁用" : ""}`;
}

function compareTableButtons(file: string, before: Map<string, TableButton> | undefined, after: Map<string, TableButton> | undefined) {
  const rows: VersionReport["rows"] = [];
  let needsVerification = false;
  for (const key of new Set([...(before?.keys() ?? []), ...(after?.keys() ?? [])])) {
    const oldButton = before?.get(key);
    const newButton = after?.get(key);
    if (oldButton && newButton && oldButton.conditional === newButton.conditional && oldButton.disabled === newButton.disabled) continue;
    const button = (newButton ?? oldButton)!;
    const fromTemplate = oldButton?.fromTemplate || newButton?.fromTemplate;
    needsVerification ||= !!fromTemplate;
    const display = newButton ? `确认「${button.label}」按钮${newButton.disabled ? "已禁用" : "出现"}` : `确认「${button.label}」按钮已移除`;
    rows.push({
      page: button.location.slice(0, 600),
      changeType: oldButton && newButton ? "调整按钮显示" : newButton ? "新增按钮" : "移除按钮",
      before: buttonDescription(button.label, oldButton),
      after: buttonDescription(button.label, newButton),
      verification: `在${button.location}中${display}${fromTemplate ? "，并核对显示条件" : ""}`.slice(0, 600),
      evidence: [file],
    });
  }
  return { rows, needsVerification };
}

function compareConditionalCopy(before: ConditionalRegion[], after: ConditionalRegion[], apiKey: string) {
  const rows: VersionReport["rows"] = [];
  const residualBefore: string[] = [];
  const residualAfter: string[] = [];
  let incomplete = false;
  const pending = new Set(after);
  function findMatch(region: ConditionalRegion, key: "identity" | "orderKey") {
    const value = region[key];
    if (!value || before.filter((item) => item[key] === value).length !== 1) return undefined;
    const matches = after.filter((item) => item[key] === value);
    const match = matches[0];
    return matches.length === 1 && pending.has(match) ? match : undefined;
  }
  function addResidual(region: ConditionalRegion, copy: ConditionalRegion["copy"], destination: string[]) {
    for (const { kind, text } of copy) destination.push(`交互后可见 ${kind} [${region.name}] ${text}`);
  }
  for (const previous of before) {
    const ordered = findMatch(previous, "orderKey");
    const current = findMatch(previous, "identity") ?? (!previous.identity && !ordered?.identity ? ordered : undefined);
    incomplete ||= previous.incomplete;
    if (!current) {
      addResidual(previous, previous.copy, residualBefore);
      incomplete = true;
      continue;
    }
    pending.delete(current);
    incomplete ||= current.incomplete;
    const oldCopy = previous.copy;
    const newCopy = current.copy;
    // A matching sequence of content kinds lets us quote the corresponding text blocks directly.
    if (oldCopy.length !== newCopy.length || oldCopy.some((item, index) => item.tag !== newCopy[index].tag)) {
      addResidual(previous, oldCopy.filter((item) => !newCopy.some((value) => value.kind === item.kind && value.text === item.text)), residualBefore);
      addResidual(current, newCopy.filter((item) => !oldCopy.some((value) => value.kind === item.kind && value.text === item.text)), residualAfter);
      incomplete = true;
      continue;
    }
    for (const [index, oldItem] of oldCopy.entries()) {
      const newItem = newCopy[index];
      if (oldItem.text === newItem.text) continue;
      rows.push({
        page: current.name,
        changeType: `调整${newItem.kind}`,
        before: oldItem.text,
        after: newItem.text,
        verification: `${current.instruction}，核对${newItem.kind}和实际显示条件。`,
        evidence: [...new Set([...previous.evidence, ...current.evidence].map((file) => redactAnalysisText(file, apiKey)))],
      });
    }
  }
  for (const region of pending) {
    addResidual(region, region.copy, residualAfter);
    incomplete = true;
  }
  const uniqueRows = [...new Map(rows.map((row) => [JSON.stringify(row), row])).values()];
  return { rows: uniqueRows, residualBefore, residualAfter, incomplete };
}

export async function compareVersionSnapshots(beforePath: string, afterPath: string, apiKey: string) {
  const [before, after] = await Promise.all([collectSnapshot(beforePath, apiKey), collectSnapshot(afterPath, apiKey)]);
  const changes: SnapshotChange[] = [];
  const tableReport: VersionReport = { rows: [], needsVerification: false };
  const conditionalReport: VersionReport = { rows: [], needsVerification: false };
  let coverageIncomplete = isIncomplete(before) || isIncomplete(after);
  for (const file of new Set([...before.files.keys(), ...after.files.keys()])) {
    const oldFile = before.files.get(file);
    const newFile = after.files.get(file);
    if ((!oldFile && (before.inventoryIncomplete || before.omitted.has(file))) ||
        (!newFile && (after.inventoryIncomplete || after.omitted.has(file)))) continue;
    const tableChanges = compareTableButtons(redactAnalysisText(file, apiKey), oldFile?.tableButtons, newFile?.tableButtons);
    tableReport.rows.push(...tableChanges.rows);
    tableReport.needsVerification ||= tableChanges.needsVerification;
    const conditional = compareConditionalCopy(oldFile?.conditionalRegions ?? [], newFile?.conditionalRegions ?? [], apiKey);
    conditionalReport.rows.push(...conditional.rows);
    conditionalReport.needsVerification ||= conditional.rows.length > 0;
    coverageIncomplete ||= conditional.incomplete;
    const removed = oldFile && [...oldFile.facts.filter((fact) => !newFile?.facts.includes(fact)), ...conditional.residualBefore];
    const added = newFile && [...newFile.facts.filter((fact) => !oldFile?.facts.includes(fact)), ...conditional.residualAfter];
    if (oldFile && newFile && !removed?.length && !added?.length) continue;
    changes.push({
      id: `E${changes.length + 1}`,
      file,
      pages: HTML_EXTENSION.test(file) ? [...new Set([oldFile?.title || file, newFile?.title || file])]
        : [...new Set([...(oldFile?.pages ?? []), ...(newFile?.pages ?? [])])],
      before: removed ?? null,
      after: added ?? null,
    });
  }
  return { changes, tableReport, conditionalReport, incomplete: coverageIncomplete };
}
