import { parse, type AnyNode } from "acorn";

const UNKNOWN = "\uE000";
const HTML_TAG = /<\/?[a-z][\w-]*(?=[\s/>])/i;
const MAX_VARIANTS = 8;
const MAX_MARKUP = 48_000;
const MAX_RENDER_TARGETS = 32;

type Projection = { variants: string[]; incomplete: boolean };
type Interaction = { trigger: string; event: string; effects: string[] };
type VisibilityTarget = { selector: string; list: boolean };
export type VisibilityClue = VisibilityTarget & { source: number } & (
  { kind: "hidden" | "display" } | { kind: "class"; className: string }
);
const DIALOG_HELPERS: Readonly<Record<string, string>> = {
  modal: "弹窗", openModal: "弹窗", showModal: "弹窗", confirmDialog: "确认弹窗", openDrawer: "抽屉", showDrawer: "抽屉",
};
const UI_METHODS: Readonly<Record<string, string>> = {
  showModal: "打开", showPopover: "打开", close: "关闭", hidePopover: "关闭", togglePopover: "切换",
};

function combine(left: Projection, right: Projection): Projection {
  const variants: string[] = [];
  let incomplete = left.incomplete || right.incomplete;
  for (const prefix of left.variants) {
    for (const suffix of right.variants) {
      if (prefix.length + suffix.length > MAX_MARKUP) {
        incomplete = true;
        continue;
      }
      const joined = prefix + suffix;
      if (variants.includes(joined)) continue;
      if (variants.length === MAX_VARIANTS) return { variants, incomplete: true };
      variants.push(joined);
    }
  }
  return { variants, incomplete };
}

// Recover static HTML from common rendering expressions without evaluating the prototype.
function project(node: AnyNode | null | undefined, depth = 0): Projection {
  const literal = (value: string, incomplete = false): Projection => ({ variants: [value], incomplete });
  if (depth > 128) return literal(UNKNOWN, true);
  const next = (value: AnyNode | null | undefined) => project(value, depth + 1);
  switch (node?.type) {
    case "Literal":
      return literal(typeof node.value === "string" ? node.value : UNKNOWN);
    case "TemplateLiteral": {
      let result = literal(node.quasis[0].value.cooked ?? UNKNOWN);
      for (const [index, expression] of node.expressions.entries()) {
        result = combine(combine(result, next(expression)), literal(node.quasis[index + 1].value.cooked ?? UNKNOWN));
      }
      return result;
    }
    case "BinaryExpression":
      if (node.operator === "+") return combine(next(node.left), next(node.right));
      break;
    case "ConditionalExpression":
    case "LogicalExpression": {
      if (node.type === "LogicalExpression" && node.operator !== "&&") break;
      const yes = next(node.type === "ConditionalExpression" ? node.consequent : node.right);
      const no = node.type === "ConditionalExpression" ? next(node.alternate) : literal("");
      const variants = [...new Set([...yes.variants, ...no.variants])];
      if (!variants.some((variant) => HTML_TAG.test(variant))) return literal(UNKNOWN, yes.incomplete || no.incomplete);
      return { variants: variants.slice(0, MAX_VARIANTS), incomplete: yes.incomplete || no.incomplete || variants.length > MAX_VARIANTS };
    }
    case "CallExpression": {
      const { callee } = node;
      if (callee.type !== "MemberExpression" || callee.computed || callee.property.type !== "Identifier") break;
      if (callee.property.name === "join") return next(callee.object);
      if (callee.property.name !== "map" && callee.property.name !== "flatMap") break;
      const callback = node.arguments[0];
      if (callback?.type !== "ArrowFunctionExpression" && callback?.type !== "FunctionExpression") break;
      if (callback.body.type !== "BlockStatement") return next(callback.body);
      const returned = callback.body.body.find((statement) => statement.type === "ReturnStatement");
      return next(returned?.argument);
    }
  }
  return literal(UNKNOWN);
}

function targetId(expression: AnyNode) {
  if (expression.type !== "CallExpression") return "";
  const target = expression.arguments[0];
  if (target?.type !== "Literal" || typeof target.value !== "string") return "";
  const callee = expression.callee;
  const name = callee.type === "Identifier" ? callee.name
    : callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee.property.name : "";
  const selector = name === "getElementById" ? `#${target.value}` : target.value;
  return ["$", "querySelector", "getElementById"].includes(name) && /^#[\w-]{1,80}$/.test(selector) ? selector.slice(1) : "";
}

function dialogButtons(node: AnyNode | undefined) {
  if (node?.type !== "ArrayExpression") return [];
  return node.elements.slice(0, 12).flatMap((item) => {
    if (item?.type !== "ObjectExpression") return [];
    const label = item.properties.find((property) => property.type === "Property" && !property.computed &&
      ((property.key.type === "Identifier" && property.key.name === "label") || (property.key.type === "Literal" && property.key.value === "label")));
    return label?.type === "Property" && label.value.type === "Literal" && typeof label.value.value === "string"
      ? [label.value.value.trim().slice(0, 100)] : [];
  }).filter(Boolean);
}

function memberName(node: AnyNode) {
  if (node.type !== "MemberExpression") return "";
  if (!node.computed && node.property.type === "Identifier") return node.property.name;
  return node.property.type === "Literal" && typeof node.property.value === "string" ? node.property.value : "";
}

function literalString(node: AnyNode | null | undefined) {
  return node?.type === "Literal" && typeof node.value === "string" ? node.value : "";
}

function visibilityTarget(node: AnyNode | null | undefined, bindings: Map<string, VisibilityTarget | null>): VisibilityTarget | undefined {
  if (node?.type === "Identifier") return bindings.get(node.name) ?? undefined;
  if (node?.type === "ArrayExpression" && node.elements.length === 1 && node.elements[0]?.type === "SpreadElement") {
    return visibilityTarget(node.elements[0].argument, bindings);
  }
  if (node?.type !== "CallExpression") return undefined;
  const id = targetId(node);
  if (id) return { selector: `#${id}`, list: false };
  const name = memberName(node.callee);
  if (name === "from" && node.callee.type === "MemberExpression" && node.callee.object.type === "Identifier" && node.callee.object.name === "Array") {
    return visibilityTarget(node.arguments[0], bindings);
  }
  const selector = literalString(node.arguments[0]);
  if (name !== "querySelector" && name !== "querySelectorAll" || !selector || selector.length > 120) return undefined;
  return { selector, list: name === "querySelectorAll" };
}

function visibilityChange(node: AnyNode) {
  if (node.type === "AssignmentExpression" && node.operator === "=" && node.left.type === "MemberExpression") {
    const property = memberName(node.left);
    const { object } = node.left;
    if (property === "hidden" && !(node.right.type === "Literal" && Boolean(node.right.value))) {
      return { object, kind: "hidden" } as const;
    }
    if ((property === "display" || property === "visibility") && object.type === "MemberExpression" && memberName(object) === "style") {
      const value = literalString(node.right).toLowerCase().trim();
      if (value !== "none" && value !== "hidden" && value !== "collapse") return { object: object.object, kind: "display" } as const;
    }
    return undefined;
  }
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return undefined;
  const { object } = node.callee;
  const method = memberName(node.callee);
  const argument = literalString(node.arguments[0]);
  if ((method === "removeAttribute" || method === "toggleAttribute" && !(node.arguments[1]?.type === "Literal" && node.arguments[1].value === true)) && argument === "hidden") {
    return { object, kind: "hidden" } as const;
  }
  if (object.type !== "MemberExpression" || memberName(object) !== "classList") return undefined;
  const hiddenClass = /(?:^|[-_])(?:hidden|hide|collapsed|invisible|d-none)(?:$|[-_])/i.test(argument);
  const visibleClass = /(?:^|[-_])(?:show|shown|open|visible|active|expanded)(?:$|[-_])/i.test(argument);
  const force = node.arguments[1]?.type === "Literal" ? node.arguments[1].value : undefined;
  if (hiddenClass && (method === "remove" || method === "toggle" && force !== true) ||
      visibleClass && (method === "add" || method === "toggle" && force !== false)) {
    return { object: object.object, kind: "class", className: argument } as const;
  }
}

function collectVisibility(ast: AnyNode, source: number) {
  const clues: VisibilityClue[] = [];
  const callbackTargets = new WeakMap<AnyNode, VisibilityTarget>();
  const pending = [{ node: ast, bindings: new Map<string, VisibilityTarget | null>() }];
  let visited = 0;
  while (pending.length) {
    if (++visited > 36_000 || clues.length >= 64) return { clues, incomplete: true };
    const item = pending.pop()!;
    const { node } = item;
    let { bindings } = item;
    if (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression") {
      bindings = new Map(bindings);
      for (const param of node.params) if (param.type === "Identifier") bindings.set(param.name, null);
      const callbackTarget = callbackTargets.get(node);
      if (callbackTarget && node.params[0]?.type === "Identifier") bindings.set(node.params[0].name, callbackTarget);
    }
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier") {
      bindings.set(node.id.name, visibilityTarget(node.init, bindings) ?? null);
    }
    if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && memberName(node.callee) === "forEach") {
      const target = visibilityTarget(node.callee.object, bindings);
      const callback = node.arguments[0];
      if (target?.list && (callback?.type === "ArrowFunctionExpression" || callback?.type === "FunctionExpression")) {
        // Keep the list selector so the matched elements can be located in document order.
        callbackTargets.set(callback, target);
      }
    }
    const change = visibilityChange(node);
    if (change) {
      const target = visibilityTarget(change.object, bindings);
      if (target) {
        clues.push(change.kind === "class" ? { ...target, source, kind: change.kind, className: change.className }
          : { ...target, source, kind: change.kind });
      }
    }
    for (const value of Object.values(node).reverse()) {
      const children = Array.isArray(value) ? [...value].reverse() : [value];
      for (const child of children) {
        if (child && typeof child === "object" && "type" in child) pending.push({ node: child as AnyNode, bindings });
      }
    }
  }
  return { clues, incomplete: false };
}

export function collectRenderedMarkup(scripts: string[]) {
  const fragments: { target: string | null; variants: string[] }[] = [];
  const dialogs: { kind: string; title: string; variants: string[]; buttons: string[]; source: number }[] = [];
  const interactions: (Interaction & { source: number })[] = [];
  const visibility: VisibilityClue[] = [];
  let incomplete = false;
  let visited = 0;
  for (const [sourceIndex, source] of scripts.entries()) {
    const hasVisibility = /\b(?:hidden|classList|display|visibility)\b/.test(source);
    const hasMarkup = /\b(?:innerHTML|addEventListener|modal|openModal|showModal|confirmDialog|openDrawer|showDrawer)\b/.test(source);
    if (!hasVisibility && !hasMarkup) continue;
    let ast: AnyNode;
    try {
      ast = parse(source, { ecmaVersion: "latest", sourceType: "module", allowReturnOutsideFunction: true });
    } catch {
      incomplete = true;
      continue;
    }
    if (hasVisibility) {
      const found = collectVisibility(ast, sourceIndex);
      visibility.push(...found.clues);
      incomplete ||= found.incomplete;
    }
    if (!hasMarkup) continue;
    const named = new Map<string, AnyNode>();
    const effects = new Map<AnyNode, Set<string>>();
    const calls = new Map<AnyNode, Set<string>>();
    const listeners: { trigger: string; event: string; handler: AnyNode }[] = [];
    const pending: { node: AnyNode; owner: AnyNode }[] = [{ node: ast, owner: ast }];
    while (pending.length) {
      if (++visited > 36_000 || fragments.length >= MAX_RENDER_TARGETS || dialogs.length >= MAX_RENDER_TARGETS) {
        return { fragments, dialogs, interactions, visibility, incomplete: true };
      }
      const { node, owner: parent } = pending.pop()!;
      const isFunction = node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression";
      const owner = isFunction ? node : parent;
      if (node.type === "FunctionDeclaration" && node.id) named.set(node.id.name, node);
      if (node.type === "VariableDeclarator" && node.id.type === "Identifier" &&
          (node.init?.type === "ArrowFunctionExpression" || node.init?.type === "FunctionExpression")) named.set(node.id.name, node.init);
      if (node.type === "CallExpression") {
        const { callee, arguments: args } = node;
        const name = callee.type === "Identifier" ? callee.name : "";
        const key = callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier" ? callee.property.name : "";
        const element = callee.type === "MemberExpression" ? targetId(callee.object) : "";
        const first = args[0]?.type === "Literal" && typeof args[0].value === "string" ? args[0].value.trim() : "";
        const kind = Object.hasOwn(DIALOG_HELPERS, name) ? DIALOG_HELPERS[name] : "";
        let effect = "";
        if (kind && first && args[1]) {
          const body = project(args[1]);
          incomplete ||= body.incomplete;
          const title = first.slice(0, 120);
          dialogs.push({ kind, title, variants: body.variants, buttons: dialogButtons(args[2]), source: sourceIndex });
          effect = "打开" + kind + "「" + title + "」";
        } else if (element && Object.hasOwn(UI_METHODS, key)) {
          effect = UI_METHODS[key] + "目标#" + element;
        } else if (element && key === "addEventListener" && /^(?:click|change|submit|input|dblclick)$/.test(first) && args[1]) {
          listeners.push({ trigger: element, event: first, handler: args[1] });
        }
        if (effect) {
          const previous = effects.get(owner) ?? new Set<string>();
          previous.add(effect);
          effects.set(owner, previous);
        } else if (name) {
          const previous = calls.get(owner) ?? new Set<string>();
          previous.add(name);
          calls.set(owner, previous);
        }
      }
      if (node.type === "ReturnStatement" && node.argument && /\bid\s*=/.test(source.slice(node.argument.start, node.argument.end))) {
        const result = project(node.argument);
        const variants = result.variants.filter((value) => HTML_TAG.test(value));
        incomplete ||= result.incomplete;
        if (variants.length) fragments.push({ target: null, variants });
      }
      if (node.type === "AssignmentExpression" && node.operator === "=" && node.left.type === "MemberExpression" &&
          !node.left.computed && node.left.property.type === "Identifier" && node.left.property.name === "innerHTML" &&
          HTML_TAG.test(source.slice(node.right.start, node.right.end))) {
        const result = project(node.right);
        const variants = result.variants.filter((value) => HTML_TAG.test(value));
        incomplete ||= result.incomplete;
        if (variants.length) fragments.push({ target: targetId(node.left.object), variants });
      }
      for (const value of Object.values(node).reverse()) {
        const children = Array.isArray(value) ? [...value].reverse() : [value];
        for (const child of children) {
          if (child && typeof child === "object" && "type" in child) pending.push({ node: child as AnyNode, owner });
        }
      }
    }
    for (const { trigger, event, handler } of listeners.slice(0, 64)) {
      const root = handler.type === "Identifier" ? named.get(handler.name) : handler;
      if (!root) continue;
      const queue = new Set([root]);
      const linked = new Set<string>();
      for (const owner of queue) {
        if (queue.size > 24 || linked.size >= 8) { incomplete = true; break; }
        for (const effect of effects.get(owner) ?? []) linked.add(effect);
        for (const name of calls.get(owner) ?? []) {
          const called = named.get(name);
          if (called) queue.add(called);
        }
      }
      if (linked.size) interactions.push({ trigger, event, effects: [...linked].slice(0, 8), source: sourceIndex });
    }
  }
  return { fragments, dialogs, interactions, visibility, incomplete };
}
