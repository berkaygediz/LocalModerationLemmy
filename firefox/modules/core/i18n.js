((globalScope) => {
  const api = globalScope.browser ?? globalThis.chrome;

  function t(key, substitutions) {
    const subs =
      substitutions === undefined
        ? undefined
        : Array.isArray(substitutions)
          ? substitutions.map(String)
          : [String(substitutions)];
    return api?.i18n?.getMessage?.(key, subs) || key;
  }

  function applyDirection() {
    const lang =
      api?.i18n?.getUILanguage?.() || globalScope.navigator?.language || "en";
    if (globalScope.document?.documentElement) {
      globalScope.document.documentElement.lang = lang;
      globalScope.document.documentElement.dir = /^(ar|he|fa|ur)\b/i.test(lang)
        ? "rtl"
        : "ltr";
    }
  }

  function applyDataI18n() {
    applyDirection();
    const doc = globalScope.document;
    if (!doc) return;
    const title = t("extensionName");
    if (title !== "extensionName") doc.title = title;
    const setAttr = (selector, attr, apply) => {
      doc.querySelectorAll(selector).forEach((el) => {
        const key = el.getAttribute(attr);
        const text = t(key);
        if (text !== key) apply(el, text);
      });
    };
    setAttr("[data-i18n]", "data-i18n", (el, text) => {
      el.textContent = text;
    });
    setAttr("[data-i18n-placeholder]", "data-i18n-placeholder", (el, text) => {
      el.placeholder = text;
    });
    setAttr("[data-i18n-title]", "data-i18n-title", (el, text) => {
      el.title = text;
    });
    setAttr("[data-i18n-aria]", "data-i18n-aria", (el, text) => {
      el.setAttribute("aria-label", text);
    });
  }

  const exported = { t, applyDataI18n, applyDirection };
  globalScope.LocalModI18n = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(globalThis);
