// EXOR DOM yardımcıları — Faz 1
export const byId = (id, root = document) => root.getElementById(id);
export const setText = (id, value, root = document) => {
  const element = byId(id, root);
  if (element) element.textContent = value == null ? "" : String(value);
  return element;
};
export const clear = (element) => {
  if (element) element.replaceChildren();
  return element;
};
export const create = (tag, className = "", text = "") => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== "") element.textContent = String(text);
  return element;
};


export function h(tag, props = {}, ...kids) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null) continue;
    if (key === "class" || key === "className") element.className = String(value);
    else if (key === "style" && typeof value === "object") Object.assign(element.style, value);
    else if (/^on[A-Z]/.test(key)) { if (typeof value === "function") element.addEventListener(key.slice(2).toLowerCase(), value); }
    else if (/^on/i.test(key) || key === ("inner" + "HTML") || key === ("outer" + "HTML") || key === "srcdoc") continue;
    else if (key.startsWith("data-") || key.startsWith("aria-")) element.setAttribute(key, String(value));
    else if (key in element) element[key] = value;
    else element.setAttribute(key, String(value));
  }
  const append = child => {
    if (child == null || child === false) return;
    if (Array.isArray(child)) child.forEach(append);
    else if (child.nodeType) element.appendChild(child);
    else element.appendChild(document.createTextNode(String(child)));
  };
  kids.forEach(append);
  return element;
}
