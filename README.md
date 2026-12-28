# 原型html托管平台

[![持续集成检查](https://github.com/lin96008-maxlin/prototype-html-hosting-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/lin96008-maxlin/prototype-html-hosting-platform/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-16a34a.svg)](./LICENSE)
[![Next.js 16](https://img.shields.io/badge/Next.js-16-111827.svg)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-087ea4.svg)](https://react.dev/)


一个面向各行业产品经理、设计师和产品团队的开源原型资产托管平台。

在 Vibe Coding（自然语言协同编程）时代，产品经理会快速产出大量 HTML 原型、AI 生成页面和可交互演示；传统工作中也仍有大量 Axure 导出的 HTML 文件夹。文件如果长期散落在本地、网盘和聊天记录中，版本、访问入口、权限和复用价值都会迅速失控。

原型html托管平台把这些文件产物转化为可持续管理的团队资产：统一上传、自动生成首页预览图、在线访问、版本更新、链接分享、访问密码、团队内公开共享、公开广场和使用数据统计。

**在线体验：** [https://www.pm-vibe.com/demo](https://www.pm-vibe.com/demo)

![登录与产品定位](./docs/images/01-login.png)

## 平台价值

- **统一管理 Vibe 产物**：集中保存 AI IDE、代码智能体和各类原型工具生成的 HTML 产物，不再依赖个人电脑和临时链接。
- **兼容传统 Axure 工作流**：支持上传单 HTML、ZIP、RAR 或项目文件夹，可识别根目录中的 `index.html` 或 `preview.html`。
- **让评审链接长期稳定**：原型更新后访问入口保持不变，减少“请以最后一个压缩包为准”的沟通成本。
- **控制分享边界**：可开启或关闭分享、设置截止时间和访问密码，适合客户演示、方案评审和跨团队协作。
- **沉淀团队知识资产**：个人原型可在部门内共享，也可进入公开广场，方便同事检索、参考和复用。
- **具备基础治理能力**：提供部门、人员、角色、业务分类、存储配额、访问量和登录日志管理。

## 功能截图

### 原型资产工作区

以分组、卡片或列表管理原型，查看首页预览、公开状态、分享状态、访问量和更新时间。

![原型资产工作区](./docs/images/02-projects.png)

### HTML、压缩包与 Axure 文件夹上传

支持拖放单 HTML、ZIP、RAR 或完整项目文件夹。Axure 导出内容可直接以压缩包或文件夹方式上传。

![上传原型](./docs/images/03-upload.png)

### 分享、访问密码与有效期

为每个原型单独生成分享链接，可配置截止时间和访问密码，并一键复制完整分享信息。

![分享与访问控制](./docs/images/04-sharing.png)

### 团队内原型共享

登录用户可在「部门原型」查找全公司原型并查看真实首页截图。上传前请检查截图中的业务信息。勾选「仅看有权限的」可只显示可操作的原型。

点击未授权原型或「申请查看」即可申请单个原型的长期协作权限。上传者和管理该原型所属部门的管理员会收到站内信，已绑定钉钉的用户还会收到工作通知。无人可审批时由超级管理员接收。首个决定生效，通过、拒绝和撤销都会通知申请人。通过后可使用普通成员功能，包括下载、设置分享、文档与团队批注。上传者和管理者可从「授权管理」撤销个人授权，部门权限不受影响。

升级时先暂停旧版应用进程，执行 `npm run migrate` 应用 0034 迁移，再启动新版应用。迁移会把原有批注钉钉任务队列改名为 `inbox_dingtalk_jobs` 并保留待发任务。

![团队原型库](./docs/images/06-team-library.png)

### 公开广场

将允许公开的原型按业务分类汇总，支持检索和按最近更新、访问最多排序。

![公开广场](./docs/images/05-square.png)

### 组织、角色与配额

维护部门树、人员角色、账号状态、密码状态和个人存储配额。

![组织与人员管理](./docs/images/07-organization.png)

### 平台数据与运行状态

查看原型 PV、UV、上传与更新次数、访问排行、磁盘预算、备份状态和登录日志。

![平台数据](./docs/images/08-analytics.png)

## 主要特性

| 领域 | 能力 |
| --- | --- |
| 原型接入 | 单 HTML、ZIP、RAR、项目文件夹；支持 `index.html` 与 `preview.html` 入口 |
| 在线访问 | 原型文件及相对路径资源同域访问，自动生成 WebP 首页截图 |
| 资产管理 | 分组、业务分类、搜索、卡片/列表视图、版本历史、下载与删除 |
| 分享控制 | 独立分享链接、开关、截止时间、访问密码、分享信息复制 |
| 团队协作 | 我的原型、部门原型、公开广场、部门范围管理 |
| 权限模型 | 超级管理员、管理员、普通用户三级角色 |
| 平台治理 | 邀请码注册、部门人员、账号状态、强制改密、存储配额 |
| 数据统计 | PV、UV、上传/更新次数、原型排行、登录日志、磁盘预算 |
| 运维保障 | 健康检查、Docker Compose、Caddy HTTPS、Restic 数据库备份与隔离恢复验证 |

## 技术方案

| 组件 | 职责 |
| --- | --- |
| **Next.js 16 + React 19 + TypeScript** | 管理端、原型访问页和服务端 API |
| **PostgreSQL 16** | 账号、部门、权限、原型元数据、访问量和日志 |
| **本地持久化磁盘** | HTML 原型文件、关联静态资源和 WebP 首页截图 |
| **Caddy** | 按域名转发，并自动申请和续期 HTTPS 证书 |
| **Docker Compose** | 一次启动应用、PostgreSQL、Caddy 网关和备份服务 |
| **Restic** | 本机保存最近 7 个 PostgreSQL 每日备份；失败自动重试，并支持定期隔离恢复验证 |
| **阿里云云备份** | 在云厂商侧对服务器文件做异地备份，其中可包含原型文件、预览图和本机备份仓库 |
| **Vitest + Playwright** | 单元测试、接口验证和端到端流程检查 |

```mermaid
flowchart LR
    U["产品经理 / 评审人员"] --> C["Caddy\n域名与 HTTPS"]
    C --> A["Next.js 16\n页面与 API"]
    A --> P[("PostgreSQL 16\n业务数据与文件路径")]
    A --> D[("持久化磁盘\nHTML / 静态资源 / WebP")]
    B["备份容器"] -->|pg_dump| P
    B --> R[("Restic 仓库\n最近 7 个每日备份")]
    Y["阿里云云备份\n或其他云备份服务"] -.异地备份.-> D
    Y -.异地备份.-> R
```

### 数据存储边界

HTML 原型内容**不写入数据库字段**。PostgreSQL 只保存账号、权限、原型名称、业务信息、访问统计和文件路径；HTML、JavaScript、CSS、图片等原型文件，以及自动生成的 WebP 预览图，存放在服务器持久化卷中。

这种设计避免大文件挤占数据库，也方便对文件资产和数据库采用不同的备份策略。项目可部署到阿里云、腾讯云、华为云或其他能够运行 Docker 的 Ubuntu 云服务器。

Restic 负责本机 PostgreSQL 日常备份；原型文件和预览图建议使用阿里云云备份、云硬盘快照或其他云厂商文件备份服务做异地保护。云备份需要在对应云厂商控制台单独开通，本仓库不会自动创建或绑定任何云账号资源。

## 目录结构

| 路径 | 用途 |
| --- | --- |
| `src/` | 页面、组件、服务端 API 和核心业务逻辑 |
| `database/` | PostgreSQL 数据库迁移脚本 |
| `deploy/` | Dockerfile、Docker Compose 与 Caddy 部署配置 |
| `config/` | ESLint、Vitest 与 Playwright 工具配置 |
| `docker/`、`scripts/` | 容器启动、数据库初始化和 Restic 备份脚本 |
| `tests/` | Playwright 端到端测试及测试素材 |
| `docs/` | 部署、备份说明和功能截图 |
| `.github/` | 持续集成、贡献指南和安全说明 |
| 根目录配置文件 | Next.js、TypeScript、npm 和环境变量模板 |

仓库不包含 `node_modules`、构建产物、数据库文件、上传内容或任何真实环境密钥。

## 本地体验

环境要求：Node.js 22、npm。

```bash
npm ci
npm run dev
```

打开 `http://localhost:3000/login`：

- 演示账号：`admin`
- 演示密码：`Prototype@123`

未配置 PostgreSQL 时，本地开发环境使用内存演示数据，重启后会恢复初始状态。演示账号只用于本地体验，生产环境不会启用演示模式。

## Docker 部署

环境要求：Ubuntu 云服务器、Docker Engine、Docker Compose 插件、已解析到服务器的域名。

1. 基于 `.env.example` 创建 `.env`。
2. 分别生成数据库密码、会话签名密钥、分享密码加密密钥、Restic 仓库密码和首位管理员密码。
3. 修改域名与管理员信息，禁止沿用示例值。
4. 启动应用、数据库、网关和备份服务：

```bash
docker compose -f deploy/compose.yml --profile standalone-proxy up -d --build
```

默认站点前缀为 `/manage`：

- 管理端：`https://你的域名/manage`
- 公开原型：`https://你的域名/manage/project/{code}`
- 分享原型：`https://你的域名/manage/share/{code}`

`NEXT_PUBLIC_BASE_PATH` 在构建时和运行时必须保持一致。详细步骤见 [部署说明](./docs/部署说明.md)、[自动部署说明](./docs/自动部署说明.md)、[同域路径接入说明](./docs/同域路径接入说明.md) 和 [备份与恢复说明](./docs/备份与恢复说明.md)。

## 版本历史与 AI 变更分析

「我的原型」和「部门原型」的「版本历史」可打开每次上传的版本。历史文件占用项目负责人的存储配额。已有原型在升级后以当前留存的文件作为 v1。

### 负责人和锁定开发版本

原型上传人或部门管理员可以在「我的原型」或「部门原型」的原型操作栏点击「负责人」配置项目负责人。弹窗会显示当前负责人，未配置时默认预选上传人。点击「添加负责人」后，可按部门筛选、搜索并多选平台内在职员工，再点击「保存负责人」。首次保存负责人时，当前最新版本会自动成为开发基线，后续上传的新版本仍可继续编辑和保存。

负责人或部门管理员可以在历史版本列表中申请锁定或更换开发版本。除申请人外的待确认负责人会收到站内信，已绑定钉钉的负责人还会收到钉钉工作通知。申请人自动视为已确认，其他负责人可以确认或拒绝，任一负责人拒绝会使本次请求失败。所有待确认负责人完成确认后，目标版本成为开发版本，并向全部负责人发送结果通知。

有待确认请求时，登录后会弹窗提示，可以勾选多条请求批量确认，也可以关闭弹窗稍后处理。锁定开发版本后，工作区预览、公开链接、分享链接和评审入口都按锁定版本展示。负责人或有编辑权限的人仍可继续上传新版本。

超级管理员可在「系统配置 → AI 助手配置」选择服务商和模型，测试连接并保存。Codex 使用 OpenAI 开放平台的 API Key。DeepSeek 和 Codex 分别保存模型并加密存储密钥。已有部署的 `DEEPSEEK_API_KEY` 可继续作为 DeepSeek 的初始密钥。新原型默认开启 AI 变更分析，原型上传人或部门管理员可在「版本历史」调整开关。更新会把提取的界面、文案、说明、弹窗、交互及布局证据发送给当前服务。切换服务商后，各项目需要重新开启分析。

报告记录默认隐藏的弹窗、操作入口和可识别的触发关系，并对比页面区块顺序、布局声明及响应式条件。随原型打包并由页面直接引用的本地脚本和样式可作为证据文件。动态显示条件及浏览器中的实际布局需要结合原型核对。项目负责人可对已有报告点击「重新分析」。

## 团队标注

从「我的原型」「部门原型」或「版本历史」进入团队评审。有项目访问权限的成员可查看服务端保存的标注和图片，作者可编辑或删除。新版会显示早期版本的标注及来源。此前保存在浏览器中的标注，可从「打开原始预览」查看和导出。

部署时先应用数据库迁移，再设置 `PROTOTYPE_TEAM_ANNOTATIONS_ENABLED=true`。管理站点与原型预览需使用不同的浏览器源，预览网关继续对 `/project/` 和 `/version-viewer/` 提供访问。

## 在原型中阅读 PRD

团队原型的「项目 PRD」优先显示项目文档中最新的 Markdown `prd.md`，尚未创建时显示上传快照。维护正文和历史版本请打开「项目文档」。历史版本和外部分享使用各自的上传快照，模板广场展示模板包内的 PRD。

桌面评审时可拖动原型与 PRD 之间的分隔条，也可聚焦分隔条后使用左右方向键。窄屏使用顶部按钮切换。选择「复制 Markdown」可获取当前正文，复制项目文档时图片会内嵌。同步到本地模板时，替换模板目录中的 `prd.md` 后重新构建。

## 钉钉更新通知

用户在「个人中心」绑定企业钉钉账号后，可在「我的原型」或「部门原型」关注原型。发布新版后，钉钉应用发送带版本历史链接的工作通知。取消关注或解绑会停止后续通知，发送时会再次检查用户的原型访问权限。

在钉钉开放平台创建企业内部应用，按应用可见范围向需要绑定的组织成员开放。超级管理员进入「系统配置 → 钉钉配置」，填写 Client ID、Client Secret 和 AgentId。测试连接用于验证应用凭据。保存后，应用密钥加密写入数据库。已有从环境变量接入的部署请在升级后把原应用凭据录入此页。

在钉钉登录设置中登记页面显示的授权回调地址。配置个人身份读取权限 `Contact.User.Read`、按 UnionID 获取组织用户及发送工作通知的权限。发给用户的版本链接使用平台的 `MANAGE_URL`，该地址需能从用户的钉钉客户端访问。[用户授权说明](https://open.dingtalk.com/document/orgapp/tutorial-obtaining-user-personal-information) · [根据 UnionID 获取用户](https://open.dingtalk.com/document/orgapp-server/query-a-user-by-the-union-id) · [发送工作通知](https://open.dingtalk.com/document/orgapp/asynchronous-sending-of-enterprise-session-messages)

## 钉钉扫码登录

应用数据库迁移后，超级管理员可在「系统配置 → 钉钉配置」启用钉钉扫码登录。登录和个人中心绑定共用钉钉授权回调。请确认企业应用的可见范围及通讯录授权范围适用于自助开户的成员。首次扫码的成员可自行选择平台部门，并获得该部门的普通成员权限。

已绑定用户扫码后直接登录。首次扫码的用户确认用户名和部门，提交时自动创建并绑定普通账号。手机号为选填资料。如需预填钉钉手机号，请在钉钉应用中配置个人手机号读取权限 `Contact.User.mobile`。已有平台账号的用户可先用原账号登录，再到个人中心绑定钉钉。[钉钉网页授权文档](https://open-dingtalk.github.io/developerpedia/docs/develop/permission/token/browser/get_user_app_token_browser/)

## 原型更新邮件

个人资料暂时隐藏邮箱设置。此前已保存通知邮箱的用户，仍可收到所关注原型的新版邮件。取消关注即可停止接收该原型的更新通知。

在服务端 `.env` 填写 `SMTP_HOST` 和发件地址 `SMTP_FROM`。需要 SMTP 认证时同时填写 `SMTP_USER`、`SMTP_PASSWORD`。端口 `SMTP_PORT` 默认为 `587`，使用 STARTTLS，端口 `465` 使用直接 TLS。服务重启后读取配置；待发邮件保存在数据库中。邮件链接使用 `MANAGE_URL`，收件人需要能访问该地址。[SMTP 配置文档](https://nodemailer.com/smtp)

## MCP 接入

本机需要 Node.js 22 及 npm。登录后打开「MCP 接入」，生成 Token，选择 Codex 或 Cursor，填写工作区并复制配置。将设置合并到用户级客户端配置，重载客户端，再用 `prototype_get` 检查连接。Codex 需要绝对工作区路径。提供 MCP 工作区范围的 Cursor 客户端可使用当前打开的目录。

通过 AI 发布原型时，指定工作区内的 HTML、ZIP、RAR 或静态产物目录。更新原型时先查询当前版本，再发布指定文件或目录。MCP 接受最多 50 MiB 的文件与解压后内容，发布时也会检查现有存储配额。

- 用 `prototype_list` 按名称、归属部门或标签查找有权访问的原型，再用 `document_list` 查看项目文档。列表返回 `nextOffset` 时，可将其作为下一次调用的 `offset`。
- 用 `prototype_versions` 查看原型版本。向 `prototype_get` 传入 `version` 可获取对应版本的预览和 AI 变更报告。向 `document_get` 传入 `version` 可读取旧版正文，再用 `document_image_get` 读取该版本的图片附件。
- `document_create` 和 `document_update` 接受 Markdown、HTML、链接和图片。Markdown 和 HTML 使用 `sourcePath`。链接使用 `format: "link"`、`name` 和 `externalUrl`。多图通过 `imagePaths` 按显示顺序传入，最多 20 张，单张 5 MiB，合计 50 MiB。链接和图片可填写 `description`，更新时使用当前版本作为 `expectedVersion`。

已接入旧版连接器的客户端可从「MCP 接入」重新复制配置并重载客户端，以加载新工具。
「MCP 接入 → 使用说明」包含首次连接步骤、可复制的提问示例和常见问题。

MCP 需要 PostgreSQL 和不同来源的 HTTPS `MANAGE_URL` 与 `DEMO_URL`。网关在管理入口将 `project/`、`share/` 与 `version-viewer/` 转到预览入口，在预览入口仅开放这些路径。使用已有 Nginx 的 IP 部署可参考 [Nginx 配置示例](./deploy/nginx-ip-mcp.conf.example)，并用 `APP_HOST_BIND=127.0.0.1` 和 `APP_HOST_PORT=18082` 将应用绑定到网关的本机上游。应用构建会打包并发布固定版本的连接器。

## 质量检查

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

GitHub Actions 会在推送和 Pull Request 时自动执行代码规范、类型、单元测试和生产构建检查。服务器部署由使用者根据自己的域名、网络和密钥环境独立配置。

## 安全说明

- 不要提交 `.env`、数据库文件、SSH Key、真实域名、客户原型或生产数据。
- 生产环境必须使用独立随机密码，不要使用 README 中的演示账号密码。
- 分享密码在数据库中采用加密字段保存，登录密码采用不可逆哈希保存。
- 建议定期执行 Restic 隔离恢复验证，而不仅仅检查“备份任务成功”。
- 安全问题请按 [安全说明](./.github/SECURITY.md) 私下报告。

## 参与贡献

欢迎产品经理、设计师和开发者通过 Issue 提交使用场景、功能建议和问题反馈。提交代码前请阅读 [贡献指南](./.github/CONTRIBUTING.md)。

## 开源许可

本项目使用 [MIT License](./LICENSE)。你可以学习、修改和二次开发，但请自行评估生产部署、安全与数据合规要求。
