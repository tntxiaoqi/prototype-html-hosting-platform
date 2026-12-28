import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes } from "parse5";

export function readPrototypePrd(html: string): string | null {
  if (!html.includes("source-prd") || !html.includes("prototype-root")) return null;
  let markdown: string | null = null;
  let workbench = false;
  const pending: DefaultTreeAdapterTypes.Node[] = [parse(html)];
  for (const node of pending) {
    if ("childNodes" in node) {
      for (const child of node.childNodes) pending.push(child);
    }
    if (!defaultTreeAdapter.isElementNode(node)) continue;
    const id = node.attrs.find((attribute) => attribute.name === "id")?.value;
    if (id === "prototype-root" && node.attrs.some(({ name, value }) => name === "data-prototype-scope" && value === "product")) {
      workbench = true;
    }
    if (id === "source-prd" && node.tagName === "script" && node.attrs.some(({ name, value }) => name === "type" && value === "application/json")) {
      try {
        const source = node.childNodes.filter(defaultTreeAdapter.isTextNode).map(({ value }) => value).join("");
        const data = JSON.parse(source);
        if (typeof data?.markdown === "string") markdown = data.markdown;
      } catch {
        return null;
      }
    }
  }
  return workbench ? markdown : null;
}
