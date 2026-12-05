<p align="center">
  <img src="screenshots/AlphaFDE_logo.jpg" alt="Alpha-FDE" width="96" />
</p>

# AlphaFDE Studio — 云谷政策雷达

**面向科技园区与孵化器的政策匹配与企业服务流水线。**

[English](README.md) | 中文

由 [Alpha-FDE](https://github.com/Alpha-FDE) 维护 · 产品站点：[alphafde.cn](https://alphafde.cn)

---

## 定位

云谷政策雷达把分散的公开政策整理成一条可审计的服务流水线，为编制极小的园区企服团队回答两个问题：

1. 对某一家企业，当前有哪些政策、公开活动、平台规则与园区资源真正适配？
2. 当某个申报窗口即将关闭时，应当优先联系哪几家企业？

系统不代企业申报，也不自动发送消息。它只生成经专员复核的触达草稿，每一次外发都由人工确认。

本仓库中的数据为**脱敏演示数据**。企业主体为合成样例，政策条目整理自公开渠道。
具体条件、额度与时限请以官方原文及受理窗口为准。

---

## 核心能力

- **三态匹配** —— `符合` / `待核验` / `排除`，每一项都给出依据、缺口与已确认的来源字段。
- **六类雷达通道** —— 政府政策、公开活动、平台规则、阿里服务、园区服务、机构服务。
- **生命周期治理** —— `active` / `superseded` / `expired`，被替代与窗口关闭的条目自动隐藏。
- **截止日驱动触达** —— 窗口临近时反向锁定符合条件的企业，让最小团队先做最要紧的事。
- **五步 SOP** —— 发送 → 企业接受 → 申请提交 → 办理中 → 已通过，带状态机与审计留痕。
- **双向收益视图** —— 同时标注对园区（`helps_park`）与对企业（`helps_enterprise`）的价值。
- **面向 Agent 的 API** —— JSON 接口与 `skills.md` 契约，可直接挂载到 AI Agent。

---

## 架构

```
index.html                  浏览器工作台（静态模式，sql.js 浏览器内 SQLite）
        │
        ├── src/client/     TypeScript 客户端数据层
        │
src/server.ts               原生 Node HTTP 服务（不依赖 Web 框架）
        ├── services/       匹配引擎、雷达、看板、SOP 状态机
        ├── repositories/   政策 / 企业 / 匹配 / 审计仓储
        └── db/             node:sqlite 连接、schema 与播种
                │
                ├── static_db.json   种子数据（首次启动读取）
                └── alphafde.db      运行时 SQLite 库（自动生成，已 git 忽略）
```

- 运行时：Node.js 22.5+（`node:sqlite`）、TypeScript 5.9，无生产依赖。
- 存储：原生 SQLite。数据库缺失时自动创建，并从 `static_db.json` 播种。
- 静态模式：`index.html` 完全在浏览器内运行，无需后端。

---

## 快速启动

### 环境要求

- Node.js 22.5 及以上（建议 Node 24；早期 22.x 需以 `--experimental-sqlite` 启用 `node:sqlite`）
- npm 10 及以上
- Docker 24+ 与 Docker Compose v2（可选，用于容器部署）

### 本地运行

```bash
git clone https://github.com/Alpha-FDE/AlphaFDE-Studio.git
cd AlphaFDE-Studio
npm ci
npm run build
npm start
```

打开 `http://127.0.0.1:8766/`。

运行测试：

```bash
npm test
```

### Docker

```bash
docker compose up -d --build
# http://127.0.0.1:8766/
```

SQLite 数据库持久化在 `radar-data` 卷的 `/data/alphafde.db`。
健康检查使用 Node 内置 `fetch` 探测 `/api/health`，无需额外安装镜像包。

### 静态模式

直接打开 `index.html`，或用任意静态服务器托管仓库根目录。
该模式使用 `static_db.js` 种子，专员操作保存在浏览器本地存储中。
首次加载需要联网从 CDN 获取 `sql.js`。

---

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8766` | HTTP 监听端口 |
| `HOST` | `0.0.0.0` | HTTP 绑定地址 |
| `DB_PATH` | `./alphafde.db` | SQLite 文件路径；缺失时自动创建并播种 |
| `ALLNET_API_KEY` | 空 | 可选媒体热点增强；留空即关闭 |
| `TIKHUB_API_KEY` | 空 | 可选媒体热点增强；留空即关闭 |

本地覆盖时复制 `.env.example` 为 `.env`。切勿提交 `.env`。

---

## API

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET | `/api/health` | 健康探针与记录数 |
| GET | `/api/dashboard` | 运营看板汇总 |
| GET | `/api/policy_radar?channel=` | 按通道查询雷达条目 |
| GET | `/api/policy_match?company_id=` | 单企业匹配结果 |
| GET | `/api/policy_match_for?radar_id=&benefit=` | 单条目下的适企清单 |
| GET | `/api/company_profile?company_id=` | 企业画像与材料状态 |
| POST | `/api/sop` | 推进匹配项的 SOP 状态机 |
| GET | `/skills.md` | Agent 技能契约 |

---

## CLI

```bash
node dist/cli.js list [channel]        # 政策雷达清单
node dist/cli.js companies             # 企业底账
node dist/cli.js match <company_id>    # 单企业匹配与 SOP 状态
node dist/cli.js stats                 # 看板统计
```

---

## 数据与隐私

- `static_db.json` 与 `static_db.js` 是随仓库发布的演示种子。企业名称、联系人与电话号码均为合成数据，
  电话号码已脱敏（如 `138****8001`）。
- `alphafde.db`、`*.jsonl`、`pipeline_audit.log` 与媒体缓存属于运行期产物，已被 git 忽略，
  在本地重新生成，严禁写入真实企业数据。
- 除非具备合法依据与数据留存制度，请勿用真实企业记录部署本项目。公开演示刻意不包含任何个人数据。

---

## 目录结构

```
src/            TypeScript 服务、services、repositories 与数据库层
scripts/        数据构建、导出与抓取工具
policies/       政策条目的 Markdown 源笔记
screenshots/    文档使用的产品截图
logos/          品牌与平台标识
index.html      静态工作台
docs/           发布就绪度与项目文档
```

---

## 安全

请通过本仓库的 GitHub Security Advisories 私下报告漏洞。
安全报告请勿提交公开 issue。详见 [SECURITY.md](SECURITY.md)。

---

## 许可证

Apache License 2.0，详见 [LICENSE](LICENSE)。

---

## 链接

- 组织：[github.com/Alpha-FDE](https://github.com/Alpha-FDE)
- 产品：[alphafde.cn](https://alphafde.cn)
- 开源发布就绪度报告：[docs/OPEN_SOURCE_READINESS.md](docs/OPEN_SOURCE_READINESS.md)