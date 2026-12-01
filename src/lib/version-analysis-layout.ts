import postcss, { type Rule } from "postcss";
import type { DefaultTreeAdapterTypes } from "parse5";

type Element = DefaultTreeAdapterTypes.Element;
export type LayoutElement = { node: Element; location: string };

const PROPERTIES = new Set([
  "display", "position", "grid-template-columns", "grid-template-rows", "grid-auto-flow", "grid-column", "grid-row",
  "flex-direction", "flex-wrap", "justify-content", "align-items", "order",
  "gap", "row-gap", "column-gap", "width", "min-width", "max-width", "height", "min-height", "max-height",
  "padding", "padding-inline", "padding-block", "margin", "margin-inline", "margin-block", "overflow", "overflow-x", "overflow-y",
]);
const SAFE_VALUE = /^[\w\s.,%()+*/-]+$/;
const SIMPLE_SELECTOR = /^(?:[a-z][\w-]*)?(?:[.#][\w-]+)*$/i;

function declaration(prop: string, value: string, important: boolean) {
  prop = prop.toLowerCase();
  value = value.trim().replace(/\s+/g, " ");
  if (!PROPERTIES.has(prop) || !value || value.length > 120 || !SAFE_VALUE.test(value)) return "";
  if (/(?:url|expression)\s*\(/i.test(value)) return "";
  return `${prop}: ${value}${important ? " !important" : ""}`;
}

export function inlineLayout(style: string) {
  try {
    const rule = postcss.parse(`element{${style}}`).first;
    if (rule?.type !== "rule") return [];
    return rule.nodes.flatMap((item) => item.type === "decl" ? [declaration(item.prop, item.value, item.important)] : []).filter(Boolean);
  } catch {
    return [];
  }
}

function selectorPart(selector: string) {
  const tag = /^[a-z][\w-]*/i.exec(selector)?.[0].toLowerCase();
  const ids = [...selector.matchAll(/#([\w-]+)/g)].map((match) => match[1]);
  const classes = [...selector.matchAll(/\.([\w-]+)/g)].map((match) => match[1]);
  return (node: Element) => (!tag || node.tagName === tag) &&
    ids.every((id) => node.attrs.some((attr) => attr.name === "id" && attr.value === id)) &&
    (!classes.length || classes.every((name) => node.attrs.find((attr) => attr.name === "class")?.value.split(/\s+/).includes(name)));
}

export function parseAnalysisSelector(selector: string) {
  const tokens = selector.trim().replace(/\s*>\s*/g, " > ").split(/\s+/);
  if (tokens.length > 9 || tokens.some((token, index) => token === ">"
    ? !index || index === tokens.length - 1 || tokens[index - 1] === ">"
    : !token || !SIMPLE_SELECTOR.test(token))) return undefined;
  const parts = tokens.flatMap((token, index) => token === ">" ? [] : [{ matches: selectorPart(token), direct: tokens[index - 1] === ">" }]);
  return (node: Element) => {
    if (!parts.at(-1)?.matches(node)) return false;
    let parent = node.parentNode;
    for (let index = parts.length - 2; index >= 0; index -= 1) {
      const direct = parts[index + 1].direct;
      let depth = 0;
      while (parent && "tagName" in parent && !parts[index].matches(parent)) {
        if (direct || depth++ >= 24) return false;
        parent = parent.parentNode;
      }
      if (!parent || !("tagName" in parent)) return false;
      parent = parent.parentNode;
    }
    return true;
  };
}

function locationsForSelector(selector: string, elements: LayoutElement[]) {
  const matches = parseAnalysisSelector(selector);
  if (!matches) return [];
  const locations = new Set<string>();
  for (const { node, location } of elements) {
    if (!matches(node)) continue;
    locations.add(location);
    if (locations.size >= 8) break;
  }
  return [...locations];
}

export function stylesheetHiddenSelectors(source: string) {
  const selectors = new Set<string>();
  let visited = 0;
  let incomplete = false;
  try {
    postcss.parse(source).walkRules((rule) => {
      if (++visited > 600) { incomplete = true; return false; }
      if (rule.parent?.type !== "root") return;
      if (!rule.nodes.some((node) => node.type === "decl" && isHiddenDeclaration(node.prop, node.value))) return;
      for (const selector of rule.selectors) {
        if (selectors.size >= 120) { incomplete = true; return false; }
        if (parseAnalysisSelector(selector)) selectors.add(selector);
        else if (!/\[hidden\]/.test(selector)) incomplete = true;
      }
    });
  } catch {
    incomplete = true;
  }
  return { selectors: [...selectors], incomplete };
}

function isHiddenDeclaration(property: string, value: string) {
  const prop = property.toLowerCase();
  const setting = value.trim().toLowerCase();
  return prop === "display" && setting === "none" || prop === "visibility" && (setting === "hidden" || setting === "collapse");
}

function responsiveContext(rule: Rule) {
  const contexts: string[] = [];
  for (let parent = rule.parent; parent?.type === "atrule"; parent = parent.parent) {
    if (parent.name !== "media" && parent.name !== "container") continue;
    const condition = parent.params.trim().replace(/\s+/g, " ");
    if (condition.length <= 120 && /^[\w\s():.%,/<>=-]+$/.test(condition)) contexts.unshift(condition);
  }
  return contexts.join(" 且 ");
}

export function stylesheetLayout(source: string, elements: LayoutElement[]) {
  const facts = new Set<string>();
  let seen = 0;
  try {
    const parsed = postcss.parse(source);
    parsed.walkRules((rule) => {
      if (++seen > 600 || facts.size >= 120) return false;
      const declarations = rule.nodes.flatMap((node) => node.type === "decl" ? [declaration(node.prop, node.value, node.important)] : []).filter(Boolean);
      if (!declarations.length) return;
      const selectors = rule.selectors.slice(0, 16);
      const matched = selectors.flatMap((selector) => locationsForSelector(selector, elements).map((location) => ({ location, selector })));
      if (!matched.length) return;
      const context = responsiveContext(rule);
      for (const { location, selector } of matched) {
        for (const value of declarations) {
          facts.add(`布局 [${location}] ${context ? `在 ${context} 时 ` : ""}${selector} ${value}`);
          if (facts.size >= 120) return false;
        }
      }
    });
  } catch {
    return { facts: [] as string[], incomplete: true };
  }
  return { facts: [...facts], incomplete: seen > 600 || facts.size >= 120 };
}
