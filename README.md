# Prism — Cloudflare 全端个人书签与 GitHub 开源库管理

> 线上地址：**https://prism.photon.fun**  
> Cloudflare 资源：Worker `prism` · D1 数据库 `prism` · R2 存储桶 `prism`

基于 **Cloudflare 全家桶（Workers + D1 + R2 + Static Assets）** 与 **Flutter（iOS / Android / macOS）** 构建的本地优先（Local-First）个人书签系统。

- 完整产品与架构设计请见 [DESIGN.md](file:///Users/samwell/workspace/toy/bookmark/DESIGN.md)。

## 目录结构

```text
bookmark/
├── server/          # Cloudflare Worker (Hono + D1 SQLite/FTS5/JSON1 + R2 + OAuth JWKS + LinkEnricher)
├── web/             # 响应式 Web 管理台 + Bookmarklet 快存弹窗 (React + Vite + Tailwind, 同域托管)
├── app/             # Flutter 跨端工程 (iOS / Android / macOS + 本地 SQLite FTS5 离线同步)
│   ├── android/     # 已接入 ACTION_SEND 系统分享菜单
│   └── ios/ShareExtension/  # 轻量原生 SwiftUI 分享扩展 (App Groups)
└── DESIGN.md        # 产品方案与技术架构设计文档
```

## 核心特性

1. **随手秒存与 URL 智能清洗**：支持直接粘贴微信、小红书、知乎等杂乱分享口令，自动提取干净链接、剔除 `utm_*` / `spm` 等追踪参数并幂等去重；**专门保留 GitHub `#L10-L25` 代码行号锚点与 `#issuecomment-*` 锚点**。
2. **GitHub 链接一等公民 (`GitHubAdapter`)**：
   - 自动识别 `Repo` / `Code` / `Issue & PR` / `Gist`；
   - 仓库卡片展示主语言色点、实时 Star 数、License、最后更新时间及 **`Archived` 停更徽章**；
   - 离线快照直拉原始 `README.md`（自动重写相对路径图片），存入 Cloudflare R2 并在 Web / App 内高亮渲染，同时写入 **FTS5 全文索引**；
   - 支持按编程语言过滤、按 Star/活跃度排序及 **一键导入历史 GitHub Stars**。
3. **Google Sign-In + Sign in with Apple**：Worker 端使用 `jose` + 官方 JWKS 无状态验签，支持双平台账号绑定（解决 Apple 隐藏真实邮箱）与单设备 Session 吊销；全表按 `user_id` 隔离。
4. **Local-First 离线同步**：Flutter 端内置 SQLite + FTS5，无网也能毫秒级搜标题/备注/README 并先存进本地队列，联网通过 `/api/sync` 基于服务端单调游标双向增量对齐。
5. **免插件桌面快存**：Web 设置页内置一行零维护的 **Bookmarklet（书签栏小工具）**，拖到 Chrome / Safari / Arc 书签栏即可弹出 `/save` 窗口秒存。

---

## 本地快速启动

### 1. 启动后端（Cloudflare Worker + 本地 D1/R2 + Web 管理台）

```bash
pnpm install
pnpm dev
```

打开浏览器访问 `http://127.0.0.1:8787`，点击 **「开发模式一键登录」**（由 `server/.dev.vars` 中 `DEV_AUTH_BYPASS=true` 控制，生产环境务必关闭）。

运行服务端测试与构建校验：

```bash
pnpm build
pnpm test
```

### 2. 启动客户端（Flutter）

```bash
cd app
flutter run -d macos      # 或 iOS Simulator / Android Emulator
```

> Android 模拟器访问宿主机 Worker 时，请将登录页服务地址改为 `http://10.0.2.2:8787`。

运行客户端静态分析与测试：

```bash
cd app
flutter analyze
flutter test
```

iOS 原生分享面板挂载步骤见 [app/ios/ShareExtension/README.md](file:///Users/samwell/workspace/toy/bookmark/app/ios/ShareExtension/README.md)。

---

## Cloudflare 生产部署

1. 创建 D1 数据库与 R2 存储桶：
   ```bash
   cd server
   wrangler d1 create prism
   wrangler r2 bucket create prism
   ```
2. 将输出的 `database_id` 填入 `server/wrangler.toml`。
3. 应用远程数据库迁移：
   ```bash
   pnpm --filter prism-server db:migrate:remote
   ```
4. 配置生产 Secrets（**务必将 `DEV_AUTH_BYPASS` 设为 `false` 或不设置**）：
   ```bash
   wrangler secret put JWT_SECRET
   wrangler secret put GOOGLE_CLIENT_IDS   # 逗号分隔的 Web/iOS/Android Client ID
   wrangler secret put APPLE_CLIENT_IDS    # 逗号分隔的 iOS Bundle ID / Web Services ID
   wrangler secret put ALLOWED_EMAILS      # 可选：私有白名单邮箱，逗号分隔
   wrangler secret put GITHUB_TOKEN        # 可选：无私有权限的 Fine-grained PAT（5000次/小时）
   ```
5. 一键构建 Web 并发布 Worker：
   ```bash
   cd ..
   pnpm deploy
   ```
