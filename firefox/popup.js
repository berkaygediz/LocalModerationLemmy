const api = globalThis.browser ?? globalThis.chrome;
const { t, applyDataI18n } = globalThis.LocalModI18n;
const dot = document.getElementById("connectionDot");

async function refreshStatus() {
  dot.className = "status-dot";
  try {
    const { settings, authSession, connectionState, moderatedCommunities } =
      await api.runtime.sendMessage({ type: "GET_STATUS" });
    const instance =
      authSession?.instanceUrl || settings?.activeInstance || "lemmy.world";
    let hostLabel = instance;
    try {
      hostLabel = new URL(instance).hostname;
    } catch {}
    document.getElementById("popupInstance").textContent = hostLabel;
    document.getElementById("popupCommunityCount").textContent = String(
      Array.isArray(moderatedCommunities) ? moderatedCommunities.length : 0,
    );

    if (!authSession?.jwt) {
      document.getElementById("popupAccount").textContent =
        connectionState?.kind === "challenge"
          ? t("status_verification_pending")
          : t("status_not_logged_in");
      dot.classList.add(
        connectionState?.kind === "error"
          ? "status-dot-error"
          : "status-dot-idle",
      );
      return;
    }
    const identity = authSession.username
      ? `@${authSession.username}`
      : t("status_session_open");
    document.getElementById("popupAccount").textContent =
      `${identity} (${authSession.apiVersion || "?"})`;
    dot.classList.add("status-dot-ok");
  } catch {
    document.getElementById("popupAccount").textContent =
      t("status_unreadable");
    dot.classList.add("status-dot-error");
  }
}

async function refreshMeshraniumStatus() {
  const indicator = document.getElementById("popupMeshraniumDot");
  indicator.className = "meshranium-status-dot connecting";
  indicator.title = t("mesh_status_checking");
  indicator.setAttribute("aria-label", t("mesh_status_checking"));
  const result = await MeshraniumConnect.status();
  let label = t("mesh_status_off");
  if (result.mobile) {
    label = t("mesh_status_mobile");
    indicator.className = "meshranium-status-dot online";
  } else if (result.reason === "disabled") {
    label = t("mesh_status_off");
    indicator.className = "meshranium-status-dot disabled";
  } else if (result.reason === "no-permission") {
    label = t("mesh_status_no_permission");
    indicator.className = "meshranium-status-dot offline";
  } else if (result.connected) {
    label = result.relay
      ? t("mesh_status_connected")
      : t("mesh_status_host_open");
    indicator.className = "meshranium-status-dot online";
  } else {
    indicator.className = "meshranium-status-dot offline";
  }
  indicator.title = label;
  indicator.setAttribute("aria-label", label);
}

applyDataI18n();
document
  .getElementById("openOptions")
  .addEventListener("click", () => api.runtime.openOptionsPage());
refreshStatus();
refreshMeshraniumStatus();
