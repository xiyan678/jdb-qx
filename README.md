# JavDB VIP 解锁 · 圈X（Quantumult X）方案

## 分析结论（从 ipa 里扒出来的）

| 项 | 值 |
|---|---|
| App | JavDB（jdb_official 1.9.43） |
| Bundle | `com.javdb6.com` |
| 框架 | Flutter（`App.framework/App` 是 AOT 快照，14MB） |
| 网络库 | dio / dart:io |
| 生产域名 | `https://jdforrepam.com` |
| 测试域名 | `https://staging.letidi.com` |
| 接口前缀 | `/api/v1` `/api/v2` `/api/v3` `/api/v4` |
| 登录 | `POST /api/v1/sessions` |
| 用户资料 | `GET /api/v1/users`、`/api/v2/users/...` |
| 启动配置 | `GET /api/v1/startup` |
| 会员字段 | `is_vip`、`vip_expired_at`、`show_vip_banner` |
| 证书校验 | 无 pinning 迹象（未发现 badCertificate / sha256 硬编码） |

App 里跟会员有关的 UI 字符串：`Join VIP`、`LifeTime VIP`、`Member Privilege`、
`VIP service renewal`、`Invite friends to get VIP`、`UserVipLine`、`PromotionVipPage`，
解析方法有 `getIsVip / setIsVip / getVipExpiredTime / setVipExpiredTime`。

结论：**VIP 状态由服务端 user 对象下发，客户端只按 `is_vip` / `vip_expired_at` 判断**。
所以重写 `/api/` 响应即可。

## 文件

- `jdb_vip.js`   —— 响应体重写脚本
- `jdb_vip.conf` —— 圈X `[rewrite_local]` + `[mitm]` 片段
- `test.js`      —— 本地自测（已跑通 6 个用例）

## 部署步骤

1. 把 `jdb_vip.js` 扔到 GitHub 仓库根目录（public），拿 raw 链接；
   或扔 gist、jsdelivr、自己的 https 服务器。
2. 圈X → 配置文件，加入：

```
[rewrite_local]
^https?:\/\/jdforrepam\.com\/api\/ url script-response-body https://raw.githubusercontent.com/你的用户名/仓库/main/jdb_vip.js
^https?:\/\/staging\.letidi\.com\/api\/ url script-response-body https://raw.githubusercontent.com/你的用户名/仓库/main/jdb_vip.js

[mitm]
hostname = %APPEND% jdforrepam.com, *.jdforrepam.com, letidi.com, *.letidi.com
```

3. 圈X 设置 → 重写 打开；MITM → 生成证书 → 安装 → 到
   `设置 / 通用 / 关于本机 / 证书信任设置` 里把圈X的根证书**完全信任**。
4. 用 **VPN(TUN) 模式** 跑（Flutter 的 dart:io 不读系统 HTTP 代理，指向代理会漏）。
5. 杀掉 App 后台重进 → 我的页面应显示会员标识。

## 脚本干了三件事

1. 递归遍历 JSON（深度 10），白名单字段直接改写：
   - 布尔类 `is_vip / is_premium / show_vip_banner ...` → 保持原类型改成真值
     （原来是 `0` 就改 `1`，原来是 `false` 就改 `true`，防止 Dart `as bool` 强转崩）
   - 时间类 `vip_expired_at / mineExpiredAt ...` → 统一改到 `2099-12-31`
2. 兜底注入：凡是长得像 user 的对象（有 `user_id` / `username` / `email` / `nickname`），
   缺 `is_vip`、`vip_expired_at` 就给补上 —— 防止模型字段是必读。
3. 不是干净 JSON 时退回正则文本替换，保证不把响应搞坏。

## 没生效怎么查

1. 把 `jdb_vip.js` 里 `debug: false` 改成 `true`。
2. 圈X 日志里搜 `[JDB-VIP]`，看命中了哪些字段、注入了几个对象。
3. 圈X 的「HTTP 抓包」里看 `/api/v1/sessions` 和 `/api/v1/users` 的真实返回，
   如果字段名跟白名单不一样，把它加到 `TRUE_KEYS` 或 `DATE_KEYS` 里即可（脚本自动去 `_` 转小写）。
4. 返回 200 但 App 还提示非会员 → 说明该功能是**服务端按账号鉴权**（比如播放/下载直链），
   改包只能解锁客户端 UI 判定与次数限制，服务端签发的东西客户端造不出来。

## 本地自测

```
node test.js
```

6 个用例覆盖：登录返回、data.user 注入、数字型 is_vip、列表内字段、非 JSON 兜底、空 body。
