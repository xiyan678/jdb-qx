/*************************************************************
 * JavDB 会员(VIP) + 播放 解锁 · Quantumult X   v4
 * 带心跳：只要 App 有一丁点流量经过，1 分钟内必弹一次通知
 *************************************************************/

const CFG = {
  farIso: "2099-12-31T23:59:59+08:00",
  farTs: 4102415999,
  maxDepth: 10,
  notify: true,
  brute: true,
  debug: true,
};

const TRUE_KEYS = new Set([
  "isvip","isvipuser","isvipmember","isvipforever","isvipvip","isviptoday",
  "ispremium","ismember","vipflag","showvipbanner","vipenable","vipenabled",
  "vipvalid","isvipaccount","canplay","canplayfull","canplayhd","canplay4k",
  "canwatch","candownload","canview","canviewfull","hasprivilege","isenjoy",
  "needvip","isneedvip","paywall","islocked","locked",
]);
const DATE_KEYS = new Set([
  "vipexpiredat","vipexpireat","vipexpiretime","vipexpiredtime","vipexpiredate",
  "vipendat","vipendtime","mineexpiredat","memberexpiredat","memberexpireat",
  "vipdeadline","vipduedate","vipexpiredon","subscribeduntil","paywalluntil",
]);
const NUM_KEYS = new Set([
  "viplevel","memberlevel","viptype","vippermission","vippriority",
  "tickets","ticket","balance","quota","remain","remaining","leftcount",
  "freecount","viewcount","playcount","coins","credits","points",
]);

const norm = (k) => String(k).toLowerCase().replace(/[_\-\s]/g, "");
const asBool = (v) => typeof v === "number" ? 1 : (typeof v === "string" ? "1" : true);
const asDate = (v) => typeof v === "number" ? CFG.farTs : CFG.farIso;

let hits = [];
function walk(node, depth) {
  if (!node || typeof node !== "object" || depth > CFG.maxDepth) return;
  if (Array.isArray(node)) { for (let i = 0; i < node.length; i++) walk(node[i], depth + 1); return; }
  for (const k of Object.keys(node)) {
    const v = node[k], nk = norm(k);
    // needvip / islocked 这类"要求会员"的开关要反过来关掉
    if (nk === "needvip" || nk === "isneedvip" || nk === "paywall" || nk === "islocked" || nk === "locked") {
      const nv = (typeof v === "number") ? 0 : (typeof v === "string" ? "0" : false);
      if (nv !== v) { node[k] = nv; hits.push(k + "=0"); }
      continue;
    }
    if (TRUE_KEYS.has(nk)) {
      const nv = asBool(v);
      if (nv !== v) { node[k] = nv; hits.push(k + "=1"); }
      continue;
    }
    if (DATE_KEYS.has(nk)) {
      const nv = asDate(v);
      if (nv !== v) { node[k] = nv; hits.push(k + "=2099"); }
      continue;
    }
    if (CFG.brute && NUM_KEYS.has(nk) && typeof v === "number" && v < 100) {
      node[k] = 999999; hits.push(k + "=999999"); continue;
    }
    walk(v, depth + 1);
  }
}

function injectUser(root) {
  const cands = [];
  const push = (o) => { if (o && typeof o === "object" && !Array.isArray(o)) cands.push(o); };
  push(root);
  if (root && typeof root === "object") {
    push(root.user); push(root.data); push(root.payload); push(root.result);
    if (root.data && typeof root.data === "object") {
      push(root.data.user); push(root.data.profile); push(root.data.account);
    }
    if (root.result && typeof root.result === "object") push(root.result.user);
  }
  let n = 0;
  for (const u of cands) {
    const like = ("user_id" in u) || ("id" in u && ("username" in u || "email" in u)) ||
                 ("username" in u) || ("email" in u) || ("is_vip" in u) ||
                 ("vip_expired_at" in u) || ("nickname" in u);
    if (!like) continue;
    if (!("is_vip" in u)) u.is_vip = true;
    if (!("vip_expired_at" in u)) u.vip_expired_at = CFG.farIso;
    n++;
  }
  return n;
}

function rawFix(t) {
  t = t.replace(/("(?:need_vip|is_need_vip|paywall|is_locked|locked)"\s*:\s*)(true|1)/gi, (m,p1)=> p1 + "false");
  t = t.replace(
    /("(?:is_vip|is_vip_user|is_vip_member|isvip|is_vip_forever|is_premium|is_member|vip_flag|show_vip_banner|vip_enable|vip_enabled|can_play|can_watch|can_download|can_view)"\s*:\s*)([^,}\]\s]+)/gi,
    (m, p1, val) => (val === "true" || val === "1") ? m
      : (/^-?\d+(\.\d+)?$/.test(val) ? p1 + "1" : p1 + "true"));
  t = t.replace(
    /("(?:vip_expired_at|vip_expire_at|vip_end_at|mineExpiredAt|member_expired_at|expired_at)"\s*:\s*)(null|"[^"]*"|-?\d+(?:\.\d+)?)/gi,
    (m, p1, val) => /^-?\d+(\.\d+)?$/.test(val) ? p1 + CFG.farTs : p1 + '"' + CFG.farIso + '"');
  return t;
}

(function () {
  const url = (typeof $request !== "undefined" && $request && $request.url) ? $request.url : "";
  const body = (typeof $response !== "undefined" && $response && $response.body) ? $response.body : null;

  if (!/jdforrepam\.com|letidi\.com/i.test(url)) { $done({}); return; }
  if (body === null || body === undefined || body === "") { $done({}); return; }

  // ---- 心跳：60 秒内只弹一次，证明拦截链路通了 ----
  if (CFG.notify) {
    try {
      const last = parseInt($persistentStore.read("jdb_hb") || "0", 10);
      if (Date.now() - last > 60000) {
        $persistentStore.write(String(Date.now()), "jdb_hb");
        $notify("JDB ✔ 拦截已生效", "MITM + 脚本都在跑",
                url.replace(/^https?:\/\//, "").slice(0, 60));
      }
    } catch (e) {}
  }

  // 非 API（图片等）不动内容
  if (!/\/api\//.test(url)) { $done({}); return; }

  let out = null;
  try {
    const obj = JSON.parse(body);
    walk(obj, 0);
    const n = injectUser(obj);
    out = JSON.stringify(obj);
    if (CFG.debug) console.log("[JDB4] " + url + " inj=" + n + " hits=" + hits.slice(0, 12).join(","));
  } catch (e) {
    out = rawFix(body);
    if (CFG.debug) console.log("[JDB4] raw " + url + " " + e);
  }

  if (CFG.notify && /movie|play|video|stream|m3u8|download|preview|ticket|wallet|plan/i.test(url)) {
    try {
      $notify("JDB 播放相关", url.replace(/^https?:\/\//, "").slice(0, 60),
              String(out || body).replace(/\s+/g, " ").slice(0, 180));
    } catch (e) {}
  }

  $done({ body: out });
})();
