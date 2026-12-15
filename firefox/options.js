const api = globalThis.browser ?? globalThis.chrome;
const Utils = globalThis.LemmyUtils;
const { t, applyDataI18n } = globalThis.LocalModI18n;

const INSTANCES = [
  "lemmy.world",
  "lemmy.zip",
  "sh.itjust.works",
  "lemmy.ml",
  "feddit.org",
  "lemmy.ca",
  "hexbear.net",
  "lemmy.dbzer0.com",
  "lemmy.blahaj.zone",
  "programming.dev",
  "discuss.tchncs.de",
  "lemmygrad.ml",
  "sopuli.xyz",
  "lemmy.today",
  "feddit.uk",
  "reddthat.com",
  "infosec.pub",
  "jlai.lu",
  "pawb.social",
  "beehaw.org",
  "lemmy.sdf.org",
  "feddit.nl",
  "ani.social",
  "feddit.dk",
  "leminal.space",
  "lemmus.org",
  "startrek.website",
  "lemmy.cafe",
  "szmer.info",
  "enterprise.lemmy.ml",
  "feddit.it",
  "lemmy.nz",
  "feddit.nu",
  "discuss.online",
  "europe.pub",
  "lemmy.eco.br",
  "feddit.cl",
  "lemdro.id",
  "retrolemmy.com",
  "scribe.disroot.org",
  "literature.cafe",
  "eviltoast.org",
  "lemy.lol",
  "mujico.org",
  "futurology.today",
  "lemmy.pt",
  "crazypeople.online",
  "lazysoci.al",
  "lemmy.radio",
  "lemmy.k2pk.com",
  "lemmy.vg",
  "forum.ayom.media",
  "lemmy.frozeninferno.xyz",
  "hilariouschaos.com",
  "suppo.fi",
  "fasheng.ing",
  "lemy.nl",
  "thinktank.brainstormes.org",
  "monero.town",
  "zegheteens.nl",
  "toast.ooo",
  "chachara.club",
  "group.lt",
  "bolha.forum",
  "fosscad.io",
  "communick.news",
  "fanaticus.social",
  "helpos.ca",
  "lemmy.4d2.org",
  "libretechni.ca",
  "adultswim.fan",
  "lemmy.browntown.dev",
  "lemmy.brief.guru",
  "no.lastname.nz",
  "lemmy.fediverse.jp",
  "fstab.sh",
  "lemmy.helvetet.eu",
  "kitty.ly",
  "maple.social",
];
const DEFAULT_SETTINGS = {
  activeInstance: "https://lemmy.world",
  apiVersion: null,
  activeRulesetId: "default",
  autoLoadOnOpen: true,
  showMedia: false,
  customInstances: [],
};
const state = {
  settings: { ...DEFAULT_SETTINGS },
  rulesets: [],
  session: null,
  apiVersion: null,
  communities: [],
  activeView: "queue",
  activeQueueTab: "all",
  manualQueueArmed: false,
  queueLoaded: false,
  page: { all: 1, reports: 1, matches: 1, content: 1, modlog: 1 },
  cursors: { reports: [], matches: {}, content: [], modlog: [] },
  lastModlogRows: [],
  modlogRequest: 0,
  busy: false,
  integrationsEnabled: false,
  pendingCaptcha: null,
  moderationHistory: [],
  historyPage: 1,
};

function $(id) {
  return document.getElementById(id);
}

function showToast(message, kind = "info") {
  const toast = $("toast");
  toast.textContent = message;
  toast.dataset.kind = kind;
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

function setBanner(element, title, message, kind = "warning") {
  if (!element) return;
  element.hidden = false;
  element.dataset.kind = kind;
  element.replaceChildren();
  const strong = document.createElement("strong");
  strong.textContent = title;
  const span = document.createElement("span");
  span.textContent = message;
  element.append(strong, span);
}

function hideBanner(element) {
  if (element) element.hidden = true;
}

async function saveConnectionState(
  kind,
  message,
  instanceUrl = state.session?.instanceUrl || state.settings.activeInstance,
) {
  await api.storage.local.set({
    connectionState: {
      kind,
      message,
      instanceUrl,
      updatedAt: new Date().toISOString(),
    },
  });
}

function safeError(error) {
  const message = String(error?.message || error || t("err_unknown"));
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
    return t("err_instance_unreachable");
  }
  return message;
}

async function copyLink(url) {
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    showToast(t("toast_link_copied"), "success");
  } catch {
    showToast(t("toast_link_copy_failed"), "error");
  }
}

async function apiRequest(
  path,
  {
    method = "GET",
    body,
    version = state.apiVersion,
    jwt = state.session?.jwt,
    query,
    instanceUrl,
  } = {},
) {
  if (!version) throw new Error(t("err_api_version_missing"));
  const base =
    instanceUrl ||
    state.session?.instanceUrl ||
    Utils.normalizeInstance($("instanceUrl").value);
  const url = new URL(`${base}/api/${version}${path}`);
  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "")
        url.searchParams.set(key, String(value));
    });
  }
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new Error(safeError(error));
  }
  const text = await response.text();
  if (!response.ok)
    throw new Error(Utils.formatApiError(response.status, text));
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(t("err_invalid_json"));
  }
}

async function requestWithVersion(version, path, options = {}) {
  const previous = state.apiVersion;
  state.apiVersion = version;
  try {
    return await apiRequest(path, { ...options, version });
  } finally {
    state.apiVersion = previous;
  }
}

async function detectApi(instanceUrl) {
  const errors = [];
  for (const version of ["v3", "v4"]) {
    try {
      const site = await requestWithVersion(version, "/site", {
        jwt: null,
        instanceUrl,
      });
      if (
        site &&
        (site.site_view ||
          site.site ||
          site.version ||
          site.my_user !== undefined)
      )
        return { version, site };
    } catch (error) {
      errors.push(error);
    }
  }
  const challenge = errors.find((error) =>
    /CAPTCHA\/Anubis\/Cloudflare/.test(error.message),
  );
  if (challenge) throw challenge;
  throw new Error(t("err_api_not_found", safeError(errors.at(-1))));
}

async function requestInstancePermission(instanceUrl) {
  const origin = new URL(instanceUrl).origin;
  const origins = [`${origin}/*`];
  if (
    api.permissions?.contains &&
    (await api.permissions.contains({ origins }))
  )
    return;
  const granted = await api.permissions.request({ origins });
  if (!granted) throw new Error(t("err_permission_denied", origin));
}

function selectView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  for (const id of ["queue", "rules", "history", "settings"]) {
    $(`view-${id}`).hidden = id !== viewName;
  }
  if (viewName === "queue" && state.session && !state.queueLoaded)
    loadActiveQueueTab();
  if (viewName === "history") renderHistory();
  if (viewName === "settings") refreshMeshraniumStatus();
}

function selectQueueTab(tab) {
  state.activeQueueTab = tab;
  document.querySelectorAll("[data-qtab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.qtab === tab);
  });
  $("queueKind").hidden =
    tab !== "all" && tab !== "matches" && tab !== "content";
  $("queueSort").hidden = tab !== "content";
  $("queueModlogAction").hidden = tab !== "modlog";
  $("queuePageSize").hidden = tab === "modlog";
  loadActiveQueueTab();
}

function updateHeader() {
  const url =
    state.session?.instanceUrl ||
    state.settings.activeInstance ||
    "lemmy.world";
  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {}
  $("accountDot").className =
    `status-dot ${state.session ? "status-dot-ok" : "status-dot-idle"}`;
  $("accountBtnLabel").textContent = state.session
    ? `@${state.session.username || t("account_session_active")}`
    : t("account_login");
  $("accountMenuMeta").textContent = state.session
    ? `${host}  |  Lemmy ${state.apiVersion || "?"}`
    : `${host}  |  ${t("account_session_closed")}`;
  $("logoutButton").hidden = !state.session;
}

function getCustomInstances() {
  const list = Array.isArray(state.settings.customInstances)
    ? state.settings.customInstances
    : [];
  return [
    ...new Set(
      list.filter(
        (origin) =>
          typeof origin === "string" &&
          !INSTANCES.some((h) => `https://${h}` === origin),
      ),
    ),
  ];
}

function syncCustomInstanceButtons() {
  const saveBtn = $("saveCustomInstanceBtn");
  const removeBtn = $("removeCustomInstanceBtn");
  if (!saveBtn || !removeBtn) return;
  let normalized = null;
  try {
    normalized = Utils.normalizeInstance($("instanceUrl").value);
  } catch {}
  const isBuiltin = Boolean(
    normalized && INSTANCES.some((h) => `https://${h}` === normalized),
  );
  const customList = getCustomInstances();
  const isSavedCustom = Boolean(normalized && customList.includes(normalized));
  saveBtn.hidden = !normalized || isBuiltin || isSavedCustom;
  removeBtn.hidden = !isSavedCustom;
}

async function saveCustomInstance(origin, silent = false) {
  if (!origin || INSTANCES.some((h) => `https://${h}` === origin)) return;
  const custom = getCustomInstances();
  if (!custom.includes(origin)) {
    state.settings.customInstances = [origin, ...custom];
    await persistSettings();
    renderInstancePreset();
    if (!silent) showToast(t("toast_custom_instance_saved"), "success");
  }
  syncCustomInstanceButtons();
}

async function removeCustomInstance(origin) {
  const custom = getCustomInstances();
  if (!custom.includes(origin)) return;
  state.settings.customInstances = custom.filter((item) => item !== origin);
  await persistSettings();
  renderInstancePreset();
  syncCustomInstanceButtons();
  showToast(t("toast_custom_instance_removed"), "success");
}

function renderInstancePreset() {
  const select = $("instancePreset");
  const customList = getCustomInstances();
  select.replaceChildren(new Option(t("settings_custom_address"), ""));
  if (customList.length) {
    const customGroup = document.createElement("optgroup");
    customGroup.label = t("settings_custom_instances_group");
    for (const origin of customList) {
      let label = origin;
      try {
        label = new URL(origin).host;
      } catch {}
      customGroup.append(new Option(label, origin));
    }
    select.append(customGroup);
    const builtinGroup = document.createElement("optgroup");
    builtinGroup.label = t("settings_builtin_instances_group");
    for (const host of INSTANCES)
      builtinGroup.append(new Option(host, `https://${host}`));
    select.append(builtinGroup);
  } else {
    for (const host of INSTANCES)
      select.add(new Option(host, `https://${host}`));
  }
  const current =
    $("instanceUrl").value.trim() ||
    state.session?.instanceUrl ||
    state.settings.activeInstance;
  let normalizedCurrent = current;
  try {
    normalizedCurrent = Utils.normalizeInstance(current);
  } catch {}
  const allValues = [...customList, ...INSTANCES.map((h) => `https://${h}`)];
  select.value = allValues.includes(normalizedCurrent) ? normalizedCurrent : "";
  syncCustomInstanceButtons();
}

function emptyState(title, message) {
  const el = document.createElement("div");
  el.className = "empty-state";
  const strong = document.createElement("strong");
  strong.textContent = title;
  const span = document.createElement("span");
  span.textContent = message;
  el.append(strong, span);
  return el;
}

function actionPill(label, callback, variant = "secondary") {
  const button = document.createElement("button");
  button.type = "button";
  if (variant === "primary") button.className = "small-button";
  else if (variant === "danger")
    button.className = "danger-button small-button";
  else button.className = "secondary-button small-button";
  button.textContent = label;
  button.addEventListener("click", callback);
  return button;
}

function activeTerms() {
  const ruleset = state.rulesets.find(
    (r) => r.id === state.settings.activeRulesetId && r.enabled,
  );
  if (!ruleset) return [];
  const current = state.session?.instanceUrl || state.settings.activeInstance;
  if (ruleset.scope === "instance" && ruleset.instanceUrl !== current)
    return [];
  return ruleset.terms;
}

function updateSidebarStats() {
  const active = state.rulesets.find(
    (r) => r.id === state.settings.activeRulesetId,
  );
  $("activeRulesetName").textContent = active?.name || t("sidebar_none");
  const weekCutoff = Date.now() - 7 * 86400000;
  const recent7d = state.moderationHistory.filter(
    (item) => new Date(item.createdAt).getTime() >= weekCutoff,
  ).length;
  $("statActions7d").textContent = String(recent7d);
}

function renderSidebarCommunities() {
  const select = $("queueCommunity");
  const prev = select.value;
  select.replaceChildren(new Option(t("queue_all_communities"), ""));
  state.communities.forEach((c) =>
    select.add(new Option(`c/${c.name}`, String(c.id))),
  );
  if ([...select.options].some((o) => o.value === prev)) select.value = prev;
  select.hidden = state.communities.length === 0;

  const list = $("sidebarCommunities");
  list.replaceChildren();
  $("communityCount").textContent = String(state.communities.length);
  if (!state.session) {
    list.append(
      emptyState(t("account_session_closed"), t("sidebar_login_hint")),
    );
    return;
  }
  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = `side-item ${!select.value ? "active" : ""}`;
  allBtn.textContent = t("queue_all_communities");
  allBtn.addEventListener("click", () => {
    select.value = "";
    resetQueuePaging();
    renderSidebarCommunities();
    loadActiveQueueTab();
  });
  list.append(allBtn);

  for (const c of state.communities) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `side-item ${select.value === String(c.id) ? "active" : ""}`;
    btn.textContent = `c/${c.name}`;
    btn.addEventListener("click", () => {
      select.value = String(c.id);
      resetQueuePaging();
      renderSidebarCommunities();
      loadActiveQueueTab();
    });
    list.append(btn);
  }
}

function resetQueuePaging() {
  state.page = { all: 1, reports: 1, matches: 1, content: 1, modlog: 1 };
  state.cursors = { reports: [], matches: {}, content: [], modlog: [] };
}

function setPaginationLabel(page, itemCount, pageSize) {
  if (!itemCount) {
    $("queuePageLabel").textContent = t("pagination_page", page);
    return;
  }
  const start = (page - 1) * pageSize + 1;
  const end = start + itemCount - 1;
  $("queuePageLabel").textContent = t("pagination_range_page", [
    start,
    end,
    page,
  ]);
}

async function loadCommunities(account) {
  const byId = new Map(
    Utils.accountModerates(account).map((community) => [
      community.id,
      community,
    ]),
  );
  if (state.apiVersion === "v3" && state.session?.username) {
    try {
      const userData = await apiRequest("/user", {
        query: { username: state.session.username, limit: 1 },
      });
      for (const community of Utils.accountModerates(userData))
        byId.set(community.id, community);
    } catch (error) {
      if (!byId.size)
        console.warn("Moderator communities could not be loaded", error);
    }
  } else if (!byId.size && state.apiVersion === "v4") {
    try {
      let cursor;
      for (let req = 0; req < 10; req++) {
        const data = await apiRequest("/community/list", {
          query: {
            type_: "moderator_view",
            limit: 50,
            ...(cursor ? { page_cursor: cursor } : {}),
          },
        });
        for (const view of data.communities || []) {
          const c = view.community || view.community_view?.community || view;
          if (c?.id) byId.set(c.id, c);
        }
        cursor = data.next_page;
        if (!cursor) break;
      }
    } catch {}
  }
  state.communities = [...byId.values()].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  await api.storage.local.set({ moderatedCommunities: state.communities });
  renderSidebarCommunities();
}

function activeInstanceOrigin() {
  return (
    state.session?.instanceUrl ||
    state.settings.activeInstance ||
    "https://lemmy.world"
  );
}

function entityMeta(creator, community) {
  const inst = activeInstanceOrigin();
  return {
    author: Utils.formatFullHandle(creator, inst),
    authorUrl: Utils.buildEntityUrl(creator, inst, "u"),
    community: Utils.formatCommunityHandle(community, inst),
    communityUrl: Utils.buildEntityUrl(community, inst, "c"),
  };
}

function buildModlogDetails(row, inst) {
  const parts = [];
  if (row.targetUser) {
    parts.push(
      `${t("modlog_target_user")}: ${Utils.formatFullHandle({ name: row.targetUser, actor_id: row.targetUserActorId }, inst)}`,
    );
  }
  if (row.reason) parts.push(`${t("modlog_reason")}: ${row.reason}`);
  if (typeof row.removed === "boolean")
    parts.push(
      row.removed ? t("modlog_state_removed") : t("modlog_state_restored"),
    );
  if (typeof row.locked === "boolean")
    parts.push(row.locked ? t("label_locked") : t("modlog_state_unlocked"));
  if (typeof row.banned === "boolean")
    parts.push(
      row.banned ? t("modlog_state_banned") : t("modlog_state_unbanned"),
    );
  if (row.expires)
    parts.push(
      `${t("modlog_expires")}: ${new Date(row.expires).toLocaleDateString()}`,
    );
  if (row.targetBody) parts.push(row.targetBody);
  return parts.join("\n");
}

function openMediaModal(url, kind = "image") {
  const modal = $("mediaModal");
  const body = $("mediaModalBody");
  const openLink = $("mediaModalOpenLink");
  if (!modal || !body || !openLink || !url) return;
  openLink.href = url;
  body.replaceChildren();
  if (kind === "video") {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.autoplay = true;
    body.append(video);
  } else {
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    body.append(img);
  }
  modal.hidden = false;
}

function closeMediaModal() {
  const modal = $("mediaModal");
  const body = $("mediaModalBody");
  if (!modal) return;
  modal.hidden = true;
  if (body) body.replaceChildren();
}

function buildQueueCard({
  author,
  authorUrl,
  community,
  communityUrl,
  timestamp,
  pillText,
  pillKind,
  stats,
  media,
  title,
  body,
  actions,
}) {
  const card = document.createElement("article");
  card.className = "queue-card";

  const meta = document.createElement("div");
  meta.className = "queue-card-meta";
  const authorText = author || `@${t("label_user")}`;
  const authorEl = authorUrl
    ? document.createElement("a")
    : document.createElement("span");
  authorEl.className = "queue-card-author";
  authorEl.textContent = authorText;
  if (authorUrl) {
    authorEl.href = authorUrl;
    authorEl.target = "_blank";
    authorEl.rel = "noopener noreferrer";
  }

  const commText = community || "c/?";
  const commEl = communityUrl
    ? document.createElement("a")
    : document.createElement("span");
  commEl.className = "queue-card-community";
  commEl.textContent = commText;
  if (communityUrl) {
    commEl.href = communityUrl;
    commEl.target = "_blank";
    commEl.rel = "noopener noreferrer";
  }

  meta.append(authorEl, document.createTextNode(" | "), commEl);
  if (timestamp) {
    const timeEl = document.createElement("span");
    timeEl.textContent = Utils.formatRelativeTime(timestamp);
    meta.append(document.createTextNode(" | "), timeEl);
  }
  if (pillText) {
    const pill = document.createElement("span");
    pill.className = `queue-card-pill${pillKind ? ` ${pillKind}` : ""}`;
    pill.textContent = pillText;
    meta.append(pill);
  }
  card.append(meta);

  if (title) {
    const titleEl = document.createElement("div");
    titleEl.className = "queue-card-title";
    titleEl.textContent = title;
    card.append(titleEl);
  }
  if (body) {
    const bodyEl = document.createElement("div");
    bodyEl.className = "queue-card-body";
    bodyEl.textContent = body;
    card.append(bodyEl);
  }
  if (
    state.settings.showMedia === true &&
    Array.isArray(media) &&
    media.length
  ) {
    const mediaRow = document.createElement("div");
    mediaRow.className = "queue-card-media";
    for (const item of media) {
      const thumb = document.createElement("button");
      thumb.type = "button";
      thumb.className = "media-thumb";
      thumb.title = t("media_open_preview");
      if (item.kind === "video") {
        const video = document.createElement("video");
        video.src = item.url;
        video.muted = true;
        video.preload = "metadata";
        thumb.append(video);
      } else {
        const img = document.createElement("img");
        img.src = item.url;
        img.loading = "lazy";
        img.alt = "";
        thumb.append(img);
      }
      thumb.addEventListener("click", () =>
        openMediaModal(item.url, item.kind),
      );
      mediaRow.append(thumb);
    }
    card.append(mediaRow);
  }
  if (
    stats &&
    (stats.score !== null || stats.upvotes !== null || stats.comments !== null)
  ) {
    const statsRow = document.createElement("div");
    statsRow.className = "queue-card-stats";
    if (stats.score !== null || stats.upvotes !== null) {
      const scoreChip = document.createElement("span");
      scoreChip.className = "queue-stat-chip";
      const scoreVal =
        stats.score ?? (stats.upvotes ?? 0) - (stats.downvotes ?? 0);
      const detail =
        stats.upvotes !== null && stats.downvotes !== null
          ? ` (+${stats.upvotes} / -${stats.downvotes})`
          : "";
      scoreChip.textContent = `▲ ${scoreVal}${detail}`;
      statsRow.append(scoreChip);
    }
    if (stats.comments !== null) {
      const commentsChip = document.createElement("span");
      commentsChip.className = "queue-stat-chip";
      commentsChip.textContent = t("label_comments_count", stats.comments);
      statsRow.append(commentsChip);
    }
    card.append(statsRow);
  }
  if (actions?.length) {
    const actRow = document.createElement("div");
    actRow.className = "queue-card-actions";
    actions.forEach((a) => actRow.append(a));
    card.append(actRow);
  }
  return card;
}

async function fetchReports() {
  const limit = Number($("queuePageSize").value);
  const communityId = $("queueCommunity").value || undefined;
  if (state.apiVersion === "v4") {
    const result = await apiRequest("/report/list", {
      query: {
        unresolved_only: true,
        community_id: communityId,
        limit,
        page_cursor: state.cursors.reports[state.page.reports - 1],
      },
    });
    state.cursors.reports[state.page.reports] = result.next_page || null;
    const items = result.items || [];
    return {
      posts: items.filter((item) => item.type_ === "post" || item.post_report),
      comments: items.filter(
        (item) => item.type_ === "comment" || item.comment_report,
      ),
    };
  }
  const [posts, comments] = await Promise.all([
    apiRequest("/post/report/list", {
      query: {
        unresolved_only: true,
        community_id: communityId,
        limit,
        page: state.page.reports,
      },
    }),
    apiRequest("/comment/report/list", {
      query: {
        unresolved_only: true,
        community_id: communityId,
        limit,
        page: state.page.reports,
      },
    }),
  ]);
  return {
    posts: posts.post_reports || [],
    comments: comments.comment_reports || [],
  };
}

async function refreshReportsCount() {
  if (!state.session) {
    $("navReportCount").textContent = "0";
    $("statOpenReports").textContent = "0";
    return;
  }
  try {
    const data = await fetchReports();
    const total = data.posts.length + data.comments.length;
    $("navReportCount").textContent = String(total);
    $("statOpenReports").textContent = String(total);
  } catch {}
}

async function loadActiveQueueTab(manualTrigger = false) {
  const list = $("queueList");
  const status = $("queueStatus");
  hideBanner(status);

  if (!state.session) {
    list.replaceChildren(
      emptyState(t("account_session_closed"), t("queue_empty_signed_out_desc")),
    );
    $("queuePagination").hidden = true;
    return;
  }

  if (
    state.settings.autoLoadOnOpen === false &&
    !state.manualQueueArmed &&
    !manualTrigger
  ) {
    const box = emptyState(
      t("queue_empty_autoload_title"),
      t("queue_empty_autoload_desc"),
    );
    const loadBtn = actionPill(
      t("queue_load_btn"),
      () => {
        state.manualQueueArmed = true;
        loadActiveQueueTab(true);
      },
      "primary",
    );
    loadBtn.style.marginTop = "10px";
    box.append(loadBtn);
    list.replaceChildren(box);
    $("queuePagination").hidden = true;
    return;
  }

  const tab = state.activeQueueTab;
  state.queueLoaded = true;
  if (tab === "all") await renderCombinedQueue(list, status);
  else if (tab === "reports") await renderReportsQueue(list, status);
  else if (tab === "matches") await renderMatchesQueue(list, status);
  else if (tab === "content") await renderContentQueue(list, status);
  else if (tab === "modlog") await renderModlogQueue(list, status);
}

async function renderCombinedQueue(list, status) {
  const communityId = $("queueCommunity").value;
  const limit = Number($("queuePageSize").value);
  const page = state.page.all;
  const communityNameFilter = communityId
    ? state.communities.find((c) => String(c.id) === communityId)?.name
    : null;
  try {
    const terms = activeTerms();
    const kindSetting = $("queueKind").value;
    const kinds =
      kindSetting === "both" ? ["posts", "comments"] : [kindSetting];
    const [reportsData, ...scanResults] = await Promise.all([
      apiRequest(
        state.apiVersion === "v4" ? "/report/list" : "/post/report/list",
        {
          query:
            state.apiVersion === "v4"
              ? {
                  unresolved_only: true,
                  community_id: communityId || undefined,
                  limit,
                  page_cursor: state.cursors.reports[page - 1],
                }
              : {
                  unresolved_only: true,
                  community_id: communityId || undefined,
                  limit,
                  page,
                },
        },
      ),
      ...(state.apiVersion === "v3"
        ? [
            apiRequest("/comment/report/list", {
              query: {
                unresolved_only: true,
                community_id: communityId || undefined,
                limit,
                page,
              },
            }),
          ]
        : []),
      ...(terms.length
        ? kinds.map((kind) =>
            fetchList(
              kind,
              communityId,
              "New",
              page,
              state.cursors.matches[kind]?.[page - 1],
            ).then((res) => ({ kind, res })),
          )
        : []),
    ]);

    let postReports = [];
    let commentReports = [];
    let contentScans = [];
    if (state.apiVersion === "v4") {
      const items = reportsData.items || [];
      postReports = items.filter((i) => i.type_ === "post" || i.post_report);
      commentReports = items.filter(
        (i) => i.type_ === "comment" || i.comment_report,
      );
      state.cursors.reports[page] = reportsData.next_page || null;
      contentScans = scanResults;
    } else {
      postReports = reportsData.post_reports || [];
      commentReports = scanResults[0]?.comment_reports || [];
      contentScans = scanResults.slice(1);
    }

    const reportCards = [
      ...postReports.map((v) => Utils.normalizeQueueReport(v, "post")),
      ...commentReports.map((v) => Utils.normalizeQueueReport(v, "comment")),
    ].filter(
      (c) => !communityNameFilter || c.community === communityNameFilter,
    );

    $("navReportCount").textContent = String(reportCards.length);
    $("statOpenReports").textContent = String(reportCards.length);

    const matchCards = [];
    let hasMoreScan = false;
    for (const { kind, res } of contentScans) {
      const rows = res[kind] || [];
      hasMoreScan ||=
        state.apiVersion === "v4"
          ? Boolean(res.next_page)
          : rows.length === limit;
      if (state.apiVersion === "v4") {
        state.cursors.matches[kind] ||= [];
        state.cursors.matches[kind][page] = res.next_page || null;
      }
      for (const view of rows) {
        const item = Utils.contentView(view, kind);
        const matches = Utils.matchTerms(item.text, terms);
        if (matches.length) matchCards.push({ ...item, kind, matches });
      }
    }

    list.replaceChildren();
    let totalRendered = 0;
    for (const c of reportCards) {
      const actions = [
        actionPill(
          t("action_approve"),
          () => resolveReport(c.type, c.reportId, true, c),
          "primary",
        ),
      ];
      if (c.id)
        actions.push(
          actionPill(
            t("action_remove"),
            () => moderateContent(c.type, c.id, "remove", false, c),
            "danger",
          ),
        );
      if (c.url) {
        actions.push(actionPill(t("action_copy_link"), () => copyLink(c.url)));
        const link = document.createElement("a");
        link.href = c.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = t("action_open");
        actions.push(link);
      }
      list.append(
        buildQueueCard({
          ...entityMeta(
            { name: c.creator, actor_id: c.creatorActorId },
            { name: c.community, actor_id: c.communityActorId },
          ),
          timestamp: c.createdAt,
          pillText: t("label_reporter", [
            Utils.formatFullHandle(
              { name: c.reporter, actor_id: c.reporterActorId },
              activeInstanceOrigin(),
            ).replace(/^@/, "") || "?",
            c.reason,
          ]),
          stats: c.stats,
          media: c.media,
          title: c.title,
          body: c.body,
          actions,
        }),
      );
      totalRendered++;
    }
    for (const item of matchCards) {
      const typeKey = item.kind === "posts" ? "post" : "comment";
      const details = {
        id: item.item.id,
        kind: typeKey,
        title: item.item.name || "",
        text: item.text,
        community: item.community.name,
        creator: item.creator.name,
        url: item.url,
      };
      const actions = [];
      if (item.kind === "posts") {
        actions.push(
          actionPill(
            item.item.locked ? t("action_unlock") : t("action_lock"),
            () =>
              moderateContent(
                "post",
                item.item.id,
                "lock",
                item.item.locked,
                details,
              ),
          ),
        );
      }
      actions.push(
        actionPill(
          t("action_remove"),
          () =>
            moderateContent(typeKey, item.item.id, "remove", false, details),
          "danger",
        ),
      );
      if (item.url) {
        actions.push(
          actionPill(t("action_copy_link"), () => copyLink(item.url)),
        );
        const link = document.createElement("a");
        link.href = item.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = t("action_open");
        actions.push(link);
      }
      list.append(
        buildQueueCard({
          ...entityMeta(item.creator, item.community),
          timestamp: item.item.published || item.item.published_at,
          pillText: t("label_match", item.matches.join(", ")),
          pillKind: "match",
          stats: item.stats,
          media: item.media,
          title:
            item.item.name ||
            (typeKey === "post" ? t("label_post") : t("label_comment")),
          body: item.kind === "posts" ? item.item.body || "" : item.text,
          actions,
        }),
      );
      totalRendered++;
    }

    if (!totalRendered) {
      list.append(
        emptyState(
          t("queue_empty_clean_title"),
          t("queue_empty_clean_all_desc"),
        ),
      );
    }
    $("queuePagination").hidden = false;
    $("queuePrev").disabled = page <= 1;
    setPaginationLabel(page, totalRendered, limit);
    const hasMoreReports =
      state.apiVersion === "v4"
        ? Boolean(state.cursors.reports[page])
        : postReports.length >= limit || commentReports.length >= limit;
    $("queueNext").disabled = !hasMoreReports && !hasMoreScan;
  } catch (error) {
    setBanner(status, t("queue_err_load"), safeError(error), "error");
    list.replaceChildren();
    $("queuePagination").hidden = true;
  }
}

async function renderReportsQueue(list, status) {
  try {
    const data = await fetchReports();
    const communityNameFilter = $("queueCommunity").value
      ? state.communities.find(
          (c) => String(c.id) === $("queueCommunity").value,
        )?.name
      : null;

    const cards = [
      ...data.posts.map((v) => Utils.normalizeQueueReport(v, "post")),
      ...data.comments.map((v) => Utils.normalizeQueueReport(v, "comment")),
    ].filter(
      (c) => !communityNameFilter || c.community === communityNameFilter,
    );

    $("navReportCount").textContent = String(cards.length);
    $("statOpenReports").textContent = String(cards.length);

    list.replaceChildren();
    if (!cards.length) {
      list.append(
        emptyState(
          t("queue_empty_clean_title"),
          t("queue_empty_clean_reports_desc"),
        ),
      );
    } else {
      for (const c of cards) {
        const actions = [
          actionPill(
            t("action_approve"),
            () => resolveReport(c.type, c.reportId, true, c),
            "primary",
          ),
        ];
        if (c.id)
          actions.push(
            actionPill(
              t("action_remove"),
              () => moderateContent(c.type, c.id, "remove", false, c),
              "danger",
            ),
          );
        if (c.url) {
          actions.push(
            actionPill(t("action_copy_link"), () => copyLink(c.url)),
          );
          const link = document.createElement("a");
          link.href = c.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = t("action_open");
          actions.push(link);
        }
        list.append(
          buildQueueCard({
            ...entityMeta(
              { name: c.creator, actor_id: c.creatorActorId },
              { name: c.community, actor_id: c.communityActorId },
            ),
            timestamp: c.createdAt,
            pillText: t("label_reporter", [
              Utils.formatFullHandle(
                { name: c.reporter, actor_id: c.reporterActorId },
                activeInstanceOrigin(),
              ).replace(/^@/, "") || "?",
              c.reason,
            ]),
            stats: c.stats,
            media: c.media,
            title: c.title,
            body: c.body,
            actions,
          }),
        );
      }
    }
    $("queuePagination").hidden = false;
    $("queuePrev").disabled = state.page.reports <= 1;
    const pageLimit = Number($("queuePageSize").value);
    setPaginationLabel(state.page.reports, cards.length, pageLimit);
    $("queueNext").disabled =
      state.apiVersion === "v4"
        ? !state.cursors.reports[state.page.reports]
        : data.posts.length < pageLimit && data.comments.length < pageLimit;
  } catch (error) {
    setBanner(status, t("queue_err_reports"), safeError(error), "error");
    list.replaceChildren();
    $("queuePagination").hidden = true;
  }
}

async function fetchList(kind, communityId, sort, page, cursor) {
  const path = kind === "posts" ? "/post/list" : "/comment/list";
  const apiSort = state.apiVersion === "v4" ? sort.toLowerCase() : sort;
  return apiRequest(path, {
    query: {
      community_id: communityId || undefined,
      type_: communityId
        ? undefined
        : state.apiVersion === "v4"
          ? "moderator_view"
          : "ModeratorView",
      sort: apiSort,
      limit: Number($("queuePageSize").value),
      ...(state.apiVersion === "v3" ? { page } : { page_cursor: cursor }),
    },
  });
}

async function renderMatchesQueue(list, status) {
  const terms = activeTerms();
  if (!terms.length) {
    list.replaceChildren(
      emptyState(
        t("queue_empty_no_terms_title"),
        t("queue_empty_no_terms_desc"),
      ),
    );
    $("queuePagination").hidden = true;
    return;
  }
  const communityId = $("queueCommunity").value;
  const kindSetting = $("queueKind").value;
  const kinds = kindSetting === "both" ? ["posts", "comments"] : [kindSetting];
  const limit = Number($("queuePageSize").value);
  try {
    const collected = [];
    let hasMore = false;
    for (const kind of kinds) {
      const result = await fetchList(
        kind,
        communityId,
        "New",
        state.page.matches,
        state.cursors.matches[kind]?.[state.page.matches - 1],
      );
      const rows = result[kind] || [];
      hasMore ||=
        state.apiVersion === "v4"
          ? Boolean(result.next_page)
          : rows.length === limit;
      for (const view of rows) {
        const item = Utils.contentView(view, kind);
        const matches = Utils.matchTerms(item.text, terms);
        if (matches.length) collected.push({ ...item, kind, matches });
      }
      if (state.apiVersion === "v4") {
        state.cursors.matches[kind] ||= [];
        state.cursors.matches[kind][state.page.matches] =
          result.next_page || null;
      }
    }
    list.replaceChildren();
    if (!collected.length) {
      list.append(
        emptyState(
          t("queue_empty_no_matches_title"),
          t("queue_empty_no_matches_desc"),
        ),
      );
    } else {
      for (const item of collected) {
        const typeKey = item.kind === "posts" ? "post" : "comment";
        const details = {
          id: item.item.id,
          kind: typeKey,
          title: item.item.name || "",
          text: item.text,
          community: item.community.name,
          creator: item.creator.name,
          url: item.url,
        };
        const actions = [];
        if (item.kind === "posts") {
          actions.push(
            actionPill(
              item.item.locked ? t("action_unlock") : t("action_lock"),
              () =>
                moderateContent(
                  "post",
                  item.item.id,
                  "lock",
                  item.item.locked,
                  details,
                ),
            ),
          );
        }
        actions.push(
          actionPill(
            t("action_remove"),
            () =>
              moderateContent(typeKey, item.item.id, "remove", false, details),
            "danger",
          ),
        );
        if (item.url) {
          actions.push(
            actionPill(t("action_copy_link"), () => copyLink(item.url)),
          );
          const link = document.createElement("a");
          link.href = item.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = t("action_open");
          actions.push(link);
        }
        list.append(
          buildQueueCard({
            ...entityMeta(item.creator, item.community),
            timestamp: item.item.published || item.item.published_at,
            pillText: t("label_match", item.matches.join(", ")),
            pillKind: "match",
            stats: item.stats,
            media: item.media,
            title:
              item.item.name ||
              (typeKey === "post" ? t("label_post") : t("label_comment")),
            body: item.kind === "posts" ? item.item.body || "" : item.text,
            actions,
          }),
        );
      }
    }
    $("queuePagination").hidden = false;
    $("queuePrev").disabled = state.page.matches <= 1;
    setPaginationLabel(state.page.matches, collected.length, limit);
    $("queueNext").disabled = !hasMore;
  } catch (error) {
    setBanner(status, t("queue_err_scan"), safeError(error), "error");
    list.replaceChildren();
    $("queuePagination").hidden = true;
  }
}

async function renderContentQueue(list, status) {
  const communityId = $("queueCommunity").value;
  const kind = $("queueKind").value === "comments" ? "comments" : "posts";
  const sort = $("queueSort").value;
  try {
    const result = await fetchList(
      kind,
      communityId,
      sort,
      state.page.content,
      state.cursors.content[state.page.content - 1],
    );
    const rows = result[kind] || [];
    if (state.apiVersion === "v4")
      state.cursors.content[state.page.content] = result.next_page || null;
    list.replaceChildren();
    if (!rows.length) {
      list.append(
        emptyState(
          t("queue_empty_no_content_title"),
          t("queue_empty_no_content_desc"),
        ),
      );
    } else {
      for (const view of rows) {
        const info = Utils.contentView(view, kind);
        const typeKey = kind === "posts" ? "post" : "comment";
        const details = {
          id: info.item.id,
          kind: typeKey,
          title: info.item.name || "",
          text: info.text,
          community: info.community.name,
          creator: info.creator.name,
          url: info.url,
        };
        const actions = [];
        if (kind === "posts") {
          actions.push(
            actionPill(
              info.item.locked ? t("action_unlock") : t("action_lock"),
              () =>
                moderateContent(
                  "post",
                  info.item.id,
                  "lock",
                  info.item.locked,
                  details,
                ),
            ),
          );
        }
        actions.push(
          actionPill(
            t("action_remove"),
            () =>
              moderateContent(typeKey, info.item.id, "remove", false, details),
            "danger",
          ),
        );
        if (info.url) {
          actions.push(
            actionPill(t("action_copy_link"), () => copyLink(info.url)),
          );
          const link = document.createElement("a");
          link.href = info.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = t("action_open");
          actions.push(link);
        }
        list.append(
          buildQueueCard({
            ...entityMeta(info.creator, info.community),
            timestamp: info.item.published || info.item.published_at,
            pillText: info.item.locked ? t("label_locked") : null,
            stats: info.stats,
            media: info.media,
            title:
              info.item.name ||
              (typeKey === "post" ? t("label_post") : t("label_comment")),
            body: kind === "posts" ? info.item.body || "" : info.text,
            actions,
          }),
        );
      }
    }
    $("queuePagination").hidden = false;
    $("queuePrev").disabled = state.page.content <= 1;
    setPaginationLabel(
      state.page.content,
      rows.length,
      Number($("queuePageSize").value),
    );
    $("queueNext").disabled =
      !rows.length ||
      (state.apiVersion === "v3" &&
        rows.length < Number($("queuePageSize").value)) ||
      (state.apiVersion === "v4" && !result.next_page);
  } catch (error) {
    setBanner(status, t("queue_err_content"), safeError(error), "error");
    list.replaceChildren();
    $("queuePagination").hidden = true;
  }
}

async function mapSettledLimited(items, concurrency, shouldStop, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      if (shouldStop?.()) return;
      const index = nextIndex++;
      try {
        results[index] = {
          status: "fulfilled",
          value: await fn(items[index], index),
        };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    worker,
  );
  await Promise.all(workers);
  return results;
}

async function renderModlogQueue(list, status) {
  const communityId = $("queueCommunity").value;
  const selectedAction = $("queueModlogAction").value;
  const page = state.page.modlog;
  const session = state.session;
  const request = ++state.modlogRequest;
  const stale = () =>
    request !== state.modlogRequest ||
    state.session !== session ||
    state.activeQueueTab !== "modlog";
  state.lastModlogRows = [];
  $("queuePagination").hidden = true;
  list.replaceChildren();
  try {
    let rows = [];
    let hasNext = false;
    if (communityId) {
      const data = await apiRequest("/modlog", {
        query: {
          community_id: communityId,
          type_:
            state.apiVersion === "v4" ? selectedAction || undefined : undefined,
          limit: 50,
          ...(state.apiVersion === "v3"
            ? { page }
            : { page_cursor: state.cursors.modlog[page - 1] }),
        },
      });
      if (stale()) return;
      rows = Utils.extractModlogRows(data);
      if (state.apiVersion === "v4")
        state.cursors.modlog[page] = data.next_page || null;
      hasNext =
        state.apiVersion === "v4" ? Boolean(data.next_page) : rows.length >= 50;
      $("queuePagination").hidden = false;
    } else {
      if (!state.communities.length) {
        state.lastModlogRows = [];
        list.append(
          emptyState(
            t("queue_empty_no_communities_title"),
            t("queue_empty_no_communities_desc"),
          ),
        );
        $("queuePagination").hidden = true;
        return;
      }
      const results = await mapSettledLimited(
        state.communities,
        4,
        stale,
        (c) =>
          apiRequest("/modlog", {
            query: {
              community_id: c.id,
              type_:
                state.apiVersion === "v4"
                  ? selectedAction || undefined
                  : undefined,
              limit: 20,
            },
          }),
      );
      if (stale()) return;
      const missing = results.flatMap((result, index) =>
        result.status === "rejected" ? [state.communities[index].name] : [],
      );
      if (missing.length === results.length) throw results[0].reason;
      if (missing.length)
        setBanner(status, t("queue_err_modlog"), missing.join(", "), "warning");
      rows = Utils.mergeModlogRows(
        results
          .filter((r) => r.status === "fulfilled")
          .map((r) => Utils.extractModlogRows(r.value)),
      );
      $("queuePagination").hidden = true;
    }

    rows = rows.filter(
      (row) =>
        !selectedAction ||
        row.kind === selectedAction ||
        row.legacyKind === selectedAction,
    );
    state.lastModlogRows = rows;
    if (!rows.length) {
      list.append(
        emptyState(
          t("queue_empty_no_records_title"),
          t("queue_empty_no_records_desc"),
        ),
      );
    } else {
      for (const row of rows) {
        const actions = [];
        if (row.url) {
          actions.push(
            actionPill(t("action_copy_link"), () => copyLink(row.url)),
          );
          const link = document.createElement("a");
          link.href = row.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = t("action_open");
          actions.push(link);
        }
        const inst = activeInstanceOrigin();
        const modTitle =
          row.targetTitle ||
          (row.targetUser
            ? Utils.formatFullHandle(
                { name: row.targetUser, actor_id: row.targetUserActorId },
                inst,
              )
            : "");
        const modBody = buildModlogDetails(row, inst);
        list.append(
          buildQueueCard({
            ...entityMeta(
              { name: row.moderator, actor_id: row.moderatorActorId },
              { name: row.community, actor_id: row.communityActorId },
            ),
            timestamp: row.date,
            pillText: row.label,
            title: modTitle || row.label,
            body: modBody || null,
            actions,
          }),
        );
      }
    }
    $("queuePrev").disabled = state.page.modlog <= 1;
    setPaginationLabel(state.page.modlog, rows.length, 50);
    $("queueNext").disabled = !hasNext;
  } catch (error) {
    if (stale()) return;
    console.error("Modlog", error);
    state.lastModlogRows = [];
    setBanner(status, t("queue_err_modlog"), "", "error");
    $("queuePagination").hidden = true;
  }
}

async function resolveReport(type, reportId, resolved, details = {}) {
  try {
    const base =
      type === "post" ? "/post/report/resolve" : "/comment/report/resolve";
    if (!reportId) return showToast(t("toast_missing_content_id"), "error");
    await apiRequest(base, {
      method: "PUT",
      body: { report_id: reportId, resolved },
    });
    showToast(t("toast_report_resolved"), "success");
    await recordModeration({
      action: resolved ? "report_resolved" : "report_reopened",
      actionLabel: resolved
        ? t("history_report_resolved")
        : t("history_report_reopened"),
      kind: type,
      targetId: String(reportId),
      community: details.community || "",
      creator: details.creator || "",
      text: (details.body || details.text || "").slice(0, 3000),
      url: details.url || "",
    });
    await loadActiveQueueTab();
  } catch (error) {
    showToast(safeError(error), "error");
  }
}

async function moderateContent(
  type,
  id,
  action,
  currentLocked = false,
  details = {},
) {
  if (!id) return showToast(t("toast_missing_content_id"), "error");
  const route =
    type === "post"
      ? action === "lock"
        ? "/post/lock"
        : "/post/remove"
      : "/comment/remove";
  const reason = prompt(t("prompt_reason"), "");
  if (reason === null) return;
  const body =
    type === "post"
      ? action === "lock"
        ? { post_id: id, locked: !currentLocked, reason }
        : { post_id: id, removed: true, reason }
      : { comment_id: id, removed: true, reason };
  const method = "POST";
  if (
    !confirm(
      action === "lock"
        ? t("confirm_lock_toggle")
        : t("confirm_remove_content"),
    )
  )
    return;
  try {
    await apiRequest(route, { method, body });
    showToast(t("toast_action_applied"), "success");
    await recordModeration({
      action,
      actionLabel:
        action === "lock"
          ? currentLocked
            ? t("history_post_unlocked")
            : t("history_post_locked")
          : type === "post"
            ? t("history_post_removed")
            : t("history_comment_removed"),
      kind: type,
      targetId: String(id),
      community: details.community || "",
      creator: details.creator || "",
      text: (details.body || details.text || "").slice(0, 3000),
      url: details.url || "",
      reason,
    });
    await loadActiveQueueTab();
  } catch (error) {
    showToast(safeError(error), "error");
  }
}

function renderRulesets() {
  const list = $("rulesetList");
  list.replaceChildren();
  $("rulesetSummary").textContent = t("rules_set_count", state.rulesets.length);
  $("navRuleCount").textContent = String(state.rulesets.length);
  updateSidebarStats();
  if (!state.rulesets.length) {
    list.append(emptyState(t("rules_empty_title"), t("rules_empty_desc")));
    return;
  }
  for (const ruleset of state.rulesets) {
    const row = document.createElement("div");
    row.className = "item-row";
    const main = document.createElement("div");
    main.className = "item-main";
    const title = document.createElement("div");
    title.className = "item-title";
    title.textContent = ruleset.name;
    const meta = document.createElement("div");
    meta.className = "item-meta";
    meta.textContent = t("rules_meta", [
      ruleset.terms.length,
      ruleset.scope === "instance"
        ? ruleset.instanceUrl
        : t("rules_scope_global"),
    ]);
    main.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "item-actions";
    const enabled = document.createElement("span");
    enabled.className = `tag ${ruleset.enabled ? "" : "warning"}`;
    enabled.textContent = ruleset.enabled
      ? t("rules_status_enabled")
      : t("rules_status_disabled");
    const useBtn = actionPill(
      ruleset.id === state.settings.activeRulesetId
        ? t("rules_selected")
        : t("rules_use"),
      () => activateRuleset(ruleset.id),
      "secondary",
    );
    useBtn.disabled = ruleset.id === state.settings.activeRulesetId;
    actions.append(
      enabled,
      useBtn,
      actionPill(t("rules_edit"), () => editRuleset(ruleset.id)),
      actionPill(t("rules_delete"), () => deleteRuleset(ruleset.id), "danger"),
    );
    row.append(main, actions);
    list.append(row);
  }
}

async function persistSettings() {
  await api.storage.local.set({ settings: state.settings });
}
async function activateRuleset(id) {
  state.settings.activeRulesetId = id;
  await persistSettings();
  renderRulesets();
  showToast(t("rules_toast_activated"));
}
function editRuleset(id) {
  const rule = state.rulesets.find((r) => r.id === id);
  if (!rule) return;
  $("rulesetId").value = rule.id;
  $("rulesetName").value = rule.name;
  $("rulesetTerms").value = rule.terms.join("\n");
  $("rulesetScope").value = rule.scope || "global";
  $("rulesetEnabled").value = String(rule.enabled);
  $("saveRulesetButton").textContent = t("rules_update");
  $("rulesetName").focus();
}
function clearRulesetForm() {
  $("rulesetId").value = "";
  $("rulesetName").value = "";
  $("rulesetTerms").value = "";
  $("rulesetScope").value = "global";
  $("rulesetEnabled").value = "true";
  $("saveRulesetButton").textContent = t("rules_save");
}
async function saveRuleset() {
  const name = $("rulesetName").value.trim();
  const terms = [
    ...new Set(
      $("rulesetTerms")
        .value.split(/\r?\n/)
        .map((term) => term.trim())
        .filter(Boolean),
    ),
  ];
  if (!name) return showToast(t("rules_toast_enter_name"), "error");
  const id =
    $("rulesetId").value ||
    (globalThis.crypto?.randomUUID?.() ?? `rule-${Date.now()}`);
  const existing = state.rulesets.find((r) => r.id === id);
  const entry = {
    id,
    name,
    terms,
    enabled: $("rulesetEnabled").value === "true",
    scope: $("rulesetScope").value,
    instanceUrl:
      $("rulesetScope").value === "instance"
        ? state.session?.instanceUrl || state.settings.activeInstance
        : null,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  state.rulesets = existing
    ? state.rulesets.map((r) => (r.id === id ? entry : r))
    : [...state.rulesets, entry];
  if (
    !state.settings.activeRulesetId ||
    !state.rulesets.some((r) => r.id === state.settings.activeRulesetId)
  )
    state.settings.activeRulesetId = id;
  await api.storage.local.set({
    rulesets: state.rulesets,
    settings: state.settings,
  });
  clearRulesetForm();
  renderRulesets();
  showToast(t("rules_toast_saved"), "success");
}
async function deleteRuleset(id) {
  if (state.rulesets.length === 1)
    return showToast(t("rules_toast_keep_one"), "error");
  const target = state.rulesets.find((r) => r.id === id);
  if (!target || !confirm(t("rules_confirm_delete", target.name))) return;
  state.rulesets = state.rulesets.filter((r) => r.id !== id);
  if (state.settings.activeRulesetId === id)
    state.settings.activeRulesetId = state.rulesets[0].id;
  await api.storage.local.set({
    rulesets: state.rulesets,
    settings: state.settings,
  });
  renderRulesets();
}
async function exportRules() {
  const blob = new Blob(
    [
      JSON.stringify(
        {
          format: "localmoderation-rules",
          version: 1,
          exportedAt: new Date().toISOString(),
          rulesets: state.rulesets,
        },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "localmoderation-rules.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function importRules(file) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    let imported = Array.isArray(parsed)
      ? [
          {
            id: `import-${Date.now()}`,
            name: t("rules_imported_name"),
            enabled: true,
            scope: "global",
            terms: parsed,
          },
        ]
      : parsed.rulesets;
    if (
      !Array.isArray(imported) ||
      imported.some((rule) => !rule || !Array.isArray(rule.terms))
    )
      throw new Error(t("rules_err_invalid_file"));
    const normalized = imported.map((rule, index) => ({
      id: globalThis.crypto?.randomUUID?.() || `import-${Date.now()}-${index}`,
      name: String(rule.name || t("rules_default_set_name", index + 1)),
      enabled: rule.enabled !== false,
      scope: rule.scope === "instance" ? "instance" : "global",
      instanceUrl: rule.instanceUrl || null,
      terms: [
        ...new Set(
          rule.terms.map((term) => String(term).trim()).filter(Boolean),
        ),
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    state.rulesets = [...state.rulesets, ...normalized];
    await api.storage.local.set({ rulesets: state.rulesets });
    renderRulesets();
    showToast(t("rules_toast_imported", normalized.length), "success");
  } catch (error) {
    showToast(safeError(error), "error");
  } finally {
    $("rulesFile").value = "";
  }
}

function filteredHistoryRows() {
  const period = $("historyPeriod").value;
  const cutoff = period === "all" ? 0 : Date.now() - Number(period) * 86400000;
  return state.moderationHistory
    .filter((item) => new Date(item.createdAt).getTime() >= cutoff)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}
function renderHistory() {
  const pageSize = Number($("historyPageSize").value);
  const rows = filteredHistoryRows();
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  state.historyPage = Math.min(state.historyPage, totalPages);
  const list = $("historyList");
  list.replaceChildren();
  $("historyCount").textContent = String(rows.length);
  $("historyPageLabel").textContent = t("pagination_page_of", [
    state.historyPage,
    totalPages,
  ]);
  $("historyPrev").disabled = state.historyPage <= 1;
  $("historyNext").disabled = state.historyPage >= totalPages;
  updateSidebarStats();
  const pageRows = rows.slice(
    (state.historyPage - 1) * pageSize,
    state.historyPage * pageSize,
  );
  if (!pageRows.length) {
    list.append(
      emptyState(t("queue_empty_no_records_title"), t("history_empty_desc")),
    );
    return;
  }
  for (const item of pageRows) {
    const actions = [];
    if (item.url) {
      const link = document.createElement("a");
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = t("action_open");
      actions.push(link);
    }
    list.append(
      buildQueueCard({
        ...entityMeta(item.actor || t("label_moderator"), item.community),
        timestamp: item.createdAt,
        pillText: item.actionLabel,
        title: item.reason || item.actionLabel,
        body: item.text || "",
        actions,
      }),
    );
  }
}
async function recordModeration(entry) {
  const record = {
    id:
      globalThis.crypto?.randomUUID?.() ||
      `history-${Date.now()}-${Math.random()}`,
    createdAt: new Date().toISOString(),
    actor: state.session?.username || t("label_moderator"),
    instanceUrl: state.session?.instanceUrl || state.settings.activeInstance,
    ...entry,
  };
  state.moderationHistory.unshift(record);
  await api.storage.local.set({ moderationHistory: state.moderationHistory });
  state.historyPage = 1;
  renderHistory();
}
function exportHistory() {
  const blob = new Blob(
    [
      JSON.stringify(
        {
          format: "localmoderation-history",
          version: 1,
          exportedAt: new Date().toISOString(),
          items: state.moderationHistory,
        },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "localmoderation-history.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function probeInstance() {
  const button = $("probeInstanceButton");
  button.disabled = true;
  button.textContent = t("settings_probing");
  try {
    const instanceUrl = Utils.normalizeInstance($("instanceUrl").value);
    await requestInstancePermission(instanceUrl);
    state.settings.activeInstance = instanceUrl;
    const result = await detectApi(instanceUrl);
    state.settings.apiVersion = result.version;
    state.apiVersion = state.session?.apiVersion || result.version;
    await saveCustomInstance(instanceUrl, true);
    await persistSettings();
    updateHeader();
    renderInstancePreset();
    setBanner(
      $("loginStatus"),
      t("banner_conn_verified_title"),
      t("banner_conn_verified_msg", result.version),
      "success",
    );
    await saveConnectionState(
      "ready",
      t("banner_conn_ready_msg", result.version),
      instanceUrl,
    );
  } catch (error) {
    const challenge = /Anubis|Cloudflare|CAPTCHA/.test(error.message);
    setBanner(
      $("loginStatus"),
      challenge ? t("banner_verification_required") : t("banner_probe_failed"),
      safeError(error),
      challenge ? "warning" : "error",
    );
    await saveConnectionState(
      challenge ? "challenge" : "error",
      safeError(error),
      $("instanceUrl").value,
    );
  } finally {
    button.disabled = false;
    button.textContent = t("settings_probe_btn");
  }
}

async function login() {
  const button = $("loginButton");
  if (state.busy) return;
  const previousSession = state.session;
  const previousApiVersion = state.apiVersion;
  state.busy = true;
  button.disabled = true;
  button.textContent = t("settings_logging_in");
  try {
    const instanceUrl = Utils.normalizeInstance($("instanceUrl").value);
    const username = $("loginName").value.trim();
    const password = $("loginPassword").value;
    if (!username || !password) throw new Error(t("err_credentials_required"));
    await requestInstancePermission(instanceUrl);
    state.settings.activeInstance = instanceUrl;
    const detected = await detectApi(instanceUrl);
    state.apiVersion = detected.version;
    const localSite =
      detected.site?.local_site ||
      detected.site?.local_site_view?.local_site ||
      detected.site?.site_view?.local_site ||
      detected.site?.site?.local_site ||
      detected.site ||
      {};
    if (localSite.captcha_enabled) {
      const hasCaptcha =
        state.pendingCaptcha?.instanceUrl === instanceUrl &&
        state.pendingCaptcha.apiVersion === detected.version;
      if (!hasCaptcha) {
        try {
          await loadLemmyCaptcha(instanceUrl, detected.version);
        } catch {}
      }
      if (state.pendingCaptcha && !$("captchaAnswer").value.trim())
        throw new Error(t("err_captcha_required"));
    }
    const loginPath =
      detected.version === "v4" ? "/account/auth/login" : "/user/login";
    const loginBody =
      detected.version === "v4"
        ? { username, password }
        : { username_or_email: username, password };
    const totp = $("loginTotp").value.trim();
    if (totp)
      loginBody[detected.version === "v4" ? "totp_2fa_token" : "totp_2fa"] =
        totp;
    if (
      state.pendingCaptcha?.instanceUrl === instanceUrl &&
      state.pendingCaptcha.apiVersion === detected.version &&
      $("captchaAnswer").value.trim()
    ) {
      loginBody.captcha_uuid = state.pendingCaptcha.uuid;
      loginBody.captcha_answer = $("captchaAnswer").value.trim();
    }
    let loginResponse;
    try {
      loginResponse = await apiRequest(loginPath, {
        method: "POST",
        body: loginBody,
        jwt: null,
        instanceUrl,
        version: detected.version,
      });
    } catch (error) {
      if (
        /captcha/i.test(error.message) &&
        !/Cloudflare|Anubis/.test(error.message)
      ) {
        try {
          await loadLemmyCaptcha(instanceUrl, detected.version);
        } catch {}
        throw new Error(t("err_captcha_requested"));
      }
      throw error;
    }
    if (!loginResponse.jwt) throw new Error(t("err_token_missing"));
    state.lastModlogRows = [];
    resetQueuePaging();
    state.session = {
      instanceUrl,
      apiVersion: detected.version,
      jwt: loginResponse.jwt,
      username,
      savedAt: new Date().toISOString(),
    };
    const accountResponse =
      detected.version === "v4"
        ? await apiRequest("/account", {
            jwt: loginResponse.jwt,
            instanceUrl,
            version: detected.version,
          })
        : await apiRequest("/site", {
            jwt: loginResponse.jwt,
            instanceUrl,
            version: detected.version,
          });
    const account = Utils.extractAccount(accountResponse);
    state.session.username =
      account?.local_user_view?.person?.name ||
      account?.local_user_view?.local_user?.person?.name ||
      account?.local_user?.person?.name ||
      username;
    await api.storage.local.set({
      authSession: state.session,
      settings: {
        ...state.settings,
        activeInstance: instanceUrl,
        apiVersion: detected.version,
      },
    });
    state.settings.apiVersion = detected.version;
    await saveCustomInstance(instanceUrl, true);
    state.queueLoaded = false;
    $("loginPassword").value = "";
    $("loginTotp").value = "";
    $("lemmyCaptchaPanel").hidden = true;
    state.pendingCaptcha = null;
    await loadCommunities(account);
    updateHeader();
    setBanner(
      $("loginStatus"),
      t("banner_logged_in_title"),
      `@${state.session.username}  |  ${instanceUrl}`,
      "success",
    );
    await saveConnectionState(
      "connected",
      `@${state.session.username}`,
      instanceUrl,
    );
    showToast(t("toast_logged_in"), "success");
    selectView("queue");
  } catch (error) {
    state.session = previousSession;
    state.apiVersion = previousApiVersion;
    updateHeader();
    const needsVerification = /CAPTCHA|Anubis|Cloudflare|verify/i.test(
      error.message,
    );
    setBanner(
      $("loginStatus"),
      needsVerification
        ? t("banner_verification_required")
        : t("banner_login_failed"),
      safeError(error),
      needsVerification ? "warning" : "error",
    );
    await saveConnectionState(
      needsVerification ? "challenge" : "error",
      safeError(error),
      $("instanceUrl").value,
    );
  } finally {
    state.busy = false;
    button.disabled = false;
    button.textContent = t("settings_login_btn");
  }
}

async function logout() {
  $("accountDropdown").hidden = true;
  $("accountMenuBtn").setAttribute("aria-expanded", "false");
  if (state.session && state.apiVersion) {
    try {
      await apiRequest(
        state.apiVersion === "v4" ? "/account/auth/logout" : "/user/logout",
        { method: "POST" },
      );
    } catch {}
  }
  state.session = null;
  state.lastModlogRows = [];
  resetQueuePaging();
  state.apiVersion = null;
  state.communities = [];
  state.queueLoaded = false;
  await api.storage.local.remove(["authSession", "moderatedCommunities"]);
  await saveConnectionState(
    "ready",
    t("status_not_logged_in"),
    state.settings.activeInstance,
  );
  await persistSettings();
  renderSidebarCommunities();
  updateHeader();
  refreshReportsCount();
  setBanner(
    $("loginStatus"),
    t("banner_logged_out_title"),
    t("banner_logged_out_msg"),
    "success",
  );
  selectView("settings");
}

async function loadLemmyCaptcha(
  instanceUrl = Utils.normalizeInstance($("instanceUrl").value),
  version = state.apiVersion,
) {
  if (!version) version = (await detectApi(instanceUrl)).version;
  const path =
    version === "v4" ? "/account/auth/get_captcha" : "/user/get_captcha";
  const response = await apiRequest(path, { jwt: null, instanceUrl, version });
  const captcha = response.ok || response;
  if (!captcha?.uuid || !captcha?.png)
    throw new Error(t("err_captcha_fetch_failed"));
  state.pendingCaptcha = {
    uuid: captcha.uuid,
    instanceUrl,
    apiVersion: version,
  };
  $("lemmyCaptchaImage").src = captcha.png.startsWith("data:")
    ? captcha.png
    : `data:image/png;base64,${captcha.png}`;
  $("lemmyCaptchaPanel").hidden = false;
  $("captchaAnswer").value = "";
}

async function restoreSession() {
  const data = await api.storage.local.get([
    "settings",
    "rulesets",
    "authSession",
    "moderationHistory",
  ]);
  state.settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  $("autoLoadOnOpenToggle").checked = state.settings.autoLoadOnOpen !== false;
  $("showMediaToggle").checked = Boolean(state.settings.showMedia);
  state.rulesets =
    Array.isArray(data.rulesets) && data.rulesets.length
      ? data.rulesets
      : [
          {
            id: "default",
            name: "Default rules",
            enabled: true,
            terms: [],
            scope: "global",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ];
  if (!data.rulesets) await api.storage.local.set({ rulesets: state.rulesets });
  state.session = data.authSession || null;
  state.moderationHistory = Array.isArray(data.moderationHistory)
    ? data.moderationHistory
    : [];
  $("instanceUrl").value =
    state.session?.instanceUrl || state.settings.activeInstance;
  renderInstancePreset();
  renderRulesets();
  updateHeader();
  renderHistory();
  if (!state.session?.jwt) {
    renderSidebarCommunities();
    selectView("settings");
    return;
  }
  try {
    const detected = await detectApi(
      state.session.instanceUrl || state.settings.activeInstance,
    );
    state.apiVersion = detected.version;
    state.session.apiVersion = detected.version;
    state.settings.apiVersion = detected.version;
    const accountResponse =
      state.apiVersion === "v4"
        ? await apiRequest("/account")
        : await apiRequest("/site");
    const account = Utils.extractAccount(accountResponse);
    await loadCommunities(account);
    await api.storage.local.set({
      authSession: state.session,
      settings: state.settings,
    });
    setBanner(
      $("loginStatus"),
      t("banner_logged_in_title"),
      `@${state.session.username}  |  ${state.session.instanceUrl}`,
      "success",
    );
    selectView("queue");
  } catch (error) {
    if (
      /401|403|not_logged|unauthorized/i.test(error.message) &&
      !/CAPTCHA|Anubis|Cloudflare/.test(error.message)
    ) {
      await api.storage.local.remove(["authSession", "moderatedCommunities"]);
      state.session = null;
      state.apiVersion = null;
      setBanner(
        $("loginStatus"),
        t("banner_session_expired_title"),
        t("banner_session_expired_msg"),
        "warning",
      );
      selectView("settings");
    } else {
      showToast(safeError(error), "error");
    }
  }
  updateHeader();
}

function setResultNote(elementId, message, isError = false) {
  const el = $(elementId);
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("error", Boolean(isError));
}

function formatMeshraniumError(reason) {
  if (!reason || reason === "disabled") return "";
  if (reason === "no-permission") return t("int_err_no_permission");
  if (reason === "payload-too-large") return t("int_err_payload_large");
  if (reason === "app_not_running") return t("int_err_app_not_running");
  if (reason === "app_closed" || reason === "pipe_unavailable")
    return t("int_err_app_not_running");
  if (reason === "host-unreachable" || reason === "host_missing")
    return t("int_err_host_missing");
  if (reason === "timeout") return t("int_err_timeout");
  return t("int_err_connect_failed");
}

async function refreshMeshraniumStatus() {
  const text = $("meshraniumStatusText");
  const dot = $("meshraniumStatusDot");
  dot.className = "meshranium-status-dot connecting";
  text.textContent = "";
  const status = await MeshraniumConnect.status();
  dot.title = t("int_status_title");
  dot.setAttribute("aria-label", t("int_status_title"));
  if (status.mobile) {
    dot.className = "meshranium-status-dot online";
    text.textContent = t("int_status_mobile_ready");
    return status;
  }
  if (status.reason === "disabled") {
    dot.className = "meshranium-status-dot disabled";
    text.textContent = "";
    return status;
  }
  if (status.connected) {
    dot.className = "meshranium-status-dot online";
    text.textContent = t("int_status_connected");
    return status;
  }
  dot.className = "meshranium-status-dot offline";
  text.textContent = formatMeshraniumError(status.reason);
  return status;
}

async function exportIntegrationData(appName, mobile = false) {
  const resultId = appName === "SolidWriting" ? "swResult" : "ssResult";
  try {
    if (!state.integrationsEnabled) throw new Error(t("int_err_enable_first"));
    const items = state.lastModlogRows.length
      ? state.lastModlogRows
      : filteredHistoryRows();
    if (!items.length) throw new Error(t("int_err_no_items"));
    const instance =
      state.session?.instanceUrl || state.settings.activeInstance;
    const payload =
      appName === "SolidWriting"
        ? Utils.buildSolidWritingPayload({
            instance,
            action: $("swActionSelect").value,
            items,
          })
        : Utils.buildSolidSheetsPayload({
            instance,
            action: $("ssActionSelect").value,
            items,
          });
    if (mobile) {
      const url = await MeshraniumConnect.buildMobileDeepLink(
        payload.app,
        payload.action,
        { source: payload.source, options: payload.options },
      );
      if (!url) {
        setResultNote(resultId, t("int_err_payload_large"), true);
        return;
      }
      api.tabs.create({ url });
      setResultNote(resultId, t("int_mobile_started", appName), false);
      return;
    }
    const res = await MeshraniumConnect.send(payload);
    if (!res.ok)
      throw new Error(
        formatMeshraniumError(res.error) || t("int_err_transfer_failed"),
      );
    setResultNote(resultId, t("int_exported_to", appName), false);
  } catch (error) {
    console.error("Meshranium:", error);
    setResultNote(
      resultId,
      error?.message || t("int_err_transfer_failed"),
      true,
    );
  }
}

function syncIntegrationButtons() {
  document.querySelectorAll(".integration-action").forEach((b) => {
    b.disabled = !state.integrationsEnabled;
  });
}

async function initIntegrations() {
  const stored = await api.storage.local.get([
    "enableIntegrationsToggle",
    "swAction",
    "ssAction",
  ]);
  const hasPermission = await MeshraniumConnect.hasPermission();
  const isMobile = MeshraniumConnect.isMobileBrowser();
  state.integrationsEnabled =
    stored.enableIntegrationsToggle === undefined
      ? hasPermission
      : Boolean(stored.enableIntegrationsToggle && (hasPermission || isMobile));
  if (stored.enableIntegrationsToggle === undefined && hasPermission) {
    await api.storage.local.set({ enableIntegrationsToggle: true });
  }
  $("enableIntegrationsToggle").checked = state.integrationsEnabled;
  $("integrationsContent").classList.toggle(
    "section-content-disabled",
    !state.integrationsEnabled,
  );
  $("swActionSelect").value = stored.swAction || "export_moderation_report";
  $("ssActionSelect").value = stored.ssAction || "import_moderation_log";
  syncIntegrationButtons();

  $("enableIntegrationsToggle").addEventListener("change", async (event) => {
    const toggle = event.currentTarget;
    if (toggle.checked) {
      let granted = true;
      if (!MeshraniumConnect.isMobileBrowser())
        granted = await MeshraniumConnect.requestNativePermission();
      if (!granted) {
        toggle.checked = false;
        showToast(t("int_toast_native_denied"), "error");
      }
      state.integrationsEnabled = granted;
    } else {
      state.integrationsEnabled = false;
    }
    await api.storage.local.set({
      enableIntegrationsToggle: state.integrationsEnabled,
    });
    $("integrationsContent").classList.toggle(
      "section-content-disabled",
      !state.integrationsEnabled,
    );
    syncIntegrationButtons();
    await refreshMeshraniumStatus();
  });

  const toggleGroup = () => {
    const header = $("meshraniumGroupToggle");
    const open = !header.classList.contains("active");
    header.classList.toggle("active", open);
    header.setAttribute("aria-expanded", String(open));
    $("meshraniumDetails").classList.toggle("open", open);
  };
  $("meshraniumGroupToggle").addEventListener("click", toggleGroup);
  $("meshraniumGroupToggle").addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleGroup();
    }
  });
  $("swActionSelect").addEventListener("change", (e) =>
    api.storage.local.set({ swAction: e.currentTarget.value }),
  );
  $("ssActionSelect").addEventListener("change", (e) =>
    api.storage.local.set({ ssAction: e.currentTarget.value }),
  );
}

function initAccountPopover() {
  const btn = $("accountMenuBtn");
  const menu = $("accountDropdown");
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (e) => {
    if (!menu.hidden && !e.target.closest(".account-wrap")) {
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
    }
  });
  $("accountGoInstance").addEventListener("click", () => {
    menu.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    selectView("settings");
  });
}

function initEvents() {
  initAccountPopover();
  const brandHome = $("brandHome");
  if (brandHome) {
    brandHome.addEventListener("click", () => selectView("queue"));
    brandHome.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectView("queue");
      }
    });
  }
  document
    .querySelectorAll("[data-view]")
    .forEach((btn) =>
      btn.addEventListener("click", () => selectView(btn.dataset.view)),
    );
  document
    .querySelectorAll("[data-qtab]")
    .forEach((btn) =>
      btn.addEventListener("click", () => selectQueueTab(btn.dataset.qtab)),
    );

  $("queueCommunity").addEventListener("change", () => {
    resetQueuePaging();
    renderSidebarCommunities();
    loadActiveQueueTab();
  });
  $("queueKind").addEventListener("change", () => {
    resetQueuePaging();
    loadActiveQueueTab();
  });
  $("queueSort").addEventListener("change", () => {
    resetQueuePaging();
    loadActiveQueueTab();
  });
  $("queueModlogAction").addEventListener("change", () => {
    resetQueuePaging();
    loadActiveQueueTab();
  });
  $("queuePageSize").addEventListener("change", () => {
    resetQueuePaging();
    loadActiveQueueTab();
  });
  $("queueRefreshBtn").addEventListener("click", () => {
    state.manualQueueArmed = true;
    loadActiveQueueTab(true);
  });
  $("autoLoadOnOpenToggle").addEventListener("change", (e) => {
    state.settings.autoLoadOnOpen = Boolean(e.currentTarget.checked);
    persistSettings();
  });
  $("showMediaToggle").addEventListener("change", (e) => {
    state.settings.showMedia = Boolean(e.currentTarget.checked);
    persistSettings();
    state.queueLoaded = false;
  });
  $("mediaModalClose").addEventListener("click", closeMediaModal);
  $("mediaModalBackdrop").addEventListener("click", closeMediaModal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("mediaModal").hidden) closeMediaModal();
  });
  $("queuePrev").addEventListener("click", () => {
    const k = state.activeQueueTab;
    if (state.page[k] > 1) {
      state.page[k]--;
      loadActiveQueueTab();
    }
  });
  $("queueNext").addEventListener("click", () => {
    state.page[state.activeQueueTab]++;
    loadActiveQueueTab();
  });

  $("refreshCommunitiesButton").addEventListener("click", async () => {
    if (!state.session) return showToast(t("toast_login_first"), "warning");
    try {
      const account = Utils.extractAccount(
        state.apiVersion === "v4"
          ? await apiRequest("/account")
          : await apiRequest("/site"),
      );
      await loadCommunities(account);
      showToast(
        t("toast_communities_refreshed", state.communities.length),
        "success",
      );
    } catch (error) {
      showToast(safeError(error), "error");
    }
  });

  $("loginButton").addEventListener("click", login);
  $("probeInstanceButton").addEventListener("click", probeInstance);
  $("logoutButton").addEventListener("click", logout);
  $("refreshCaptchaButton").addEventListener("click", async () => {
    try {
      await loadLemmyCaptcha();
    } catch (e) {
      showToast(safeError(e), "error");
    }
  });
  $("openInstanceButton").addEventListener("click", () => {
    try {
      api.tabs.create({ url: Utils.normalizeInstance($("instanceUrl").value) });
    } catch (e) {
      showToast(safeError(e), "error");
    }
  });
  $("instancePreset").addEventListener("change", (e) => {
    if (e.currentTarget.value) {
      $("instanceUrl").value = e.currentTarget.value;
      state.settings.activeInstance = e.currentTarget.value;
      persistSettings();
      syncCustomInstanceButtons();
    } else {
      $("instanceUrl").focus();
      $("instanceUrl").select();
      syncCustomInstanceButtons();
    }
  });
  $("instanceUrl").addEventListener("input", syncCustomInstanceButtons);
  $("instanceUrl").addEventListener("change", () => {
    try {
      state.settings.activeInstance = Utils.normalizeInstance(
        $("instanceUrl").value,
      );
      persistSettings();
      renderInstancePreset();
    } catch {
      syncCustomInstanceButtons();
    }
  });
  $("saveCustomInstanceBtn").addEventListener("click", async () => {
    try {
      await saveCustomInstance(Utils.normalizeInstance($("instanceUrl").value));
    } catch (error) {
      showToast(safeError(error), "error");
    }
  });
  $("removeCustomInstanceBtn").addEventListener("click", async () => {
    try {
      await removeCustomInstance(
        Utils.normalizeInstance($("instanceUrl").value),
      );
    } catch (error) {
      showToast(safeError(error), "error");
    }
  });

  $("saveRulesetButton").addEventListener("click", saveRuleset);
  $("newRulesetButton").addEventListener("click", clearRulesetForm);
  $("exportRulesButton").addEventListener("click", exportRules);
  $("importRulesButton").addEventListener("click", () =>
    $("rulesFile").click(),
  );
  $("rulesFile").addEventListener("change", (e) =>
    importRules(e.target.files[0]),
  );

  $("historyPeriod").addEventListener("change", () => {
    state.historyPage = 1;
    renderHistory();
  });
  $("historyPageSize").addEventListener("change", () => {
    state.historyPage = 1;
    renderHistory();
  });
  $("historyPrev").addEventListener("click", () => {
    if (state.historyPage > 1) state.historyPage--;
    renderHistory();
  });
  $("historyNext").addEventListener("click", () => {
    state.historyPage++;
    renderHistory();
  });
  $("exportHistoryButton").addEventListener("click", exportHistory);

  $("swSendHistoryButton").addEventListener("click", () =>
    exportIntegrationData("SolidWriting", false),
  );
  $("ssSendHistoryButton").addEventListener("click", () =>
    exportIntegrationData("SolidSheets", false),
  );
  $("swSendMobileButton").addEventListener("click", () =>
    exportIntegrationData("SolidWriting", true),
  );
  $("ssSendMobileButton").addEventListener("click", () =>
    exportIntegrationData("SolidSheets", true),
  );
}

async function init() {
  applyDataI18n();
  initEvents();
  try {
    await restoreSession();
  } catch (error) {
    showToast(safeError(error), "error");
  }
  await initIntegrations();
  refreshMeshraniumStatus();
}

init();
