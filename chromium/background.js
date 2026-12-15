import "./modules/integrations/meshraniumStatus.js";

const extensionApi = globalThis.browser ?? globalThis.chrome;

if (globalThis.MeshraniumConnect) {
  globalThis.MeshraniumConnect.startKeepalive();
  extensionApi.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.enableIntegrationsToggle) {
      if (changes.enableIntegrationsToggle.newValue === true) {
        globalThis.MeshraniumConnect.startKeepalive();
      } else {
        globalThis.MeshraniumConnect.stopKeepalive();
      }
    }
  });
}

extensionApi.runtime.onInstalled.addListener(async () => {
  const saved = await extensionApi.storage.local.get(["settings", "rulesets"]);
  const defaults = {
    activeInstance: "https://lemmy.world",
    apiVersion: null,
    activeRulesetId: "default",
  };
  if (!saved.settings)
    await extensionApi.storage.local.set({ settings: defaults });
  if (!saved.rulesets) {
    await extensionApi.storage.local.set({
      rulesets: [
        {
          id: "default",
          name: "Default rules",
          enabled: true,
          terms: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    });
  }
});

extensionApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "OPEN_OPTIONS") {
    extensionApi.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }
  if (message?.type === "GET_STATUS") {
    extensionApi.storage.local
      .get([
        "settings",
        "authSession",
        "connectionState",
        "moderatedCommunities",
      ])
      .then((data) => {
        sendResponse({
          settings: data.settings ?? null,
          authSession: data.authSession ?? null,
          connectionState: data.connectionState ?? null,
          moderatedCommunities: data.moderatedCommunities ?? [],
        });
      })
      .catch((error) => sendResponse({ error: error.message }));
    return true;
  }
  return false;
});
