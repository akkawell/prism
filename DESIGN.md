# Prism — 全端个人书签系统产品方案与技术架构设计文档

> **线上域名**：`https://prism.photon.fun`（Cloudflare Worker `prism` · D1 `prism` · R2 `prism`）  
> **核心目标**：随手秒存 · 永不失效 · 本地毫秒级检索 · GitHub 链接一等公民 · Cloudflare 零成本托管  
> **终端范围**：iOS / Android / macOS 原生体验 App（Flutter）+ 轻量 Web 管理台（暂不开发浏览器插件）  
> **账号体系**：Google Sign-In + Sign in with Apple（支持多用户隔离与双平台账号绑定）

---

# 第一部分：产品方案（Product Proposal）

## 1. 产品定位与核心原则

大多数书签工具最终吃灰，原因只有三个：**存的时候步骤太繁琐、建了文件夹却搜不出来、半年后点开原网页已经 404**；对于开发者而言，还多了一个痛点：**存下来的 GitHub 链接和普通网页混在一起，看不到 Star、语言、是否已停更，也搜不到 README 里的用法**。

本产品围绕四条核心原则设计：

1. **2 秒无感收藏（Capture First）**：在手机任何 App 点系统分享即可落库，绝不打断当前阅读；抓标题、抓封面、抽正文、拉 README 全部由云端异步完成。
2. **轻整理、重检索（Search over Folders）**：弱化深层嵌套文件夹，采用「智能视图 + 一级合集 + 多标签 + 全文检索」，搜标题、域名、备注、甚至正文与 README 内容都能毫秒级命中。
3. **防失效离线阅读（Link-Rot Proof）**：自动提取干净的网页正文（或 GitHub 原始 `README.md`）存入 Cloudflare R2，原网页删稿或 404 时仍可离线纯净阅读。
4. **开发者链接一等公民（GitHub First-Class Support）**：自动识别 GitHub 仓库、代码行号链接、Issue/PR、Gist，提供专属卡片样式、按语言/Star 筛选、README 离线高亮阅读及历史 Stars 一键导入。

---

## 2. 终端形态与交互闭环（暂不开发浏览器插件）

本期聚焦核心三端，砍掉维护成本较高的独立浏览器插件工程；电脑端通过 macOS 原生 App、Web 管理台以及一行零维护的 Bookmarklet 覆盖快速收藏场景。

| 终端 | 核心定位 | 关键交互设计 |
| :--- | :--- | :--- |
| **移动端 App**<br>（iOS / Android — Flutter + 原生分享扩展） | **随手收集 + 碎片阅读 + 随时检索** | 1. **系统分享面板（Share Sheet）**：在微信、小红书、Safari、知乎、X、GitHub App 点系统「分享」→ 弹出原生底部半屏卡片，**自动从混合分享口令提取干净 URL 并默认落库**，可顺手点选高频标签或补一句批注。<br>2. **剪贴板感知**：复制链接后打开 App，底部轻提示「检测到新链接，一键收藏」（若已收藏则提示「已于 X 天前收藏」并支持直达修改）。<br>3. **内置纯净离线阅读器**：支持「原网页」与「离线快照」一键切换；普通文章走纯净阅读排版，GitHub 仓库走原生 Markdown + 代码语法高亮渲染（支持字号与暗黑模式）。 |
| **macOS 桌面端**<br>（Flutter 同源构建） | **大屏检索 + README / 代码查阅** | 1. 同源编译 macOS 应用，接入 **macOS 系统级分享菜单**。<br>2. 支持快捷键 `Cmd+K` 全局搜索、多栏浏览（左侧智能视图与标签栏 + 中间列表 + 右侧离线阅读/仓库信息面板）。 |
| **Web 网页管理台**<br>（Cloudflare Workers Static Assets 同域托管） | **免装插件管理 + 批量整理 + 导入导出** | 1. 电脑浏览器打开域名即可使用，支持列表/卡片视图切换、批量改标签与移动合集。<br>2. 支持标准 Netscape HTML 书签导入导出、GitHub Stars 导入、已登录设备管理。<br>3. **零维护桌面快存过渡方案 — Bookmarklet（书签栏小工具）**：提供一段一行 JS 书签，拖到 Chrome/Arc/Safari 书签栏，浏览网页或 GitHub 时点一下即呼出轻量弹窗一键收藏当前 URL 与选中文本。 |

---

## 3. 信息架构与视图设计

### 3.1 默认智能视图
- **`稍后读 (Unread)`**：新收藏默认进入，读完左滑归档，避免收藏夹沦为只存不看的垃圾场。
- **`全部书签 (All)`**：按收藏时间倒序的统一时间轴。
- **`星标常用 (Starred)`**：高频查阅的文档、工具与核心参考页置顶。
- **`GitHub 开源库 (GitHub)`**：自动聚合所有 `github.com` 与 `gist.github.com` 链接的专属视图，支持专属仓库卡片、编程语言过滤与 Star/活跃度排序。
- **`待整理 (Untagged)`**：集中清理尚未打标签或归类合集的条目。

### 3.2 分类维度
采用扁平易检索的三件套：**一级合集（Collection，如 `技术` / `AI` / `设计` / `生活`） + 多标签（Tags，如 `#cloudflare` `#flutter`） + 个人批注（Note）**。

---

## 4. GitHub 链接专属产品体验（重点）

### 4.1 痛点
普通书签工具抓取 GitHub 网页时存在三大硬伤：
1. 只能拿到死板的网页标题和千篇一律的社交预览图，看不到 **Star 数、主语言、协议、是否已停更归档（Archived）**；
2. 通用网页正文提取算法会把 GitHub 页面顶栏、目录树、Footer 全部抽进快照，阅读体验极差；
3. 代码文件行号链接（如 `#L10-L25`）常被普通 URL 清洗逻辑直接剥离，导致精准定位丢失。

### 4.2 五大专属能力
1. **细分 URL 形态智能识别**
   - **`github_repo`（仓库主页，如 `github.com/owner/repo`）**：展示专属仓库卡片——`owner/repo`、主语言色点、实时 `★ Stars`、开源协议 `License`、最近推送时间 `pushed_at`；若仓库已归档，醒目标注 **`Archived`** 徽章。
   - **`github_code`（具体代码文件与行号高亮，如 `.../blob/main/src/a.ts#L10-L25`）**：**精确保留 `#L10-L25` 行号锚点不被清洗**，卡片直接预览对应行的高亮代码片段及文件路径。
   - **`github_issue` / `github_pr`（Issue / PR / Discussion）**：展示状态徽章（`Open` / `Closed` / `Merged`）、编号 `#123` 与一楼核心问题描述。
   - **`github_gist`（Gist 代码片段）**：展示 Gist 文件列表与代码片段预览。
2. **GitHub Topics 自动映射与检索**
   - 仓库自带的 GitHub Topics（如 `cloudflare-workers`、`rust`、`llm`）自动存入元数据并纳入全文检索，详情页支持一键采纳为个人标签（不强行污染你的标签字典）。
3. **离线快照直存干净 `README.md`**
   - 跳过杂乱 HTML 抓取，直接通过 GitHub API 拉取原始 `README.md` 存入 Cloudflare R2。
   - App 内用原生 Markdown（代码高亮、表格、目录、相对路径图片自动补全）离线阅读。
   - README 纯文本同步写入 **FTS5 全文索引**——忘了仓库叫什么名字时，搜 README 里的某条安装命令或关键词也能秒找回。
4. **专属多维筛选与排序**
   - 在「GitHub 视图」支持按 **编程语言**（TypeScript / Rust / Dart / Python / Go 等）一键过滤，支持按 **Star 数 / 最近活跃度（`pushed_at`）/ 收藏时间** 排序。
5. **历史 GitHub Stars 一键导入（可选增强）**
   - 在设置页输入 GitHub 用户名（或授权只读 Token），即可将过去点过 Star 的几百上千个开源项目平滑导入书签库，补齐打标签、写私人笔记、搜 README 的短板。

---

## 5. 账号体系：Google 登录 + Sign in with Apple（iOS）

- **双主流登录通道**：
  - **Sign in with Apple**：iOS / macOS 上 Face ID / Touch ID 一键登录；同时完全满足 **Apple App Store 审核条款 4.8**（App 提供第三方社交登录时，必须提供等同显著的 Sign in with Apple）。
  - **Google Sign-In**：Android / Web / iOS 全平台通用，登录门槛最低。
- **多用户隔离与自用白名单开关**：
  - 数据库全表按 `user_id` 严格隔离，架构天然支持多人独立使用。
  - 若只想私人自用，只需在 Worker 环境变量配置 `ALLOWED_EMAILS` 白名单即可无缝锁定为个人专属空间。
- **跨平台账号绑定（解决 Apple 隐藏邮箱痛点）**：
  - 若用户在 iPhone 上开启了 Apple 的「隐藏我的邮件地址」（`@privaterelay.appleid.com`），而在电脑 Web 或 Android 上使用 Google 邮箱登录，系统默认视为两个独立账号。
  - 因此在「账号设置」提供 **「绑定另一个登录方式」**：登录任意一端后手动绑定 Google/Apple，即可在所有设备间无缝共享同一套书签库。

---

## 6. 分阶段版本路线图（Roadmap）

| 阶段 | 范围与里程碑 |
| :--- | :--- |
| **MVP（V1.0 — 核心闭环）** | • Cloudflare Workers + D1 + R2 后端服务与增量同步协议<br>• Google Sign-In + Sign in with Apple 认证与多设备 Session 管理<br>• `LinkEnricher` 管道：`GenericHtmlAdapter` + `GitHubAdapter`（识别 Repo/Code/Issue/Gist + 拉取 `README.md`）<br>• Flutter 移动端（iOS / Android）本地 SQLite + FTS5 离线秒搜 + 原生系统分享扩展秒存<br>• 轻量 Web 管理台 + Bookmarklet 桌面快存 |
| **进阶版（V1.5 — 完整体验）** | • macOS 原生客户端打包与系统分享菜单接入<br>• 网站 Favicon 与 OG 封面图转存 R2（杜绝外链防盗链裂图）<br>• 标准 Netscape HTML 书签导入导出 & 历史 GitHub Stars 一键导入<br>• 每周 Cron 批量保鲜刷新 GitHub Stars 与 `Archived` 状态 |
| **智能版（V2.0 — AI 与自动化）** | • 接入 Cloudflare Workers AI：保存时自动生成一句话中文摘要并推荐 3 个已有标签<br>• Cron 定时巡检普通网页存活状态（标记 404 死链，自动切换离线快照）<br>• 按需扩充更多 `LinkEnricher` 适配器（Bilibili / YouTube / X / ArXiv） |

---

# 第二部分：技术方案（Technical Architecture）

## 1. 技术栈选型与整体架构

### 1.1 技术栈
- **云端（Cloudflare 全家桶，零运维单仓库部署）**
  - **运行时与 API**：`Cloudflare Workers` + `Hono` (TypeScript) + `Workers Static Assets`（同域托管 Web 管理台，免 CORS）
  - **主数据库**：`Cloudflare D1`（Serverless SQLite，启用 **FTS5** 全文索引 + **JSON1** 表达式索引）
  - **对象存储**：`Cloudflare R2`（离线正文 HTML/Markdown Gzip 快照、去重 Favicon、OG 封面图）
  - **认证验签**：`jose`（基于 Workers 原生 Web Crypto API 进行 Google / Apple OIDC JWKS 验签，无第三方付费 Auth 依赖、冷启动极快）
  - **内容解析**：`HTMLRewriter`（原生流式解析 `<title>`/OG）+ `linkedom` & `@mozilla/readability`（通用网页正文抽取）+ GitHub REST / GraphQL API
- **客户端（Local-First 本地优先）**
  - **跨端主工程**：`Flutter`（一套代码编译 iOS / Android / macOS），状态管理 `Riverpod`，本地数据库 `Drift`（SQLite + FTS5）
  - **认证 SDK**：`sign_in_with_apple` + `google_sign_in`
  - **Markdown / 阅读渲染**：原生 Markdown 渲染 + 代码语法高亮组件 + WebView（原网页兜底）
- **iOS 分享扩展关键防坑设计**：
  - iOS Share Extension 是独立子进程，系统硬限制内存仅 ~120MB。**禁止在分享扩展中冷启动完整的 Flutter 引擎**（既慢又易被系统 OOM 强杀）。
  - **正确解法**：用极轻量的 **原生 SwiftUI** 绘制半屏收藏卡片（启动 `<100ms`），通过 **iOS App Groups** 与 Flutter 主进程共享 **Keychain 登录凭证** 及 **本地 SQLite 待同步队列**。分享提交时优先静默直调 Worker `/api/bookmarks/quick`，弱网或离线则写入本地队列，下次打开主 App 自动补偿同步。

### 1.2 系统架构图

```text
┌────────────────────────────────────┐    ┌───────────────────────────────┐
│  iOS / Android / macOS App (Flutter)│    │   Web 管理台 (Static Assets)   │
│  ┌──────────────────────────────┐  │    │   + 一行 Bookmarklet 快存      │
│  │ 本地 SQLite (Drift + FTS5)   │  │    └───────────────┬───────────────┘
│  └──────────────▲───────────────┘  │                    │
│  ┌──────────────┴───────────────┐  │                    │
│  │ 原生系统分享面板 (SwiftUI /   │  │                    │
│  │ Kotlin + AppGroup 共享队列)  │  │                    │
│  └──────────────┬───────────────┘  │                    │
└─────────────────┼──────────────────┘                    │
                  │  HTTPS: OAuth 登录 / 秒存 / /api/sync  │
                  └───────────────────┬───────────────────┘
                                      ▼
                  ┌────────────────────────────────────────┐
                  │       Cloudflare Workers (Hono)        │
                  │  - Auth (Google/Apple JWKS 验签 + JWT) │
                  │  - URL 规范化清洗 (保留 #L10-L25)       │
                  │  - Push/Pull 增量同步引擎               │
                  └───────┬────────────────────────┬───────┘
                          │ 同步读写 (<30ms)        │ ctx.waitUntil() 异步
                          ▼                        ▼
            ┌───────────────────────────┐  ┌────────────────────────────────┐
            │   Cloudflare D1 (SQLite)  │  │ LinkEnricher 插件化抓取管道     │
            │  - users / oauth_accounts │  │  UrlRouter                     │
            │  - sessions               │  │   ├─ GitHubAdapter (API+README)│
            │  - collections / tags     │  │   ├─ GenericHtmlAdapter        │
            │  - bookmarks + JSON 索引  │  │   └─ (预留 B站/YouTube/ArXiv)  │
            │  - bookmarks_fts (全文)   │  └───────────────┬────────────────┘
            └───────────────────────────┘                  │
                                                           ▼
                                           ┌───────────────────────────────┐
                                           │   Cloudflare R2 (对象存储)     │
                                           │  - snapshots/{id}.md.gz       │
                                           │  - snapshots/{id}.html.gz     │
                                           │  - favicons/{domain_hash}     │
                                           │  - covers/{id}.webp           │
                                           └───────────────────────────────┘
```

---

## 2. Google & Sign in with Apple 认证架构

无需引入 Firebase Auth、Supabase 或 Auth0 等外部依赖，直接基于 Cloudflare Workers 原生 Web Crypto + `jose` 实现标准 OIDC 验签。

### 2.1 端到端登录与验签流程
1. 客户端通过原生 SDK（`google_sign_in` / `sign_in_with_apple`；Web 端兼容 OAuth2 PKCE / 官方 JS SDK）获取 OIDC `id_token`（JWT）。
2. 客户端调用 `POST /api/auth/oauth/{google|apple}` 提交 `{ idToken, deviceName, platform, fullName? }`。
3. Worker 端使用 `jose` 拉取并缓存官方 JWKS 公钥进行严格验签：
   - **Google**：
     - JWKS：`https://www.googleapis.com/oauth2/v3/certs`
     - 校验 `iss` ∈ `["https://accounts.google.com", "accounts.google.com"]`、`aud` ∈ `[GOOGLE_IOS_CLIENT_ID, GOOGLE_ANDROID_CLIENT_ID, GOOGLE_WEB_CLIENT_ID]`、`exp` 未过期。
     - 以稳定的 `sub` 作为 `provider_user_id`。
   - **Apple**：
     - JWKS：`https://appleid.apple.com/auth/keys`
     - 校验 `iss === "https://appleid.apple.com"`、`aud` ∈ `[APPLE_BUNDLE_ID, APPLE_SERVICES_ID]`（同时兼容 iOS 原生与 Web 端）、`exp` 未过期。
     - 以稳定的 `sub` 作为 `provider_user_id`。
4. 若 Worker 环境变量配置了 `ALLOWED_EMAILS`（可选逗号分隔白名单），则检查登录邮箱是否命中（同时支持在账号绑定后放行已绑定的中继邮箱）。
5. 签发自建双 Token 返回客户端。

### 2.2 Apple 登录两个关键工程避坑点
1. **首次授权姓名丢失问题**：Apple 仅在用户**第一次**授权该 App 时由客户端 SDK 返回 `fullName`，之后的登录响应与 `id_token` 中均不再包含姓名。因此客户端必须在首次授权拿到 `fullName` 时立即随 `POST /api/auth/oauth/apple` 一并提交，服务端仅在 `users.display_name` 为空时写入持久化。
2. **隐藏真实邮箱（Private Relay）与账号绑定**：
   - 数据库严格以 `(provider, provider_user_id)` 作为主唯一身份标识，绝不把 `email` 当主键。
   - 新登录时若 `oauth_accounts` 不存在该 `(provider, provider_user_id)`：若 `email_verified = true` 且 `users.email` 已存在相同真实邮箱，则自动关联到同一 `user_id`；否则创建新用户。
   - 提供已登录态下的 `POST /api/auth/link/{provider}` 接口，允许用户显式把 Apple（含 Private Relay 邮箱）与 Google 绑定至同一 `user_id`。

### 2.3 双 Token 与多端安全存储
- **`access_token`**：15 分钟有效期的短生命周期 JWT（Worker Secret `JWT_SECRET` 签发，HMAC-SHA256 / EdDSA），普通 API **零查库无状态验签**。
- **`refresh_token`**：90 天有效期的 32 字节高熵随机串，服务端仅存储 `SHA-256(refresh_token)` 于 D1 `sessions` 表，关联 `device_name` 与 `platform`，支持轮换刷新（Rotation）和单设备远程吊销。
- **客户端存储位置**：
  - **iOS / macOS**：**Keychain**（开启共享 **Keychain Access Group**，供 SwiftUI Share Extension 直接读取登录态发请求）。
  - **Android**：EncryptedSharedPreferences / **Android Keystore**。
  - **Web 管理台**：`HttpOnly; Secure; SameSite=Lax` Cookie（防止 XSS 读取 Token）。

---

## 3. 插件化链接抓取与 GitHub Adapter 详细设计

### 3.1 `LinkEnricher` 适配器路由
放弃硬编码单一抓取逻辑，采用插件化适配器管道，便于未来扩展更多垂直站点：

```ts
interface LinkAdapter {
  name: string;
  match(url: URL): boolean;
  normalize(url: URL): { canonicalUrl: string; type: BookmarkType };
  enrich(url: URL, env: Env): Promise<EnrichResult>;
}
```

首批实现两个适配器：
1. **`GitHubAdapter`**：匹配 `github.com` 与 `gist.github.com`。
2. **`GenericHtmlAdapter`**（默认兜底）：使用 `HTMLRewriter` 提取 `<title>` / `og:description` / `og:image` / `favicon`，再经 `linkedom` + `@mozilla/readability` 提取干净正文。
3. **预留扩展口**：后续可直接插入 `BilibiliAdapter`、`YouTubeAdapter`、`XAdapter`、`ArXivAdapter`。

### 3.2 URL 规范化与强语义锚点保留
对所有入库链接执行统一清洗：
1. **混合口令提取**：正则匹配首个 `https?://[^\s"'<>]+`，剥离尾部中文标点及成对括号。
2. **常规参数剥离**：域名转小写 → 移除追踪参数（`utm_*`、`spm`、`from`、`fbclid`、`gclid`、`igshid` 等）→ 其余 Query 参数按字母排序 → 去除路径末尾多余 `/`。
3. **GitHub 锚点特殊保留**：普通网页默认丢弃 `#hash`，但 **`GitHubAdapter` 精确保留强语义锚点**（例如 `.../blob/main/src/a.ts#L10-L25`、Issue 评论 `#issuecomment-123456`、README 章节锚点），确保同一仓库下的不同代码片段可作为独立书签保存而不被错误去重合并。
4. **幂等去重**：计算 `url_hash = SHA-256(canonicalUrl)`，同一用户内重复收藏（`UNIQUE(user_id, url_hash)`）时执行幂等合并（刷新时间、合并新标签与备注，返回 `existed: true`）。

### 3.3 GitHub API 采集策略与限流防护（关键防坑）
- **为什么必须配置 GitHub Token**：Cloudflare Workers 使用全球共享出口 IP，匿名请求 GitHub REST API 的限额仅为 **60 次/小时/IP**，极易直接触发 403 限流。
  - **解法**：在 Worker Secret 中配置一个**无任何私有仓库权限的 GitHub Fine-grained PAT（仅 Public read-only）**，所有请求强制携带 `User-Agent` 头，限额立即提升至 **5,000 次/小时**。
- **`github_repo` 双请求并发采集**：
  1. `GET /repos/{owner}/{repo}` → 提取 `stargazers_count`、`language`、`topics`、`description`、`license.spdx_id`、`archived`、`pushed_at`、`default_branch`、`owner.avatar_url`，写入 `bookmarks.meta_json`。
  2. `GET /repos/{owner}/{repo}/readme`（Header: `Accept: application/vnd.github.raw+json`）→ 获取原始 Markdown，正则将文档内的相对路径图片与链接统一重写为 `https://raw.githubusercontent.com/{owner}/{repo}/{default_branch}/...`（确保离线/App 内图片正常加载），Gzip 压缩写入 R2 `snapshots/{id}.md.gz`（`snapshot_format = 'markdown'`），同时去除 Markdown 标记截取前 **3000 字纯文本** 写入 `bookmarks_fts.snapshot_excerpt`。
- **`github_code` / `github_issue` / `github_gist` 采集**：
  - `github_code`：解析 `{owner}/{repo}/{ref}/{path}` 与 `#L{start}-L{end}`，调 Contents API 获取原始文件并截取目标行前后代码片段存入 `meta_json.snippet`（完整小文件可同时存快照）。
  - `github_issue` / `github_pr`：调 Issues/Pulls API 提取 `state`（区分 `open` / `closed` / `merged`）、`number`、`title`、作者与 `body` 前 2000 字。
  - `github_gist`：调 `GET /gists/{id}` 获取文件列表、语言与首文件预览内容。
- **低频保鲜 Cron（Star 数与停更状态刷新）**：
  - 每周触发一次 Cron，使用 **GitHub GraphQL API** 单次批量别名查询 50~100 个收藏仓库的最新 `stargazerCount`、`pushedAt`、`isArchived`（极大节省 API 配额），有变更时刷新 `meta_json` 与 `server_updated_at`。

**`meta_json` 结构示例（`github_repo`）**：
```json
{
  "owner": "honojs",
  "repo": "hono",
  "defaultBranch": "main",
  "language": "TypeScript",
  "stars": 23450,
  "forks": 680,
  "license": "MIT",
  "topics": ["cloudflare-workers", "router", "typescript"],
  "archived": false,
  "pushedAt": 1735600000000
}
```

---

## 4. Cloudflare D1 数据库表结构（SQLite + FTS5 + JSON 索引）

主键统一采用 **UUID v7**（按时间有序，离线创建全局不冲突）；核心业务表均带 **`user_id` 多用户隔离**、**`server_updated_at` 服务端单调同步游标** 与 **`deleted_at` 软删除墓碑**。

```sql
-- 1. 用户主表
CREATE TABLE users (
  id TEXT PRIMARY KEY,                    -- UUID v7
  email TEXT,                             -- 可为空（兼容极少数场景），允许 Apple Relay 邮箱
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_users_email ON users(email) WHERE email IS NOT NULL;

-- 2. 第三方 OAuth 身份绑定表（支持同一用户同时绑定 Google + Apple）
CREATE TABLE oauth_accounts (
  id TEXT PRIMARY KEY,                    -- UUID v7
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
  provider_user_id TEXT NOT NULL,         -- OIDC JWT sub
  email TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, provider_user_id)
);
CREATE INDEX idx_oauth_user ON oauth_accounts(user_id);

-- 3. 多设备会话表（存储 refresh_token 哈希，支持单设备吊销）
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                    -- UUID v7
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,              -- 如 "iPhone 16 Pro", "MacBook Web"
  platform TEXT NOT NULL,                 -- ios | android | macos | web
  refresh_token_hash TEXT NOT NULL UNIQUE,-- SHA-256(refresh_token)
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- 4. 一级合集表
CREATE TABLE collections (
  id TEXT PRIMARY KEY,                    -- UUID v7
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_collections_sync ON collections(user_id, server_updated_at);

-- 5. 核心书签表
CREATE TABLE bookmarks (
  id TEXT PRIMARY KEY,                    -- UUID v7
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,                      -- 规范化后的 URL（GitHub 保留 #L10-L25）
  raw_url TEXT,                           -- 原始输入 URL
  url_hash TEXT NOT NULL,                 -- SHA-256(url)
  domain TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'article'
    CHECK (type IN ('article', 'github_repo', 'github_code', 'github_issue', 'github_gist')),
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',          -- 个人批注
  collection_id TEXT REFERENCES collections(id),
  tags_json TEXT NOT NULL DEFAULT '[]',   -- 冗余 JSON 数组 ["cloudflare","dev"]，加速读取与同步
  meta_json TEXT NOT NULL DEFAULT '{}',   -- 垂直站点扩展字段（如 GitHub stars/language/topics/snippet）
  favicon_key TEXT,                       -- R2 key 或外链
  cover_key TEXT,                         -- R2 OG 封面图 key
  snapshot_key TEXT,                      -- R2 key: snapshots/{id}.md.gz 或 .html.gz
  snapshot_format TEXT CHECK (snapshot_format IN ('html', 'markdown') OR snapshot_format IS NULL),
  has_snapshot INTEGER NOT NULL DEFAULT 0,
  is_unread INTEGER NOT NULL DEFAULT 1,
  is_starred INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  meta_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (meta_status IN ('pending', 'queued', 'ok', 'failed')),
  created_at INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE(user_id, url_hash)
);

CREATE INDEX idx_bookmarks_sync ON bookmarks(user_id, server_updated_at);
CREATE INDEX idx_bookmarks_created ON bookmarks(user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_bookmarks_type ON bookmarks(user_id, type, created_at DESC) WHERE deleted_at IS NULL;

-- GitHub 仓库按编程语言筛选的 JSON 表达式索引
CREATE INDEX idx_bookmarks_gh_lang
  ON bookmarks(user_id, json_extract(meta_json, '$.language'))
  WHERE type = 'github_repo' AND deleted_at IS NULL;

-- 6. 标签字典表与关联表（按用户隔离）
CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  server_updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE(user_id, name)
);
CREATE INDEX idx_tags_sync ON tags(user_id, server_updated_at);

CREATE TABLE bookmark_tags (
  bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (bookmark_id, tag_id)
);

-- 7. FTS5 全文检索引擎（供 Web 端与服务端搜索，严格按 user_id 过滤）
CREATE VIRTUAL TABLE bookmarks_fts USING fts5(
  user_id UNINDEXED,
  bookmark_id UNINDEXED,
  title,
  description,
  note,
  domain,
  tags_text,                              -- 包含用户标签 + GitHub Topics
  snapshot_excerpt,                       -- 网页正文或 README 前 3000 字纯文本
  tokenize = 'unicode61'
);
```

---

## 5. Cloudflare R2 存储规划与强缓存策略

- **对象键目录规范**：
  - `snapshots/{bookmark_id}.md.gz`：GitHub `README.md` 原始快照（Gzip 压缩，图片相对路径已重写）。
  - `snapshots/{bookmark_id}.html.gz`：普通网页 Readability 干净正文 JSON/HTML（Gzip 压缩，单篇约 15~30KB，10GB 免费额度可存 30 万篇以上）。
  - `favicons/{domain_hash}.png`：按域名 SHA-256 去重，同站点多篇书签共用 1 份图标。
  - `covers/{bookmark_id}.webp`：OG 缩略图（大于 1MB 的大图跳过转存，仅保留外链或占位）。
- **零额外读成本缓存**：访问 `GET /api/media/:key` 读取快照或图标前，Worker 先校验当前用户拥有该资源权限，再通过 **Cloudflare Cache API** 写入 `Cache-Control: private, max-age=31536000, immutable` 边缘缓存，后续重复读取不消耗 R2 操作配额。

---

## 6. Local-First 多端增量同步协议（`/api/sync`）

个人书签无需复杂 CRDT，采用 **基于服务端单调游标 `server_updated_at` 的 Push-then-Pull 增量同步**，彻底规避手机/电脑本地时钟漂移导致漏拉数据的问题。

### 同步执行步骤
1. **Push**：客户端把本地离线队列中的变更（新增 URL、已读/星标切换、改标签/备注、合集变更、软删除墓碑）批量上送；服务端按 `user_id` 幂等合并入 D1，并为每条变更写入最新的 `server_updated_at`（取 `MAX(Date.now(), last_server_ts + 1)` 保证严格单调递增）。
2. **Pull**：服务端查询并返回 `user_id = ? AND server_updated_at > client_cursor` 的全部增量记录（含 `deleted_at IS NOT NULL` 的删除墓碑），以及新的 `next_cursor`。
3. **异步回填自动收敛**：客户端新建 URL 后，服务端 50ms 内落库（`meta_status = 'pending'`）；数秒后 `ctx.waitUntil()` 抓完元数据、GitHub Star/Language 与 R2 快照，回填记录并再次推进 `server_updated_at`。客户端下次同步自动拉取到完整卡片、代码预览和「离线可读」标识。

---

## 7. 抓取与导入稳定性边界保护

1. **非 HTML 与大文件拦截**：`GenericHtmlAdapter` 收到响应头后先检查 `Content-Type`（非 `text/html` / `application/xhtml+xml`，如 PDF、安装包、视频直链，立即中止 Body 读取，直接用文件名作标题）；强制 **8 秒超时** + **最大读取 2MB HTML**。
2. **批量导入防 Worker 子请求限流**：Cloudflare Workers 免费版单次请求有外部子请求数上限（50 个）。导入几千条浏览器旧书签或历史 GitHub Stars 时，导入接口**只做 D1 批量入库并标记 `meta_status = 'queued'`**，再由 **Cron Trigger（每分钟唤醒一次，每次并发消费 20 条）** 平滑异步补抓。

---

## 8. API 接口清单

| 方法 & 路径 | 鉴权 | 用途说明 |
| :--- | :--- | :--- |
| `POST /api/auth/oauth/:provider` | 公开 | Google / Apple 登录（校验 `id_token` JWKS，首次支持接收 Apple `fullName`） |
| `POST /api/auth/refresh` | Refresh Token | 轮换刷新 `access_token`（15m）与 `refresh_token`（90d） |
| `POST /api/auth/link/:provider` | 登录态 | 将 Google 或 Apple 绑定到当前 `user_id`（打通 Apple 隐藏邮箱） |
| `DELETE /api/auth/sessions/:id` | 登录态 | 查看或远程吊销指定设备的登录会话 |
| `POST /api/bookmarks/quick` | 登录态 | **极速收藏入口**（手机分享面板 / Bookmarklet 调用）：传入混合文本或 URL，50ms 落库返回，后台异步抓取 |
| `GET /api/bookmarks` | 登录态 | 分页 / 筛选 / 全文搜索（支持 `q`、`type`、`language`、`sort=stars\|pushed\|created`、`tag`、`unread`、`collection`） |
| `PATCH /api/bookmarks/:id` | 登录态 | 修改标题、备注、标签、合集、已读/星标状态或软删除 |
| `GET /api/bookmarks/:id/snapshot` | 登录态 | 获取 R2 中的离线快照（返回 `format: 'markdown' \| 'html'` 与内容） |
| `GET /api/media/*` | 登录态 | 读取 R2 缓存的 Favicon / Cover（经 Cache API 强缓存） |
| `POST /api/sync` | 登录态 | App 端双向增量同步（Push 离线变更 + Pull 游标增量） |
| `POST /api/github/import-stars` | 登录态 | 提交 GitHub 用户名或只读 Token，异步分批导入历史 Star 仓库（标记 `queued`） |
| `POST /api/import` / `GET /api/export` | 登录态 | 标准 Netscape Bookmark HTML 书签导入与全量导出备份 |

---

## 9. 成本测算（Cloudflare 免费额度）

按个人重度使用规模（**20,000 条书签**，含 **3,000 个 GitHub 仓库及 README 快照** + 全量文章离线正文）估算：

| 资源 | 预计用量 | Cloudflare 免费额度 | 月费用 |
| :--- | :--- | :--- | :--- |
| **Workers** | 日常几百~数千次请求 + Cron | 100,000 次请求 / 天 | **$0** |
| **D1 数据库** | ~100MB（含 FTS5 与 JSON 索引） | 5 GB 存储，500 万读 / 天，10 万写 / 天 | **$0** |
| **R2 对象存储** | ~1.2 GB（Gzip 压缩正文/README + 图标） | 10 GB 存储，1,000 万 B 类读 / 月，免费出口流量 | **$0** |
| **合计** | — | — | **$0 / 月** |

---

## 10. 精简后的 Monorepo 目录结构

按当前决策移除独立浏览器插件目录，仓库保持极简三模块结构：

```text
bookmark/
├── DESIGN.md              # 产品方案与技术架构设计文档（本文件）
├── server/                # Cloudflare Worker (Hono + D1 migrations + R2 + OAuth JWKS + LinkEnricher)
│   ├── src/
│   │   ├── auth/          # Google/Apple JWKS 验签、JWT 签发与 Session 管理
│   │   ├── adapters/      # UrlRouter + GitHubAdapter + GenericHtmlAdapter
│   │   ├── routes/        # auth / bookmarks / sync / github / import-export / media
│   │   └── cron/          # queued 补抓任务 & 每周 GitHub Stars 保鲜刷新
│   ├── migrations/        # D1 SQLite 迁移脚本（含 FTS5 与 JSON 表达式索引）
│   └── wrangler.toml      # Worker / D1 / R2 / Cron / Static Assets 绑定配置
├── web/                   # 轻量 Web 管理台（构建产物由 server Static Assets 同域托管）
└── app/                   # Flutter 跨端工程（iOS / Android / macOS + iOS 原生 SwiftUI Share Extension）
```
