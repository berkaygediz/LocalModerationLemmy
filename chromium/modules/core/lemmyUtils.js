((globalScope) => {
  function normalizeInstance(raw) {
    let value = String(raw ?? "").trim();
    if (!value) throw new Error("Enter an instance address.");
    if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
    const url = new URL(value);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/"
    ) {
      throw new Error(
        "Instance address must use http(s)://domain format only.",
      );
    }
    return url.origin;
  }

  function detectChallenge(status, text) {
    const lower = String(text || "").toLowerCase();
    const namedChallenge =
      /anubis|cloudflare|verify you are human|challenge-platform|just a moment|checking your browser/.test(
        lower,
      );
    const htmlCaptchaWall =
      /captcha/.test(lower) &&
      /<html|challenge|verify you are human/.test(lower);
    const serviceChallenge =
      status === 503 && /<html|challenge|verify/.test(lower);
    return namedChallenge || htmlCaptchaWall || serviceChallenge;
  }

  function formatApiError(status, text) {
    if (detectChallenge(status, text)) {
      return "Instance stopped the API request at a CAPTCHA/Anubis/Cloudflare check. Open the instance in a normal tab, complete verification, and try again.";
    }
    try {
      const data = JSON.parse(text);
      if (/captcha/i.test(data.error || ""))
        return `Lemmy CAPTCHA verification required (${data.error}).`;
      if (data.error) return `Lemmy API: ${data.error}`;
    } catch {}
    return `Instance returned HTTP ${status}.`;
  }

  function extractAccount(response) {
    return (
      response?.my_user ||
      response?.account ||
      response?.my_account ||
      response ||
      {}
    );
  }

  function accountModerates(account) {
    const source =
      account?.moderates ||
      account?.my_user?.moderates ||
      account?.account?.moderates ||
      [];
    return (Array.isArray(source) ? source : [])
      .map(
        (entry) =>
          entry.community ||
          entry.community_view?.community ||
          entry.community_moderator_view?.community ||
          entry,
      )
      .filter((community) => community?.id);
  }

  function isAdmin(account) {
    return Boolean(
      account?.is_admin ||
      account?.local_user_view?.local_user?.admin ||
      account?.my_user?.local_user_view?.local_user?.admin ||
      account?.account?.local_user_view?.local_user?.admin,
    );
  }

  function reportObject(view) {
    return view?.post_report || view?.comment_report || view?.report || view;
  }

  function hostnameFromUrl(rawUrl) {
    if (!rawUrl) return "";
    try {
      return new URL(rawUrl).hostname;
    } catch {
      return "";
    }
  }

  function formatFullHandle(person, fallbackInstance = "") {
    if (!person) return "";
    const name = typeof person === "string" ? person : person.name;
    if (!name) return "";
    if (name.includes("@")) return name.startsWith("@") ? name : `@${name}`;
    const host =
      hostnameFromUrl(typeof person === "object" ? person.actor_id : "") ||
      hostnameFromUrl(fallbackInstance);
    return host ? `@${name}@${host}` : `@${name}`;
  }

  function buildEntityUrl(entity, fallbackInstance = "", kind = "u") {
    if (!entity) return "";
    if (typeof entity === "object" && entity.actor_id) return entity.actor_id;
    const name = typeof entity === "string" ? entity : entity.name;
    if (!name || !fallbackInstance) return "";
    try {
      const origin = new URL(fallbackInstance).origin;
      return `${origin}/${kind}/${encodeURIComponent(name)}`;
    } catch {
      return "";
    }
  }

  function formatCommunityHandle(community, fallbackInstance = "") {
    if (!community) return "";
    const name = typeof community === "string" ? community : community.name;
    if (!name) return "";
    const host =
      hostnameFromUrl(
        typeof community === "object" ? community.actor_id : "",
      ) || hostnameFromUrl(fallbackInstance);
    return host ? `c/${name}@${host}` : `c/${name}`;
  }

  function extractStats(view, item = {}) {
    const counts =
      view?.counts ||
      item?.counts ||
      view?.post_actions ||
      view?.comment_actions ||
      {};
    const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return {
      score: num(counts.score ?? item?.score),
      upvotes: num(counts.upvotes ?? item?.upvotes),
      downvotes: num(counts.downvotes ?? item?.downvotes),
      comments: num(
        counts.comments ??
          counts.child_count ??
          item?.comments ??
          item?.child_count,
      ),
    };
  }

  function isVideoUrl(url) {
    return /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(String(url || ""));
  }

  function isLikelyMediaUrl(url) {
    const s = String(url || "");
    if (!/^https?:\/\//i.test(s)) return false;
    return (
      /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|m4v)(\?.*)?$/i.test(s) ||
      /\/pictrs\/image\//i.test(s)
    );
  }

  function extractMediaUrls(item = {}, view = {}) {
    const seen = new Set();
    const out = [];
    const push = (raw) => {
      if (!raw || typeof raw !== "string") return;
      const trimmed = raw.trim();
      if (!/^https?:\/\//i.test(trimmed) || seen.has(trimmed)) return;
      seen.add(trimmed);
      out.push({ url: trimmed, kind: isVideoUrl(trimmed) ? "video" : "image" });
    };
    const post = view?.post || item;
    if (isLikelyMediaUrl(post?.url)) push(post.url);
    if (post?.thumbnail_url && /^https?:\/\//i.test(post.thumbnail_url))
      push(post.thumbnail_url);
    if (isLikelyMediaUrl(item?.url)) push(item.url);
    if (item?.thumbnail_url && /^https?:\/\//i.test(item.thumbnail_url))
      push(item.thumbnail_url);
    const text = `${item?.body || ""}\n${item?.content || ""}`;
    for (const match of text.matchAll(
      /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/gi,
    )) {
      push(match[1]);
    }
    return out;
  }

  function reportContent(view, type) {
    const report = reportObject(view);
    const itemView =
      type === "post"
        ? view.post || view.post_view || report.post
        : view.comment || view.comment_view || report.comment;
    const item = itemView?.[type] || itemView || {};
    const community = view.community || itemView?.community || {};
    const creator = view[`${type}_creator`] || itemView?.creator || {};
    return {
      report,
      item,
      itemView,
      community,
      creator,
      reason: report.reason || report.original_post?.name || "No report reason",
      title: type === "post" ? item.name || "Post" : "Comment",
      body: type === "post" ? item.body || "" : item.content || "",
      id: item.id || report[`${type}_id`],
      url: item.ap_id || item.url,
      stats: extractStats(view, item),
      media: extractMediaUrls(item),
    };
  }

  function contentView(view, kind) {
    const item = (kind === "posts" ? view?.post : view?.comment) || view;
    return {
      item,
      creator: view?.creator || view?.creator_person || {},
      community: view?.community || {},
      text:
        kind === "posts"
          ? `${item?.name || ""}${item?.body ? `\n${item.body}` : ""}`
          : item?.content || "",
      url: item?.ap_id || item?.url,
      stats: extractStats(view, item),
      media: extractMediaUrls(item),
    };
  }

  const MODLOG_LABELS = {
    mod_remove_post: "Remove Post",
    mod_lock_post: "Lock Post",
    mod_feature_post: "Feature Post",
    mod_remove_comment: "Remove Comment",
    mod_ban_from_community: "Community Ban",
    mod_add_community: "Moderator Added",
    added_to_community: "Moderator Added",
    mod_transfer_community: "Transfer Community",
    transferred_communities: "Transfer Community",
    mod_hide_community: "Hide Community",
    mod_remove_community: "Remove Community",
    mod_ban: "Site Ban",
  };

  function modlogLabel(kind, legacyKind) {
    if (MODLOG_LABELS[kind]) return MODLOG_LABELS[kind];
    if (legacyKind)
      return legacyKind
        .replace(/^Mod/, "")
        .replace(/([A-Z])/g, " $1")
        .trim();
    return String(kind || "action").replaceAll("_", " ");
  }

  function modlogState(kind, action, legacyKind) {
    const active =
      typeof action.is_revert === "boolean" ? !action.is_revert : undefined;
    const removed =
      action.removed ??
      ([
        "mod_remove_post",
        "mod_remove_comment",
        "admin_remove_community",
      ].includes(kind)
        ? active
        : undefined);
    const locked =
      action.locked ??
      (["mod_lock_post", "mod_lock_comment"].includes(kind)
        ? active
        : undefined);
    const banned =
      action.banned ??
      action.ban ??
      (["mod_ban_from_community", "admin_ban"].includes(kind)
        ? active
        : undefined);
    let label = modlogLabel(kind, legacyKind);
    const t = globalScope.LocalModI18n?.t;
    if (locked === false) label = t?.("modlog_state_unlocked") || "Unlocked";
    else if (banned === false)
      label = t?.("modlog_state_unbanned") || "Unbanned";
    else if (removed === false && kind !== "mod_add_community")
      label = t?.("modlog_state_restored") || "Restored";
    return { label, removed, locked, banned };
  }

  function extractModlogRows(data) {
    if (Array.isArray(data?.items)) {
      return data.items.map((item) => {
        const modlog = item.modlog || item;
        const kind = modlog.kind || item.kind || "unknown";
        const targetPost = item.target_post || {};
        const targetComment = item.target_comment || {};
        const targetCommunity = item.target_community || item.community || {};
        const targetPerson =
          item.target_person || item.banned_person || item.mod_person || {};
        const target = targetComment.ap_id
          ? targetComment
          : targetPost.ap_id
            ? targetPost
            : targetCommunity.ap_id
              ? targetCommunity
              : targetPerson;
        const moderator = item.moderator || {};
        return {
          kind,
          ...modlogState(kind, modlog),
          moderator: moderator.name || "",
          moderatorActorId: moderator.actor_id || "",
          community: targetCommunity.name || "",
          communityActorId: targetCommunity.actor_id || "",
          targetUser: targetPerson.name || "",
          targetUserActorId: targetPerson.actor_id || "",
          targetTitle: targetPost.name || "",
          targetBody: targetComment.content || targetPost.body || "",
          reason: modlog.reason || item.reason || "",
          expires: modlog.expires || modlog.expires_at || "",
          date: modlog.published_at || item.published_at || "",
          url: target.ap_id || "",
        };
      });
    }
    const groups = {
      removed_posts: "mod_remove_post",
      locked_posts: "mod_lock_post",
      featured_posts: "mod_feature_post",
      removed_comments: "mod_remove_comment",
      banned_from_community: "mod_ban_from_community",
      added_to_community: "mod_add_community",
      transferred_to_community: "mod_transfer_community",
      transferred_communities: "mod_transfer_community",
      hidden_communities: "mod_hide_community",
      removed_communities: "mod_remove_community",
      banned: "mod_ban",
      mod_remove_post: "mod_remove_post",
      mod_lock_post: "mod_lock_post",
      mod_remove_comment: "mod_remove_comment",
      mod_ban_from_community: "mod_ban_from_community",
    };
    const rows = [];
    for (const [key, kind] of Object.entries(groups)) {
      const legacyKind = kind.replace(/(?:^|_)([a-z])/g, (_, c) =>
        c.toUpperCase(),
      );
      for (const item of data?.[key] || []) {
        const view = item[kind] || item[key] || item.modlog || item;
        const mod =
          item.moderator ||
          item.admin ||
          view.moderator ||
          view.moderator_person ||
          {};
        const targetPost = item.target_post || item.post || view.post || {};
        const targetComment =
          item.target_comment || item.comment || view.comment || {};
        const targetCommunity =
          item.target_community || item.community || view.community || {};
        const targetPerson =
          item.target_person ||
          item.banned_person ||
          item.modded_person ||
          item.commenter ||
          item.mod_person ||
          view.banned_person ||
          view.mod_person ||
          {};
        const url =
          kind === "mod_remove_comment"
            ? targetComment.ap_id
            : targetPost.ap_id ||
              targetPerson.actor_id ||
              targetCommunity.actor_id ||
              targetCommunity.ap_id;
        rows.push({
          kind,
          legacyKind,
          ...modlogState(kind, view, legacyKind),
          moderator: mod.name || "",
          moderatorActorId: mod.actor_id || "",
          community: targetCommunity.name || "",
          communityActorId: targetCommunity.actor_id || "",
          targetUser: targetPerson.name || "",
          targetUserActorId: targetPerson.actor_id || "",
          targetTitle: targetPost.name || "",
          targetBody: targetComment.content || targetPost.body || "",
          reason: view.reason || "",
          expires: view.expires || view.expires_at || "",
          date:
            view.published_at ||
            view.when_ ||
            view.when ||
            view.published ||
            "",
          url: url || "",
        });
      }
    }
    return rows.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  }

  function mergeModlogRows(rowLists) {
    const seen = new Set();
    const merged = [];
    for (const list of rowLists || []) {
      for (const row of list || []) {
        const sig = `${row.kind}|${row.moderator || ""}|${row.community || ""}|${row.reason || ""}|${row.date || ""}|${row.url || ""}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        merged.push(row);
      }
    }
    return merged.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  }

  function matchTerms(text, terms) {
    const lower = String(text || "").toLocaleLowerCase();
    return (Array.isArray(terms) ? terms : []).filter((term) => {
      const normalized = String(term || "").trim();
      return (
        normalized.length > 0 && lower.includes(normalized.toLocaleLowerCase())
      );
    });
  }

  function toReportEntries(items, fallbackCommunity = "") {
    return (Array.isArray(items) ? items : []).map((item) => {
      const target =
        item.targetUser ||
        item.creator ||
        item.target ||
        item.targetTitle ||
        item.title ||
        "";
      const moderator = item.moderator || "";
      return {
        target: String(target || (moderator ? "" : "content")),
        action: String(
          item.actionLabel ||
            item.label ||
            item.action ||
            item.kind ||
            "review",
        ),
        reason: String(item.reason || item.text || ""),
        community: String(item.community || fallbackCommunity || ""),
        moderator: String(moderator),
        timestamp: String(item.date || item.timestamp || item.createdAt || ""),
      };
    });
  }

  function csvCell(value) {
    return `"${String(value ?? "").replaceAll('"', '""')}"`;
  }

  function buildSolidWritingPayload({
    instance = "",
    community = "",
    action = "export_moderation_report",
    items = [],
    singleItem = null,
  }) {
    const resolvedItems = singleItem ? [singleItem] : items;
    if (action === "export_moderation_report") {
      const entries = toReportEntries(resolvedItems, community);
      const title = community
        ? `Lemmy Moderation Report — c/${community}`
        : `Lemmy Moderation Report (${instance || "LocalModeration"})`;
      return {
        app: "solidwriting",
        action: "export_moderation_report",
        source: {
          type: "json",
          title,
          instance,
          community,
          entries,
        },
        options: { instance, community },
      };
    }
    const item = singleItem || resolvedItems[0] || {};
    const title = item.title || "Lemmy Moderation Report";
    const lines =
      resolvedItems.length > 1
        ? resolvedItems.map(
            (e) =>
              `[${e.actionLabel || e.label || e.action || "item"}] c/${e.community || community || "-"} · ${e.creator || e.moderator || "-"}: ${e.reason || e.text || ""}`,
          )
        : [
            title,
            "",
            item.text || item.reason || "",
            "",
            `Community: ${item.community || community || "-"}`,
            `Author: ${item.creator || item.moderator || "-"}`,
            `Instance: ${instance || item.instanceUrl || "-"}`,
            item.url || "",
          ].filter((line, idx) => idx < 7 || line);
    return {
      app: "solidwriting",
      action,
      source: { type: "text", title, content: lines.join("\n") },
      options: { instance, community: item.community || community || "" },
    };
  }

  function buildSolidSheetsPayload({
    instance = "",
    community = "",
    action = "import_moderation_log",
    items = [],
    singleItem = null,
  }) {
    const resolvedItems = singleItem ? [singleItem] : items;
    const entries = toReportEntries(resolvedItems, community);
    if (action === "import_moderation_log") {
      return {
        app: "solidsheets",
        action: "import_moderation_log",
        source: {
          type: "json",
          title: community
            ? `Lemmy Mod Log — c/${community}`
            : "Lemmy Moderation Log",
          instance,
          community,
          entries,
        },
        options: { instance, community },
      };
    }
    const headers = [
      "Target",
      "Action",
      "Moderator",
      "Reason",
      "Community",
      "Timestamp",
    ];
    const rows = entries.map((e) => [
      e.target,
      e.action,
      e.moderator,
      e.reason,
      e.community,
      e.timestamp,
    ]);
    const csv = [
      headers.map(csvCell).join(","),
      ...rows.map((r) => r.map(csvCell).join(",")),
    ].join("\n");
    return {
      app: "solidsheets",
      action: "import_table",
      source: {
        type: "table",
        title: community
          ? `Lemmy Table — c/${community}`
          : "Lemmy Moderation Export",
        table: { headers, rows },
        content: csv,
      },
      options: { instance, community },
    };
  }

  function formatRelativeTime(dateInput, nowMs = Date.now()) {
    if (!dateInput) return "";
    const ts = new Date(dateInput).getTime();
    if (!Number.isFinite(ts)) return "";
    const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
    if (diffSec < 60) return "Just now";
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay}d`;
    return new Date(ts).toLocaleDateString();
  }

  function normalizeQueueReport(view, type) {
    const info = reportContent(view, type);
    const reporterPerson = view?.creator || view?.creator_person || {};
    return {
      id: info.id || "",
      reportId: info.report?.id || "",
      type,
      title: info.title,
      body: info.body,
      community: info.community?.name || "",
      communityActorId: info.community?.actor_id || "",
      creator: info.creator?.name || "",
      creatorActorId: info.creator?.actor_id || "",
      reporter: reporterPerson?.name || "",
      reporterActorId: reporterPerson?.actor_id || "",
      reason: info.reason,
      url: info.url || "",
      stats: info.stats,
      media: info.media,
      createdAt:
        info.report?.published ||
        info.report?.published_at ||
        info.item?.published ||
        info.item?.published_at ||
        "",
    };
  }

  const exported = {
    normalizeInstance,
    detectChallenge,
    formatApiError,
    extractAccount,
    accountModerates,
    isAdmin,
    formatFullHandle,
    buildEntityUrl,
    formatCommunityHandle,
    extractStats,
    extractMediaUrls,
    reportObject,
    reportContent,
    contentView,
    extractModlogRows,
    mergeModlogRows,
    matchTerms,
    formatRelativeTime,
    normalizeQueueReport,
    toReportEntries,
    buildSolidWritingPayload,
    buildSolidSheetsPayload,
  };

  globalScope.LemmyUtils = exported;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})(globalThis);
