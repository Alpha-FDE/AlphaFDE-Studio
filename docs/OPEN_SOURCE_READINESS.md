# 开源发布就绪度体检报告

项目：AlphaFDE Studio / 云谷政策雷达
目标组织：https://github.com/Alpha-FDE
仓库：https://github.com/Alpha-FDE/AlphaFDE-Studio
审计日期：2026-11-29
审计范围：仓库根目录数据文件、运行日志、源码静态资源服务、许可证、依赖、构建与容器配置
报告原则：不记录任何密钥或个人信息明文，只给出路径、行号与类型。

---

## 1. 结论

| 维度 | 结论 | 说明 |
| --- | --- | --- |
| 密钥泄露 | 通过 | 受版本控制的文件中未发现 API Key、Token、密码或私钥明文 |
| 个人隐私 | 通过（已脱敏） | 未发现真实联系人；发现合成号码、个人本机路径与个人称谓，已清理 |
| 许可证 | 已修复 | 原 LICENSE 为截断的 Apache-2.0，GitHub 识别为 Other；已补全 |
| 依赖合规 | 通过 | 无生产依赖；开发依赖均为宽松许可；商标素材需业务侧确认 |
| 构建与测试 | 通过 | 构建、类型检查、11 项测试全部通过 |
| 容器配置 | 已修复，未实跑 | 修复健康检查、依赖安装、持久化与端口；本机无 Docker，未做镜像实跑 |
| 体积 | 需后续处理 | 当前跟踪内容 5.04 MB；历史 `dist/` 曾提交导致 `.git` 81 MB |

总体判断：代码与数据达到可公开发布水平。仓库体积偏大源于历史提交，需要仓库所有者执行一次历史清理（本 PR 不做破坏性改写）。

---

## 2. 隐私与安全审计

### 2.1 未发现密钥

对 `src/`、`scripts/`、`index.html`、`alpha_db.js`、`*.md`、`*.json`、`*.yml`、`.env.example` 做了
`sk-*`、`ghp_*`、`AKIA*`、`BEGIN * PRIVATE KEY`、`api_key`/`secret`/`password`/`Bearer` 等模式扫描：

- 无命中。
- `.env` 未被跟踪；`.env.example` 中的 `ALLNET_API_KEY`、`TIKHUB_API_KEY` 均为空占位。
- `index.html` 从 URL 参数读取 `studio_token` 并作为请求头透传，属于调用方凭据，不是仓库内硬编码密钥。
- 静态模式从 `cdnjs` 加载 `sql.js`，为公开 CDN 资源。

### 2.2 数据文件中的电话字段（已脱敏）

类型：中国大陆手机号格式（合成号码，非真实联系人）。
分布（行号为修复前）：

| 文件 | 行号 | 数量 | 类型 |
| --- | --- | --- | --- |
| `data.json` | 196, 359, 505, 638, 820, 972, 1017 | 7 | `contact_phone` 手机号字段 |
| `static_db.json` | 2443–2583 及重复区块 | 28 | `contact_phone` 手机号字段 |
| `static_db.js` | 同源生成数据 | 28 | `contact_phone` 手机号字段 |
| `alphafde.db` | `companies.contact_phone` | 7 | SQLite 手机号字段 |

判定：全部为 `1380013800x` 这一公开测试号段的顺序合成值，不对应真实个人。
处置：已在三个种子文件中统一替换为掩码形式（如 `138****8001`）；`alphafde.db` 已取消跟踪并由种子自动重建。
残留：无未掩码手机号。

### 2.3 个人本机路径（已清理）

类型：操作系统用户目录绝对路径，泄露本机用户名与内部工作目录结构。

| 文件 | 行号（修复前） | 处置 |
| --- | --- | --- |
| `CLI_DOCKER_SOP.md` | 26, 90 | 改为相对路径与历史说明 |
| `scripts/daily_policy_cron.sh` | 10 | 改为脚本相对路径，可用 `ALPHAFDE_HOME` 覆盖 |
| `pipeline_audit.log` | 16 | 该文件已取消跟踪并加入 `.gitignore` |

### 2.4 个人称谓（已清理）

类型：文档中出现个人/团队称谓，非必要对外信息。

| 文件 | 行号（修复前） | 处置 |
| --- | --- | --- |
| `POLICY_COLLECTION_SOP.md` | 4 | 移除个人称谓 |
| `CLI_DOCKER_SOP.md` | 3 | 移除个人称谓与内部组织描述 |

### 2.5 数据真实性表述（已修正）

类型：对外文案与仓库实际演示数据不符，存在合规与信任风险。

| 文件 | 行号（修复前） | 原表述类型 | 处置 |
| --- | --- | --- | --- |
| `data.json` | 3 | “在园 130 家企业真实底账”“100% 真实” | 改为脱敏演示声明 |
| `static_db.json` / `static_db.js` | 多处重复 | 同上 | 同步替换 |
| `POLICY_COLLECTION_SOP.md` | 5, 107, 110 | 同上 | 改为演示/脱敏表述 |
| `CLI_DOCKER_SOP.md` | 12 | 同上 | 同上 |
| `policies/evt_zhipu_glm_coding_plan_hz_2026.md` | 24 | 同上 | 同上 |

### 2.6 运行期产物（已取消跟踪）

以下文件属于运行时数据库、审计日志或可重建缓存，不应进入公开仓库：

- `alphafde.db`（SQLite 运行库，含 `contact_phone` 等字段）
- `confirm_log.jsonl`、`coop_requests.jsonl`、`sop_log.jsonl`（专员操作留痕）
- `pipeline_audit.log`（审计日志，且含本机路径）
- `media_hot_cache.json`、`media_hotspots_cache.json`（可重建缓存）

处置：`git rm --cached` 取消跟踪，`.gitignore` 已覆盖 `*.db`、`*.jsonl`、`*.log` 与缓存。
说明：这些日志内容为演示操作员编号（如 `OP-01`）与演示主体，未发现真实个人数据；但运行时仍应默认不入库。

### 2.7 服务端安全修复

| 编号 | 类型 | 位置（修复前） | 风险 | 处置 |
| --- | --- | --- | --- | --- |
| S1 | 路径穿越 / 任意文件读取 | `src/server.ts` 静态资源分支（约 114–118 行） | `/screenshots/%2e%2e%2f...` 可越出资源目录读取仓库内任意文件 | 使用 `path.resolve` 并校验解析结果必须位于资源根目录内，越界返回 403 |
| S2 | 运行库直接下载 | `src/server.ts`（约 100 行）`/alphafde.db` 路由 | 任何访客可下载完整 SQLite 库，包含企业联系字段 | 移除该路由；前端本就通过浏览器导出，不依赖此路由 |
| S3 | 服务端 404 与路径处理 | 同 S1 | 顺带统一为白名单 MIME 与存在性检查 | 保留原有 `sendFile`，新增越界校验 |

验证（本地实跑）：`/api/health` 返回 200；`/screenshots/%2e%2e%2f.env.example`、
`/screenshots/..%2f..%2fetc%2fpasswd`、`/logos/%2e%2e%2fsrc%2fserver.ts` 均返回 403；
`/alphafde.db` 返回 404。

---

## 3. 许可证与依赖合规

### 3.1 LICENSE

原 `LICENSE` 为 Apache-2.0 正文，但在 “END OF TERMS AND CONDITIONS” 前缺少第 9 节
（Accepting Warranty or Additional Liability），也没有 APPENDIX，属于不完整文本，
GitHub Licensee 因此识别为 Other。

处置：替换为完整、逐字一致的 Apache License 2.0 文本，并在 APPENDIX 中写入
`Copyright 2026 Alpha-FDE`。`package.json` 的 `license` 字段同为 `Apache-2.0`。

### 3.2 依赖清单

| 依赖 | 版本 | 许可 | 范围 |
| --- | --- | --- | --- |
| `typescript` | 5.9.3 | Apache-2.0 | dev |
| `@types/node` | 22.20.4 | MIT | dev |
| `undici-types` | 6.21.0 | MIT | dev（传递） |
| `sql.js` | 1.12.0（CDN，静态模式） | MIT | 运行期浏览器加载 |

- 无生产 npm 依赖，供应链面很小。
- `package-lock.json` 的 `resolved` 已从第三方镜像统一改回 `https://registry.npmjs.org`，保证可复现。
- 未发现 copyleft 或来源不明依赖。

### 3.3 商标素材

`logos/platforms/` 收录淘宝、京东、拼多多、抖音、快手、小红书、美团、饿了么、唯品会等平台图标，
`logos/platforms/SOURCES.json` 记录了来自 Apple App Store 美术资源或官方 CDN 的来源。
这些标识归各自权利人所有，本项目仅作指示性使用。公开发布前建议由业务/法务确认使用场景；
若面向纯演示，可在 README 中保留来源说明，避免暗示官方背书。

---

## 4. 构建、测试与容器验证

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 依赖安装 | `npm ci` | 通过（3 个开发依赖） |
| 类型检查 / 构建 | `npm run build`（`tsc --strict`） | 通过，无错误 |
| 测试 | `npm test` | 11/11 通过 |
| 服务启动 | `node dist/server.js` | 通过，`/api/health` 200 |
| 路径穿越回归 | `curl` 编码穿越用例 | 全部 403 |
| Compose YAML | Ruby YAML 解析 | 语法有效 |
| Docker 镜像实跑 | `docker build` / `docker compose up` | 未执行：本机无 Docker CLI |

### 4.1 Docker 配置修复

| 文件 | 问题 | 修复 |
| --- | --- | --- |
| `docker-compose.yml` | 健康检查调用 `curl`，但 `node:22-alpine` 未安装 curl，容器会被判定 unhealthy | 改为 `node -e "fetch('/api/health')..."`，使用内置 fetch |
| `Dockerfile` | `npm install` 不保证按 lockfile 复现 | 改为 `npm ci` |
| `docker-compose.yml` | 挂载 `data.json`、`pipeline_audit.log`，但 TS 后端实际从 `static_db.json` 播种，运行库 `alphafde.db` 未持久化 | 改为 `radar-data` 命名卷 + `DB_PATH=/data/alphafde.db` |
| `src/db/connection.ts`, `src/db/sqlite.ts` | 数据库路径不可配置 | 新增 `DB_PATH` 环境变量支持 |
| `.dockerignore` | 未排除 `node_modules`、`dist`、运行库与日志 | 已补充，减小构建上下文 |
| `docker-compose.yml` | `version` 字段在新版 Compose 中已废弃提示 | 保留兼容，可后续移除 |

端口说明：`Dockerfile` 默认 `PORT=7860` 以兼容托管平台，`docker-compose.yml` 覆盖为 `8766` 并映射
`8766:8766`；两端口均已 `EXPOSE`。

---

## 5. 体积分析（73.6 MB 从何而来）

实测：

| 项 | 体积 |
| --- | --- |
| 当前受版本控制内容 | 5.04 MB / 122 个文件 |
| `.git` 目录 | 81 MB |
| 历史 `dist/` 唯一 blob 合计（未压缩） | 98.3 MB / 626 个 blob |
| 历史 `assets/` 唯一 blob 合计 | 5.9 MB / 9 个 blob |
| `screenshots/` | 2.6 MB |
| `logos/` | 432 KB |
| `static_db.json` + `static_db.js` | 1.5 MB |

最大历史对象：

| 路径 | 体积 |
| --- | --- |
| `dist/assets/ort-wasm-simd-threaded.jsep-*.wasm` | 约 20.6 MB |
| `dist/fonts/harmonyos-sans/HarmonyOS_Sans_SC_Bold.woff2` | 约 4.2 MB |
| `dist/fonts/qingsong-shouxieti-yi/*.woff2` | 约 4.1 MB |
| `dist/fonts/harmonyos-sans/HarmonyOS_Sans_SC_Regular.woff2` | 约 4.1 MB |
| `dist/assets/Editor-*.js`（两个版本） | 约 7.2 MB 合计 |
| `dist/readme-pic/*.png`、`assets/*.png` | 单张 1.5–2.6 MB |

结论：当前代码并不大，73.6 MB 主要是历史提交里 `dist/`（前端构建产物、wasm、字体、示例图片）
和 `assets/` 造成的。`.gitignore` 早已忽略 `dist/`，本次继续保证不再新增。

建议（需仓库所有者执行，本 PR 不做破坏性操作）：

1. 使用 `git filter-repo --path dist --path assets --invert-paths` 清理全历史，再强制推送。
   这会改写历史，必须由所有者在对的时间窗口执行，且不得顺带删除远端分支。
2. 或将当前 `main` 快照迁入一个全新仓库，保留本仓库为只读归档。
3. 清理后在 GitHub 打开 “Repository size” 复核；必要时联系 GitHub 支持回收不可达对象。

---

## 6. 本次变更清单

- 脱敏：`data.json`、`static_db.json`、`static_db.js` 中 7 类合成号码掩码化；修正夸大表述。
- 取消跟踪：`alphafde.db`、`confirm_log.jsonl`、`coop_requests.jsonl`、`sop_log.jsonl`、
  `pipeline_audit.log`、`media_hot_cache.json`、`media_hotspots_cache.json`。
- `.gitignore` / `.dockerignore`：补齐数据库、日志、缓存、`.env.*`。
- `LICENSE`：补全 Apache-2.0 第 9 节与 APPENDIX。
- `src/server.ts`：修复路径穿越，移除 `/alphafde.db` 下载路由。
- `src/db/connection.ts`、`src/db/sqlite.ts`：支持 `DB_PATH`。
- `Dockerfile`、`docker-compose.yml`：`npm ci`、健康检查、持久化卷、端口与依赖修正。
- `package-lock.json`：registry 归一到 npmjs。
- 文档：重写 `README.md`、新增 `README_ZH.md`、`SECURITY.md`、`CONTRIBUTING.md`、本报告、CI 工作流。
- 清理：`CLI_DOCKER_SOP.md`、`POLICY_COLLECTION_SOP.md`、`scripts/daily_policy_cron.sh` 中的本机路径与个人称谓。

---

## 7. 发布前剩余事项（建议由所有者完成）

1. 历史体积清理（见第 5 节），这是唯一需要破坏性操作的事项。
2. 在 GitHub 设置中确认 License 识别为 Apache-2.0，补全仓库简介与 topics。
3. 开启 `main` 分支保护，要求 CI 通过后再合并。
4. 确认 `logos/platforms/` 商标素材的使用场景，必要时替换为通用图标。
5. 若公开演示站点仍在线，确认其只使用脱敏数据，且未暴露 `/alphafde.db`。
6. 定期用密钥扫描（GitHub secret scanning / gitleaks）复核新增提交。

---

## 8. 审计方法与限制

- 使用 `git ls-files` 确认跟踪范围；`git rev-list --objects --all` 统计历史对象。
- 使用正则扫描手机号、邮箱、身份证号、常见密钥前缀与私钥头。
- 逐文件人工复核根目录数据文件与文档。
- 未做二进制逆向；`alphafde.db` 以 SQLite 查询与 `.dump` 文本方式检查。
- 本机无 Docker，容器仅做配置级验证，未做镜像构建与运行验证。
- 审计不覆盖 GitHub 远端设置、Actions secrets、域名与部署环境。

---

## 9. 工程基建打磨复核（2026-12-02）

分支：`AlphaFDE/yunguserver-infra-polish`。本轮只做本地修改与本地验证：未提交、未推送、未合并
PR、未改动 GitHub 仓库设置、未调用付费外部接口、未读取或输出任何密钥。

### 9.1 本轮定位并修复的真实缺陷

| 编号 | 类型 | 位置 | 现象（修复前，已实测复现） | 处置 |
| --- | --- | --- | --- | --- |
| P1 | 迁移静默失效 | `src/db/connection.ts` | `ALTER TABLE … ADD COLUMN … DEFAULT (datetime('now'))` 被 SQLite 拒绝（默认值必须是常量），旧库的 `created_at`、`raw_json` 等列永远补不上——原有迁移函数从未真正生效 | 改为常量默认值的 `ADDITIVE_COLUMNS`，时间列由独立的 `ADDITIVE_BACKFILLS` 回填；顺序固定为先补列、再执行 `schema.sql` |
| P2 | 双数据库层（split-brain） | `src/db/sqlite.ts`（已删除） | 两套代码对同一个 `alphafde.db` 使用互不兼容的 schema；首次之后的任何一次运行，`/api/match_board` 都会 500（`no such column: raw_json`） | 删除遗留 `SqliteManager` / `dbManager` 单例，`DatabaseConnection` 成为唯一入口 |
| P3 | 远程可致进程退出 | `src/server.ts` | `GET /screenshots/`、`GET /logos/`（目录路径）直接读目录抛异常退出；畸形百分号编码路径（如 `/%E0%A4%A`）同样终止进程 | 目录返回 404、编码错误返回 400；补 `clientError` 处理与响应流错误处理，进程不再退出 |
| P4 | 无请求体上限与超时 | `src/server.ts` | POST 请求体可无限缓冲 | 1 MiB 上限，超出返回 413；`requestTimeout=30s`、`headersTimeout=15s` |
| P5 | 文档化参数未生效 | `policyRepository.ts`、`radarService.ts`、`matchingEngine.ts` | `urgency`（`skills.md` 写明）、`minDaysLeft`（仓储过滤器）、`benefit`（`skills.md` / UI 筛选项）被声明却从不参与查询 | 落实为 SQL 过滤与 `policyMatchesBenefit()`（与 SQL 判定同语义，并有对照单测） |
| P6 | 写接口假装成功 | `matchingEngine.ts`、`sopStateMachine.ts`、`src/server.ts` | `/api/review` 的 `submit` / `return` 与 `/api/confirm` 的 `escalate` 返回成功但不改状态；未知 action 也返回 200 | 全部动作改为真实状态迁移（→ `待审核` / `待检验`），未知 action 返回 400 |
| P7 | 原始字段丢失 | `policies` / `companies` / `matches` | 通道特有字段（`event_start`、`amount_label`、媒体缩略图等）无对应列，读接口整段丢失 | 新增 `raw_json` 列与 `withRawRecord()` 原样透传，旧库自动回填 |
| P8 | 启动期无校验 | 进程入口 | `PORT=abc`、父目录不可写的 `DB_PATH` 等只在运行中以驱动堆栈暴露 | 新增 `src/config.ts`：启动即校验，以 `[ConfigurationError] …` 退出（exit 1） |
| P9 | 媒体面板暗示不存在的接入 | `src/server.ts`、`index.html` | UI 横幅声称「鉴权头 X-API-Key · 环境变量 `ALLNET_API_KEY`」，但仓库中没有任何代码读取该变量 | 改为如实说明：离线演示数据、未接入外部媒体接口 |

### 9.2 删除的失效/有害脚本

| 文件 | 问题 |
| --- | --- |
| `scripts/build_sqlite_db.py` | 用与后端不兼容的旧 DDL 重建 `alphafde.db`，运行后必然触发 P1/P2 的 500 |
| `scripts/export_static_db.py` | `import server`，该模块在本仓库不存在，必然 ImportError |
| `scripts/fetch_public_events.py` | `from public_events import …`，该模块不存在，必然 ImportError |

替代路径：`npm run db:reset`（`node dist/cli.js db:reset [--force]`）。库中已有审计记录时默认拒绝，
需显式 `--force`。`scripts/daily_policy_cron.sh` 保留为外部管线的包装脚本，已去掉 `set -e`，
保证失败也会写入审计日志，并在文件头说明其调用的管线未随仓库提供。

### 9.3 开发者体验一致化

- `README.md` / `README_ZH.md`：Node 版本要求由 22.5+ 更正为 22.13+（`node:sqlite` 免开关），
  clone 地址更正为本仓库实际地址，环境变量表删除两个从未被读取的变量、补 `ALPHAFDE_HOME`，
  API 表补齐 8 个真实路由并标注 `POST /api/radar`、`POST /api/attract/handover` 返回 501，
  CLI 增补 `db:reset`，目录结构说明与现状对齐。
- `skills.md`：新增运行时范围说明；标注 `/api/public_events_refresh`、`/api/coop_requests` 在
  本仓库不存在，`/api/media_hotspots` 为离线演示数据，审计留痕落在 SQLite 而非 `*.jsonl`。
- `.env.example`：只保留真正生效的 4 个变量。`docker-compose.yml`：移除废弃的 `version` 字段与
  无人读取的 `AUTO_CRON`。
- `package.json`：新增 `typecheck`、`lint`、`check`、`watch`、`db:reset` 脚本与
  `engines.node >= 22.13.0`；新增 ESLint 9 flat config。
- `.github/workflows/ci.yml`：矩阵改为 22.x / 24.x，步骤为 `npm ci` → lint → typecheck → build →
  `git diff --exit-code -- alpha_db.js`（生成物漂移检查）→ test。

### 9.4 验证记录（真实命令与退出码）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `npm run typecheck` | 退出码 0（`tsc --noEmit`，strict） |
| Lint | `npm run lint` | 退出码 0（ESLint 9） |
| 构建 | `npm run build` | 退出码 0（`tsc` + 同步 `alpha_db.js`，无漂移） |
| 测试（Node 24） | `npm test` | 44/44 通过，退出码 0（Node 24.21.0） |
| 测试（Node 22） | `npx node@22 dist/test.js` | 44/44 通过，退出码 0（Node 22.23.5，验证 engines 下限） |
| 全量门禁 | `npm run check` | 退出码 0 |
| 旧库就地升级 | 测试套件 `legacy database upgrade` | 2/2 通过：分别用去掉 `raw_json` 的旧 `schema.sql` 与旧 Python 构建器的 DDL 造库，服务读取、写入、审计、看板全部正常 |
| 崩溃回归 | 测试套件 `http` | 畸形编码 400、目录 404、超限 413，进程保持存活 |
| 路由真实性 | 本地实跑 | `/api/public_events_refresh` 404、`/api/coop_requests` 404、`/api/media_hotspots` 200 且 `items[].is_sample=true` |

本轮未做：Docker 镜像实跑（本机无 Docker CLI）、GitHub Actions 实跑（仅本地等价命令）、
历史体积清理（破坏性操作，仍属第 7 节所有者事项）。