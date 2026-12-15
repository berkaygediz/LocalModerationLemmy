((globalScope) => {
  const api = globalScope.browser ?? globalScope.chrome;
  const HOST_NAME = "com.meshranium.connect";
  const PROTOCOL_VERSION = 1;
  const CLIENT = {
    id: "localmoderationlemmy@berkaygediz",
    name: "LocalModeration for Lemmy",
  };

  let browserNamePromise = null;
  function detectBrowser() {
    if (!browserNamePromise) browserNamePromise = resolveBrowserName();
    return browserNamePromise;
  }

  async function resolveBrowserName() {
    const brandName = (b) => b?.brand ?? "";
    const has = (brands, name) => brands.some((b) => brandName(b) === name);
    const uad = globalScope.navigator?.userAgentData;
    if (uad?.getHighEntropyValues) {
      const { fullVersionList } = await uad.getHighEntropyValues([
        "fullVersionList",
      ]);
      const brands = fullVersionList ?? [];
      if (has(brands, "Microsoft Edge")) return "Edge";
      if (has(brands, "Brave")) return "Brave";
      if (has(brands, "Opera")) return "Opera";
      if (has(brands, "Vivaldi")) return "Vivaldi";
      if (has(brands, "Yandex")) return "Yandex";
      if (brands.some((b) => /firefox/i.test(brandName(b)))) return "Firefox";
      return "Chrome";
    }
    const ua = globalScope.navigator?.userAgent || "";
    if (ua.includes("Firefox/")) return "Firefox";
    return "Chrome";
  }

  function isMobileBrowser() {
    const ua = globalScope.navigator?.userAgent || "";
    return /Android|Mobile/i.test(ua);
  }

  async function makeEnvelope(app, action, payload) {
    return {
      v: PROTOCOL_VERSION,
      id: globalScope.crypto?.randomUUID
        ? globalScope.crypto.randomUUID().slice(0, 12)
        : Date.now().toString(36),
      origin: "extension",
      source: { type: "extension", ...CLIENT, browser: await detectBrowser() },
      app: String(app).toLowerCase(),
      action,
      payload: payload ?? {},
    };
  }

  function encodeBase64Url(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  }

  async function buildMobileDeepLink(app, action, payload) {
    const envelope = await makeEnvelope(app, action, payload);
    envelope.origin = "mobile";
    delete envelope.source;
    const json = JSON.stringify(envelope);
    const bytes = new TextEncoder().encode(json);
    if (bytes.length > 100_000) return null;
    return `meshranium://${String(app).toLowerCase()}/${action}?d=${encodeBase64Url(json)}`;
  }

  function requestNativePermission() {
    if (!api?.permissions?.request) return Promise.resolve(false);
    return api.permissions.request({ permissions: ["nativeMessaging"] });
  }

  async function hasNativePermission() {
    if (!api?.permissions?.contains) return false;
    return Boolean(
      await api.permissions.contains({ permissions: ["nativeMessaging"] }),
    );
  }

  function sendNative(payload) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };
      try {
        const result = api.runtime.sendNativeMessage(
          HOST_NAME,
          payload,
          (response) => {
            const error = api.runtime.lastError?.message;
            if (error) {
              finish({ ok: false, error });
              return;
            }
            const ok = response?.status !== "error";
            finish({
              ok,
              data: response,
              error: ok
                ? null
                : (response?.code ??
                  response?.message ??
                  response?.app_message ??
                  "host-error"),
            });
          },
        );
        if (result?.then) {
          result
            .then((response) => {
              const ok = response?.status !== "error";
              finish({
                ok,
                data: response,
                error: ok
                  ? null
                  : (response?.code ??
                    response?.message ??
                    response?.app_message ??
                    "host-error"),
              });
            })
            .catch((error) => finish({ ok: false, error: error.message }));
        }
      } catch (error) {
        finish({ ok: false, error: error.message });
      }
    });
  }

  async function status() {
    if (!api?.storage?.local) return { connected: false, reason: "no-runtime" };
    const { enableIntegrationsToggle: enabled } = await api.storage.local.get(
      "enableIntegrationsToggle",
    );
    if (enabled !== true) return { connected: false, reason: "disabled" };
    if (isMobileBrowser() && !(await hasNativePermission())) {
      return {
        connected: true,
        mobile: true,
        relay: false,
        reason: "mobile-deeplink",
      };
    }
    if (!(await hasNativePermission()))
      return { connected: false, reason: "no-permission" };
    const result = await sendNative(
      await makeEnvelope("meshranium", "ping", {}),
    );
    return {
      connected: result.ok,
      relay: Boolean(result.ok && result.data?.data?.relay === true),
      reason: result.ok ? null : result.error || "host-unreachable",
      data: result.data,
    };
  }

  async function send(payload) {
    const app = String(payload.app || "").toLowerCase();
    const action = payload.action;
    const envelopePayload = {
      source: payload.source,
      options: payload.options ?? {},
    };
    const granted = await hasNativePermission();
    if (!granted) {
      if (isMobileBrowser() && api?.tabs?.create) {
        const url = await buildMobileDeepLink(app, action, envelopePayload);
        if (!url) return { ok: false, error: "payload-too-large" };
        await api.tabs.create({ url });
        return { ok: true, mobile: true, data: { transport: "deeplink" } };
      }
      return { ok: false, error: "no-permission" };
    }
    const envelope = await makeEnvelope(app, action, envelopePayload);
    const nativeResult = await sendNative(envelope);
    if (!nativeResult.ok && isMobileBrowser() && api?.tabs?.create) {
      const url = await buildMobileDeepLink(app, action, envelopePayload);
      if (!url) return nativeResult;
      await api.tabs.create({ url });
      return { ok: true, mobile: true, data: { transport: "deeplink" } };
    }
    return nativeResult;
  }

  let keepalivePort = null;
  let keepaliveTimer = null;

  function scheduleKeepaliveRetry() {
    if (keepaliveTimer) return;
    keepaliveTimer = setTimeout(() => {
      keepaliveTimer = null;
      startKeepalive();
    }, 30_000);
  }

  async function startKeepalive() {
    if (keepalivePort || !api?.storage?.local) return;
    const { enableIntegrationsToggle: enabled } = await api.storage.local.get(
      "enableIntegrationsToggle",
    );
    if (enabled !== true) return;
    if (!(await hasNativePermission())) return;
    let port;
    try {
      port = api.runtime.connectNative(HOST_NAME);
    } catch {
      scheduleKeepaliveRetry();
      return;
    }
    keepalivePort = port;
    port.onMessage.addListener(() => {});
    port.onDisconnect.addListener(() => {
      const err = api.runtime.lastError;
      if (err) console.warn("Meshranium keepalive:", err.message);
      if (keepalivePort !== port) return;
      keepalivePort = null;
      scheduleKeepaliveRetry();
    });
    makeEnvelope("meshranium", "ping", {}).then((envelope) => {
      keepalivePort?.postMessage(envelope);
    });
  }

  function stopKeepalive() {
    if (keepaliveTimer) {
      clearTimeout(keepaliveTimer);
      keepaliveTimer = null;
    }
    const port = keepalivePort;
    if (port) {
      keepalivePort = null;
      port.disconnect();
    }
  }

  const exported = {
    requestNativePermission,
    hasPermission: hasNativePermission,
    isMobileBrowser,
    buildMobileDeepLink,
    status,
    send,
    startKeepalive,
    stopKeepalive,
  };

  globalScope.MeshraniumConnect = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(globalThis);
