// Sanitize ChatGPT's rendered message HTML before we display it in the timeline.
// The content is model output from a remote page, so it is untrusted: we keep a small
// whitelist of formatting tags, drop scripts/custom elements, and strip all attributes
// except safe https hrefs. Clicks are intercepted by the timeline (openExternal).
const ALLOWED = new Set([
  "P", "BR", "UL", "OL", "LI", "CODE", "PRE", "STRONG", "EM", "B", "I", "A",
  "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "HR", "DEL", "KBD", "SUP", "SUB",
  "TABLE", "THEAD", "TBODY", "TR", "TD", "TH",
]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "NOSCRIPT", "SVG", "CANVAS", "IMG", "VIDEO", "AUDIO", "FORM", "INPUT", "BUTTON"]);

function stripEventBlocks(html: string): string {
  return html
    .replace(/<chatdex-event>[\s\S]*?<\/chatdex-event>/gi, "")
    .replace(/&lt;chatdex-event&gt;[\s\S]*?&lt;\/chatdex-event&gt;/gi, "");
}

function clean(node: Node): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) continue;
    if (child.nodeType !== Node.ELEMENT_NODE) { child.remove(); continue; }
    const el = child as Element;
    clean(el); // descendants first
    const isCustom = el.tagName.includes("-"); // e.g. <chatdex-event>
    if (DROP.has(el.tagName) || isCustom) { el.remove(); continue; }
    if (!ALLOWED.has(el.tagName)) {
      // unwrap: keep the (already-cleaned) children, drop the wrapper (div/span/etc.)
      const parent = el.parentNode;
      if (parent) { while (el.firstChild) parent.insertBefore(el.firstChild, el); parent.removeChild(el); }
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const keepHref = el.tagName === "A" && attr.name.toLowerCase() === "href" && /^https?:\/\//i.test(attr.value);
      if (!keepHref) el.removeAttribute(attr.name);
    }
  }
}

export function sanitizeHtml(dirty: string): string {
  const source = stripEventBlocks(dirty).slice(0, 200_000);
  const doc = new DOMParser().parseFromString(source, "text/html");
  clean(doc.body);
  return doc.body.innerHTML;
}
