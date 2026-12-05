/*************************************************************
 * JavDB 会员(VIP)解锁  ·  Quantumult X 重写脚本
 * -----------------------------------------------------------
 * 目标 App : jdb_official 1.9.43  (Flutter / com.javdb6.com)
 * 目标域名 : https://jdforrepam.com   (正式)
 *            https://staging.letidi.com (测试)
 * 接口前缀 : /api/v1  /api/v2  /api/v3  /api/v4
 * 关键接口 : /api/v1/sessions     登录，返回 user 对象
 *            /api/v1/users        GET 当前用户资料
 *            /api/v2/users/...
 *            /api/v1/startup      启动配置
 * 关键字段 : is_vip  vip_expired_at  show_vip_banner
 * -----------------------------------------------------------
 * 原理: App 从 /api/ 响应里解析 user.is_vip / user.vip_expired_at
 *       来决定会员按钮、次数限制、随身听/下载等权益是否放行。
 *       脚本把这几个字段就地改写成「永久有效」，客户端 UI 即按会员处理。
 * 版本: v1.0
 *************************************************************/

const CFG = {
  farIso:   "2099-12-31T23:59:59+08:00",
  farSpace: "2099-12-31 23:59:59",
  farTs:    4102415999,          // 2099-12-31 23:59:59 (+08) 秒级
  maxDepth: 10,
  debug:    false,               // 想看命中字段就改 true，去 圈X 日志翻
};

/* ---------- 字段白名单（比对时去掉 _ - 并转小写）---------- */
const TRUE_KEYS = new Set([
  "isvip", "isvipuser", "isvipmember", "isvipforever", "isvipvip",
  "ispremium", "ismember", "vipflag", "showvipbanner", "vipenable",
  "vipenabled", "isviptoday", "vipvalid", "isvipaccount",
]);

const DATE_KEYS = new Set([
  "vipexpiredat", "vipexpireat", "vipexpiretime", "vipexpiredtime",
  "vipexpiredate", "vipstartat", "vipendat", "vipendtime",
  "mineexpiredat", "memberexpiredat", "memberexpireat",
  "vipdeadline", "vipduedate", "vipexpiredon", "subscribeduntil",
  "vipendedat", "vipenddate",
]);

const NUM_KEYS = new Set([
  "viplevel", "memberlevel", "viptype", "vippermission", "vippriority",
]);

const norm = (k) => String(k).toLowerCase().replace(/[_\-\s]/g, "");

/* ---------- 类型保持的赋值，避免 Dart fromJson 强转崩溃 ---------- */
function asBool(v) {
  if (typeof v === "number") return 1;
  if (typeof v === "string") return "1";
  return true;                       // boolean / null / undefined
}
function asDate(v) {
  if (typeof v === "number") return CFG.farTs;
  return CFG.farIso;                 // string / null
}
function asNum(v) {
  if (typeof v === "number") return Math.max(99, v | 0);
  return v;
}

/* ---------- 递归改写 ---------- */
let hits = [];

function walk(node, depth) {
  if (!node || typeof node !== "object" || depth > CFG.maxDepth) return;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) walk(node[i], depth + 1);
    return;
  }
  for (const k of Object.keys(node)) {
    const v = node[k];
    const nk = norm(k);

    if (TRUE_KEYS.has(nk)) {
      const nv = asBool(v);
      if (nv !== v) { node[k] = nv; hits.push(k + "=>" + JSON.stringify(nv)); }
      continue;
    }
    if (DATE_KEYS.has(nk)) {
      const nv = asDate(v);
      if (nv !== v) { node[k] = nv; hits.push(k + "=>" + JSON.stringify(nv)); }
      continue;
    }
    if (NUM_KEYS.has(nk) && typeof v === "number") {
      if (v < 9) { node[k] = asNum(v); hits.push(k + "=>" + node[k]); }
      continue;
    }
    walk(v, depth + 1);
  }
}

/* ---------- 兜底：给用户对象补字段（App 模型会读这两个 key）---------- */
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

  for (const u of cands) {
    const isUserLike = ("user_id" in u) || ("id" in u && ("username" in u || "email" in u)) ||
                       ("username" in u) || ("email" in u) || ("is_vip" in u) ||
                       ("vip_expired_at" in u) || ("nickname" in u);
    if (!isUserLike) continue;
    if (!("is_vip" in u)) u.is_vip = true;
    if (!("vip_expired_at" in u)) u.vip_expired_at = CFG.farIso;
  }
  return cands.length;
}

/* ---------- 纯文本兜底（响应不是干净 JSON 时）---------- */
function rawFix(text) {
  let t = text;

  // 布尔/数字型 VIP 标记
  t = t.replace(
    /("(?:is_vip|is_vip_user|is_vip_member|isvip|is_vip_forever|is_premium|is_member|vip_flag|show_vip_banner|vip_enable|vip_enabled)"\s*:\s*)([^,}\]\s]+)/gi,
    (m, p1, val) => {
      if (val === "true" || val === "1") return m;
      if (/^-?\d+(\.\d+)?$/.test(val)) return p1 + "1";
      if (val === "false" || val === "null") return p1 + "true";
      return p1 + '"1"';
    }
  );

  // 到期时间
  t = t.replace(
    /("(?:vip_expired_at|vip_expire_at|vip_expired_time|vip_expire_time|vip_expired_date|mineExpiredAt|member_expired_at|member_expire_at|expired_at|expire_at|vip_end_at|vip_deadline)"\s*:\s*)(null|"[^"]*"|-?\d+(?:\.\d+)?)/gi,
    (m, p1, val) => {
      if (/^-?\d+(\.\d+)?$/.test(val)) return p1 + CFG.farTs;
      return p1 + '"' + CFG.farIso + '"';
    }
  );

  // 没带这俩字段的 user 对象，直接塞进去
  t = t.replace(/("is_vip_user"\s*:\s*)/gi, "$1");
  return t;
}

/* ---------------------------- 主流程 ---------------------------- */
(function () {
  const body = (typeof $response !== "undefined" && $response && $response.body) ? $response.body : null;

  if (body === null || body === undefined || body === "") {
    $done({});
    return;
  }

  const url = (typeof $request !== "undefined" && $request && $request.url) ? $request.url : "";

  // 只处理 API 响应，图片/静态资源直接放过
  if (!/\/api\//.test(url)) { $done({}); return; }

  let out = null;

  try {
    const obj = JSON.parse(body);
    walk(obj, 0);
    const n = injectUser(obj);
    out = JSON.stringify(obj);
    if (CFG.debug) console.log("[JDB-VIP] " + url + " inject=" + n + " hits=" + hits.slice(0, 20).join(","));
  } catch (e) {
    out = rawFix(body);
    if (CFG.debug) console.log("[JDB-VIP] raw-fallback " + url + " err=" + e);
  }

  $done({ body: out });
})();
