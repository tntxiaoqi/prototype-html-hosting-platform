import { defaultTreeAdapter, parse, parseFragment, serialize, type DefaultTreeAdapterTypes } from "parse5";

const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
const blockedElements = new Set(["base", "embed", "frame", "frameset", "iframe", "link", "meta", "noscript", "object", "portal", "script", "template"]);
const blockedAttributes = new Set(["action", "background", "contenteditable", "download", "form", "formaction",
  "href", "manifest", "ping", "poster", "src", "srcdoc", "srcset", "target"]);

function clean(node: DefaultTreeAdapterTypes.ParentNode) {
  node.childNodes = node.childNodes.filter((child) => {
    if (!defaultTreeAdapter.isElementNode(child)) return true;
    return child.namespaceURI === "http://www.w3.org/1999/xhtml" && !blockedElements.has(child.tagName);
  });
  for (const child of node.childNodes) {
    if (!defaultTreeAdapter.isElementNode(child)) continue;
    child.attrs = child.attrs.filter(({ name, value }) => {
      if (child.tagName === "img" && name === "src" && /^data:image\//i.test(value)) return true;
      if (child.tagName === "a" && name === "href" && value.startsWith("#")) return true;
      return !name.startsWith("on") && !blockedAttributes.has(name);
    });
    if (["input", "select", "textarea", "button"].includes(child.tagName)) {
      defaultTreeAdapter.adoptAttributes(child, [{ name: "disabled", value: "" }]);
    }
    clean(child);
  }
}

export function documentHtmlPreview(source: string) {
  const page = parse(source);
  clean(page);
  const html = page.childNodes.find((node): node is DefaultTreeAdapterTypes.Element => defaultTreeAdapter.isElementNode(node));
  const head = html?.childNodes.find((node): node is DefaultTreeAdapterTypes.Element =>
    defaultTreeAdapter.isElementNode(node) && node.tagName === "head");
  if (head) {
    const { childNodes } = parseFragment(head, '<meta http-equiv="Content-Security-Policy" content="' + policy + '">', {});
    head.childNodes.unshift(...childNodes);
  }
  return serialize(page);
}
