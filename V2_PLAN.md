# Prism V2 方案文档：智能合集 × AI 自动归类 × 可商用成本架构

> **目标**：彻底解决“书签多了找不到”的问题——支持 **「TTS 相关的文章」「AI 相关的项目」** 这类 **`主题 × 形态`** 二维查找，同时砍掉无用噪音，并为未来上架 App Store 做好 Cloudflare 成本护栏。

---

## 一、产品与交互定稿

### 1. 底部导航精简（去掉 `稍后读`）
砍掉容易堆积焦虑、很少清空的 `稍后读` 与卡片未读蓝点噪音，底部悬浮毛玻璃胶囊定稿为 **3 栏黄金结构**：

| Tab | 定位 | 交互细节 |
| :--- | :--- | :--- |
| **`全部`** | 所有书签按时间倒序 | 默认 2 栏宫格小卡片，顶栏右上角一键切换 **宫格 / 紧凑列表 / 详情卡片**；搜索栏下方保留横向快速筛选胶囊（`全部` / `GitHub` / 语言 / Star 排序） |
| **`合集`** | **2 栏合集小卡片** | 卡片仅展示 `图标 + 名称 + 条数`，点击进入合集书签列表；**不强行分区**——新建合集时「设了规则 = 自动聚合」，「没设规则 = 手动合集」 |
| **`星标`** | 高频常用置顶 | 一点直达最重要的文章、工具与仓库 |

*(左右滑动作调整为：右滑 **星标/取消星标**，左滑 **删除**；长按继续保留 `CupertinoContextMenu` 菜单：加星标 / 加入合集 / 复制链接 / 删除。)*

### 2. 「合集」统一设计（不区分两个区域）
```text
┌──────────────────┐  ┌──────────────────┐
│ 🤖 AI 项目    38 │  │ 🎙 TTS 文章   14 │
└──────────────────┘  └──────────────────┘
┌──────────────────┐  ┌──────────────────┐
│ 📦 GitHub 开源 92 │  │ 📄 文章       45 │
└──────────────────┘  └──────────────────┘
```
- **预置常用开箱合集**（首次打开或空库引导创建）：`AI 项目`、`GitHub 开源`、`文章`、`未分类`。
- **新建合集弹窗**：
  - 必填：合集名称 + 图标/颜色；
  - 可选：**自动收录规则**（多选组合）：
    - 形态：`全部` / `文章` / `GitHub 仓库` / `代码行` / `Issue & PR`
    - 主题标签：如 `ai`、`tts`、`rust`、`cloudflare`
    - GitHub 语言：如 `TypeScript`、`Dart`、`Python`
    - 状态开关：`排除已归档 (Archived)`
  - 不选任何规则 → 自动作为普通手动合集，在书签详情或长按菜单里手动加入即可。

### 3. 搜索框自然意图识别（零学习成本）
无需记忆 `site:` / `tag:` 等复杂语法，本地轻量规则自动拆分常见意图词：
- 输入 **`tts 文章`** → 自动拆为 `形态 = article` + 全文/标签/AI 摘要检索 `tts`；
- 输入 **`ai 项目`** / **`rust 开源`** → 自动拆为 `形态 = github_*` + 检索 `ai` / `rust`；
- 检索范围覆盖：**标题 + 原始描述 + `ai_summary` + 手动标签 + `ai_tags` + GitHub Topics + 个人备注 + R2 正文/README 片段**；
- 命中卡片时展示对应摘要片段（优先展示 1 句话中文 `ai_summary`）。

---

## 二、AI 选型与自动归类管道

### 1. 模型选型（默认免费 + 可平滑切换）
- **默认通道：Cloudflare `Workers AI`**（`wrangler.toml` 添加 `[ai] binding = "AI"`，免 Key、免绑卡、每日免费 **10,000 Neurons**，UTC 0 点重置）：
  - **首选模型**：`@cf/qwen/qwen3.8-27b`（中文总结自然，开源项目与缩写如 *Kokoro / Fish Speech → `tts`*、*vLLM / Ollama → `ai`* 识别准确）；
  - **降级备选**：`@cf/meta/llama-3.1-8b-instruct`（配在环境变量 `AI_FALLBACK_MODEL`，极省额度）。
- **外部扩展口（可选）**：若环境变量配置了 `AI_BASE_URL` + `AI_API_KEY` + `AI_MODEL`，自动走标准 OpenAI `/v1/chat/completions` 接口（方便后续接入 DeepSeek / Gemini Flash 或跑大批量存量补打标）。

### 2. AI Prompt 与防标签分裂策略
每次抓取完标题 / 简介 / 正文或 README 前 2500 字后，仅发 **1 次** 结构化 JSON 请求：
- **输出格式**：
  ```json
  {
    "summary": "一句话中文摘要（<= 60 字，说明核心用途或观点）",
    "tags": ["tts", "ai", "open-source"]
  }
  ```
- **核心规范**：
  1. 将**用户已有标签词典**（高频前 80 个）传给模型，要求优先复用已有标签，避免同义词分裂（如 `#tts` / `#语音合成` / `#text-to-speech`）；
  2. 标签统一小写英文/简短中文，每条 **2～4 个**；
  3. 写入独立的 `ai_summary` 与 `ai_tags_json`，**绝不覆盖用户手动输入的 `note`、`title` 或手动 `tags`**；
  4. 同时将 `ai_summary` 与 `ai_tags` 写入 **FTS5 全文索引**。

---

## 三、面向应用商店上架的成本与计费护栏

### 1. Cloudflare 计费参考（2026）
- **开发 / 内测阶段（Workers Free）**：**$0 / 月**，超额直接报错停止，零意外扣费。
- **上架后（Workers Paid，$5 / 月起步）**：

| 资源 | $5 套餐包含额度 | 超出后单价 |
| :--- | :--- | :--- |
| **Workers 请求** | 1,000 万次 / 月 | $0.30 / 百万次 |
| **Workers CPU** | 3,000 万 ms / 月 | $0.02 / 百万 ms |
| **D1 数据库** | 250 亿行读 / 5,000 万行写 / 5 GB | 读 $0.001/百万 · 写 $1.00/百万 · 存储 $0.75/GB·月 |
| **R2 对象存储** | 10 GB / 100 万次写 / 1,000 万次读 | 存储 $0.015/GB·月 · **出口流量 $0** |
| **Workers AI** | 每天免费 10,000 Neurons | **$0.011 / 1,000 Neurons** |

### 2. 四道防刷爆 / 省钱护栏（V2 直接内置）
1. **按 `url_hash` 全局共享 AI 结果缓存（`url_ai_cache`）**：
   - 100 个用户收藏同一篇热门文章或 GitHub 仓库时，**只调用 1 次 AI**，其余 99 个用户直接复用缓存的中文摘要与推荐标签（各自仍可自由删改自己的标签/合集/备注）。
2. **按用户每日 AI 配额（`ai_usage_daily`）**：
   - 环境变量 `AI_DAILY_LIMIT`（默认 `30` 条/天/用户；未来上 Pro 订阅可按等级放开），超额后**仍正常保存书签与抓取元数据**，仅跳过自动 AI 调用。
3. **非必要不重跑**：
   - 仅在新书签首次抓取完成后跑 1 次 AI；后续刷新 Star 数、修改备注/标签绝不重复触发 AI。
4. **R2 私有 + 账单告警**：
   - `prism` R2 桶保持纯私有（关闭 `r2.dev`）；上架时在 Cloudflare Dashboard 开启 $10 / $20 账单邮件告警。

---

## 四、D1 增量迁移设计（`server/migrations/0002_v2_ai_collections.sql`）

```sql
-- 1. 合集增加自动规则字段（NULL 为手动合集，非 NULL JSON 为规则自动合集）
ALTER TABLE collections ADD COLUMN color TEXT;
ALTER TABLE collections ADD COLUMN rule_json TEXT;
-- rule_json 示例: {"types":["github_repo"],"tags":["ai"],"languages":["TypeScript"],"excludeArchived":true}

-- 2. 书签增加独立 AI 摘要与 AI 标签字段
ALTER TABLE bookmarks ADD COLUMN ai_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE bookmarks ADD COLUMN ai_tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE bookmarks ADD COLUMN ai_status TEXT NOT NULL DEFAULT 'none'
  CHECK (ai_status IN ('none', 'pending', 'ok', 'failed', 'skipped'));

-- 3. 全局 URL 级 AI 结果缓存（多人收藏同一链接仅调 1 次 AI）
CREATE TABLE IF NOT EXISTS url_ai_cache (
  url_hash TEXT PRIMARY KEY,
  summary TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  model TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- 4. 单用户每日 AI 调用配额计数（商用防刷与 Free/Pro 分层基础）
CREATE TABLE IF NOT EXISTS ai_usage_daily (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_utc TEXT NOT NULL,                  -- 格式 YYYY-MM-DD
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_utc)
);
```

---

## 五、端到端改造清单与实施顺序

1. **后端 (`server/`)**
   - `wrangler.toml`：新增 `[ai] binding = "AI"`、`AI_MODEL = "@cf/qwen/qwen3.8-27b"`、`AI_DAILY_LIMIT = "30"`。
   - `migrations/0002_v2_ai_collections.sql`：应用本地与线上 D1 迁移。
   - `src/ai/classifier.ts`：实现 Workers AI / OpenAI 兼容调用、`url_ai_cache` 读写、`ai_usage_daily` 配额检查与已有标签词表复用。
   - `src/adapters/enricher.ts`：抓取完成后顺手触发 AI 归类并更新 `bookmarks_fts`。
   - `src/routes/collections.ts` & `src/routes/sync.ts`：同步 `color`、`ruleJson`、`aiSummary`、`aiTags`、`aiStatus`。
   - `src/routes/ai.ts`：新增 `POST /api/ai/backfill`（将存量 `ai_status = 'none'` 的书签批量标为 `pending`，由 Cron 平滑补跑）及 `GET /api/ai/usage`（查看今日剩余额度）。
2. **Flutter iOS App (`app/`)**
   - 本地 SQLite 同步升级字段（`ai_summary`、`ai_tags_json`、`rule_json`、`color`）。
   - 底栏改为 **`全部` / `合集` / `星标`**，移除未读蓝点噪音与“标为已读”滑动。
   - 新增 **`CollectionsScreen`（2 栏合集小卡片页 + `+ 新建合集` 弹窗，可选规则）**。
   - 搜索框加入轻量意图拆分（如 `tts 文章`、`ai 项目`），卡片优先展示 `ai_summary` 与合并后的标签。
   - 设置页增加「**补全历史书签 AI 摘要与标签**」按钮与今日 AI 配额展示。
3. **Web 端 (`web/`)**
   - 同步去除 `稍后读` 默认焦点，增加「合集」2 栏视图与新建规则弹窗、展示 `aiSummary` / `aiTags`、支持意图搜索与存量补打标按钮。
4. **验收与发布**
   - 服务端 TypeScript + Vitest（覆盖 `url_ai_cache` 命中复用、配额拦截、规则合集匹配、意图解析）→ 部署 **`prism.photon.fun`**；
   - Flutter `analyze` + `test` → 编译 Release 并更新安装至 **`SamPhone`**。

---

## 六、后续可选 V3（按需再加）
- **Cloudflare Vectorize 语义搜索**：用 Workers AI Embedding 对标题 + `ai_summary` + README 向量化，解决完全忘词的模糊回忆查找。
- **Pro 订阅内购**：基于 `ai_usage_daily` 接 Apple StoreKit，提供更高 AI 配额与不限量自动归类。
- **iOS 系统分享扩展挂载**：Xcode 挂上已写好的 `app/ios/ShareExtension`。
