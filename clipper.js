// Omar Focus — page extractor for Obsidian clipping (injected on demand)
(function () {
  if (window.__ofExtract) return;
  function clean(s) { return String(s || "").replace(/\s+/g, " ").trim(); }
  function md(node, ctx) {
    if (!node) return "";
    if (node.nodeType === 3) return node.textContent.replace(/\s+/g, " ");
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toLowerCase();
    if (["script", "style", "noscript", "nav", "footer", "header", "aside", "form", "button", "svg", "iframe"].includes(tag)) return "";
    const kids = () => Array.from(node.childNodes).map((c) => md(c, ctx)).join("");
    switch (tag) {
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
        const level = Math.min(6, Number(tag[1]) + 1);
        const text = clean(kids());
        return text ? "\n\n" + "#".repeat(level) + " " + text + "\n\n" : "";
      }
      case "p": { const t = kids().trim(); return t ? "\n\n" + t + "\n\n" : ""; }
      case "br": return "\n";
      case "hr": return "\n\n---\n\n";
      case "strong": case "b": { const t = kids().trim(); return t ? "**" + t + "**" : ""; }
      case "em": case "i": { const t = kids().trim(); return t ? "*" + t + "*" : ""; }
      case "code": { const t = node.textContent.trim(); return t ? "`" + t + "`" : ""; }
      case "pre": return "\n\n```\n" + node.textContent.trim() + "\n```\n\n";
      case "a": {
        const href = node.href || "";
        const t = clean(kids()) || href;
        if (!href || href.startsWith("javascript:")) return t;
        return "[" + t + "](" + href + ")";
      }
      case "img": {
        const src = node.currentSrc || node.src || "";
        if (!src || src.startsWith("data:")) return "";
        return "\n\n![" + clean(node.alt) + "](" + src + ")\n\n";
      }
      case "blockquote": {
        const t = kids().trim().split("\n").map((l) => "> " + l).join("\n");
        return t ? "\n\n" + t + "\n\n" : "";
      }
      case "ul": case "ol": {
        const items = Array.from(node.children).filter((c) => c.tagName === "LI");
        if (!items.length) return kids();
        return "\n\n" + items.map((li, i) => {
          const marker = tag === "ol" ? (i + 1) + ". " : "- ";
          return marker + md(li, ctx).trim().replace(/\n+/g, "\n  ");
        }).join("\n") + "\n\n";
      }
      case "li": return kids();
      case "table": {
        const rows = Array.from(node.querySelectorAll("tr")).map((tr) =>
          Array.from(tr.children).map((c) => clean(c.textContent).replace(/\|/g, "\\|")));
        if (!rows.length) return "";
        const head = "| " + rows[0].join(" | ") + " |";
        const sep = "| " + rows[0].map(() => "---").join(" | ") + " |";
        const body = rows.slice(1).map((r) => "| " + r.join(" | ") + " |").join("\n");
        return "\n\n" + head + "\n" + sep + (body ? "\n" + body : "") + "\n\n";
      }
      default: return kids();
    }
  }
  window.__ofExtract = function () {
    const meta = (sel) => { const el = document.querySelector(sel); return el ? clean(el.getAttribute("content")) : ""; };
    const root = document.querySelector("article") || document.querySelector("main") ||
      document.querySelector("[role=main]") || document.body;
    let body = md(root, {}).replace(/\n{3,}/g, "\n\n").trim();
    const selection = clean(window.getSelection && window.getSelection().toString());
    return {
      title: clean(document.title),
      url: location.href,
      author: meta('meta[name="author"]') || meta('meta[property="article:author"]'),
      published: meta('meta[property="article:published_time"]'),
      description: meta('meta[name="description"]') || meta('meta[property="og:description"]'),
      site: meta('meta[property="og:site_name"]') || location.hostname,
      selection,
      video: (() => {
        if (!/(^|\.)youtube\.com$/.test(location.hostname)) return null;
        const v = document.querySelector("video");
        const channelEl = document.querySelector("ytd-channel-name a, #owner #channel-name a");
        const time = v ? Math.floor(v.currentTime || 0) : 0;
        const u = new URL(location.href);
        u.searchParams.set("t", time + "s");
        return { time, channel: channelEl ? clean(channelEl.textContent) : "",
                 resumeUrl: u.toString() };
      })(),
      body: body.slice(0, 60000)
    };
  };
})();
