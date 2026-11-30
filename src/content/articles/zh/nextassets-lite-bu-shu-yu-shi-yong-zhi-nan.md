---
title: NextAssets Lite 开源：分布式资产测绘平台的部署与使用指南
description: Gh0xE9 正式开源 NextAssets Lite。本文介绍它解决什么问题、架构如何组成，并用一次真实的本地部署，从建项目、下任务到看结果，完整走一遍。
pubDate: 2026-11-29
tags:
  - 网络安全
  - NextAssets
  - 资产测绘
lang: zh
---

Gh0xE9 已将 NextAssets 的 Lite 版本以 MIT 协议开源：[github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)。

NextAssets 是一个面向安全从业者的自动化资产发现与管理平台。它把"扫描器分散在各地、结果散落在各个文件里"这件事收拢成一条链路：在 Web 界面里建项目、下发任务，任务通过消息队列分发到任意多台扫描节点，结果回流到平台后自动去重、按项目和任务归档，再用一套查询语法检索。

本文基于仓库 `main` 分支提交 `5ab5a7d`。文中所有截图都来自我们在一台测试机上的实际部署：一个平台、三个扫描节点，扫描对象是同一台机器上专门启动的几个测试服务（nginx 站点、Python HTTP 服务、Redis），全部位于本机回环地址 `127.0.0.11–13`，没有扫描任何外部目标。

> NextAssets 只能用于已获授权的安全测试、资产测绘与教学。请在目标的书面授权范围内使用。

## 它解决什么问题

做外部攻击面梳理或 SRC 资产监控时，常见的痛点有三个：

- **扫描分散**：不同地区、不同出口的 VPS 各跑各的，结果要手工合并。
- **重复与噪音**：同一个 IP、同一个端口被多次扫到，没有统一的去重和来源记录。
- **难以复盘**：哪个任务发现了哪项资产、用了什么参数、日志在哪，事后很难追溯。

NextAssets 的做法是"平台 + 分布式探针"：平台负责项目、任务、结果与配置；扫描节点只负责执行，执行完把结果通过 NATS JetStream 发回平台。资产全局去重，但会保留"由哪些任务发现"的关联。

## 架构

| 组成 | 说明 |
|---|---|
| 平台后端 | Go（Gin + GORM），前端构建产物通过 `embed` 打包进同一个二进制，默认监听 8080 |
| 前端 | React 18 + Ant Design + Vite |
| 存储 | PostgreSQL 16（资产、任务、项目、设置），Redis 7（看板缓存、任务日志尾读） |
| 消息 | NATS 2 JetStream，三条流：`SCAN_TASKS`、`SCAN_RESULTS`、`NODE_EVENTS` |
| 扫描节点 | `nextassets_scanner agent`，双引擎：自研 NextAssets 引擎（端口扫描 / HTTP 探测 / 截图 / GeoIP）与嵌入式 fscan SDK（服务识别 / 弱口令 / POC） |
| 弹性节点 | 可选，填入腾讯云 AK/SK 后可在界面一键开通或销毁 CVM 扫描节点 |

任务的流转过程是：

1. 在界面创建任务，平台写入 `scan_tasks`，再把任务发布到 `scan.tasks.<节点ID>`。未指定节点时，自动分配给第一个在线节点。
2. 节点订阅自己的任务主题，执行扫描，把资产、漏洞、日志、进度逐条发布到 `scan.results.<任务ID>`。
3. 平台消费结果：资产按哈希去重入库并关联任务，漏洞入库，日志逐行落库，任务结束后标记完成。
4. 节点每隔一段时间发送带 Token 的心跳，平台据此显示在线状态。

所有业务配置（云凭证、AI 助手、默认扫描参数、扫描节点镜像、公网 NATS 地址）都存放在数据库的 `system_settings` 表里，直接在"系统设置"页面修改，不需要配置文件。

## Lite 与 SaaS 版

仓库开源的是 Lite（轻量）版，"关于"页面写得很清楚：它面向个人研究者和小团队，开箱即用，包含分布式扫描、双引擎、项目 / 任务 / 资产全链路管理、腾讯云弹性节点和可视化配置。多租户、扫描流程编排、报告中心、RBAC 等企业能力只在完整版提供。按 README 的说明，SaaS 版另外支持自动化 POC 验证和面向海量资产重写过的查询后端。

![关于页面](/images/articles/nextassets-lite/18-about.png)

## 部署

### 方式一：Docker Compose（仓库推荐）

README 给出的方式只需要 Docker 和 Compose 插件：

```bash
git clone https://github.com/Gh0xE9/NextAssets.git
cd NextAssets
docker compose up -d
```

启动后访问 `http://localhost:18080`。首次启动会自动建表、建索引。Compose 会拉起 PostgreSQL、Redis、NATS 和平台后端；本机扫描节点在 `agent` profile 里，需要时用 `docker compose --profile agent up -d` 启动。

宿主机端口映射如下：

| 服务 | 宿主机端口 | 用途 |
|---|---|---|
| 平台 Web | 18080 | 界面与 API |
| NATS | 14222 | 外部扫描节点回连 |
| PostgreSQL | 15432 | 本地调试，生产可删除 |
| Redis | 16379 | 本地调试，生产可删除 |

> 注意：截至提交 `5ab5a7d`，仓库里缺少两份源码：`backend/wire_gen.go` 和扫描器的 `scanner/biz/scanner/` 包，二者都被各自目录的 `.gitignore` 规则排除了。因此从源码构建镜像暂时会失败，Docker Hub 上也还没有 `gh0xe9/nextassets-*` 镜像。上游补齐后，上面的命令即可直接使用。

### 方式二：不使用 Docker 的手动部署（本文实测）

测试机没有 Docker，所以我们按组件逐个启动，全部只监听 `127.0.0.1`。环境：Debian、Go 1.27、Node 22、pnpm 10。

**1. 基础设施**

```bash
sudo apt-get install -y postgresql redis-server libpcap-dev chromium
sudo service postgresql start && sudo service redis-server start
sudo -u postgres psql -c "CREATE USER nextassets WITH PASSWORD '请改成强密码';" \
                      -c "CREATE DATABASE nextassets OWNER nextassets;"

# NATS：从 github.com/nats-io/nats-server/releases 下载 nats-server，开启 JetStream，仅监听本机
nats-server -a 127.0.0.1 -p 4222 -js -sd ./nats-data -m 8222
```

**2. 构建前端并嵌入后端**

```bash
cd frontend && pnpm install --frozen-lockfile && pnpm run build
cd ../backend && rm -rf dict && cp -r ../frontend/dist dict
```

**3. 构建并启动平台**

在上游补交 `wire_gen.go` 之前，需要自己补上它。`wire.go` 只声明了两个构造函数，手写等价实现即可（我们测试时，`wire v0.6.0` 依赖的旧版 `x/tools` 在 Go 1.27 下无法编译）。在 `backend/` 下新建 `wire_gen.go`：

```go
//go:build !wireinject

package main

import (
	v1 "github.com/Gh0xE9/NextAssets/backend/api/v1"
	"github.com/Gh0xE9/NextAssets/backend/biz/service"
	data "github.com/Gh0xE9/NextAssets/backend/db"
	"gorm.io/gorm"
)

func InitAssetHandler(db *gorm.DB) *v1.AssetHandler {
	return v1.NewAssetHandler(service.NewAssetService(data.NewAssetRepo(db)))
}

func InitDashboardHandler(db *gorm.DB) *v1.DashboardHandler {
	return v1.NewDashboardHandler(service.NewAssetService(data.NewAssetRepo(db)))
}
```

然后构建并启动：

```bash
go build -o nextassets .
NEXTASSETS_SERVER_PORT=18080 \
NEXTASSETS_MYSQL_HOST=127.0.0.1 NEXTASSETS_MYSQL_PASSWORD='你的密码' \
NEXTASSETS_REDIS_HOST=127.0.0.1 \
NEXTASSETS_NATS_URL=nats://127.0.0.1:4222 \
GIN_MODE=release ./nextassets
```

看到"服务器启动成功"、"NATS 连接成功"、"scan.results 消费者已启动"三行日志，说明平台已就绪。

> 环境变量名里虽然写着 `MYSQL`，实际连接的是 PostgreSQL，这是历史命名。另外，当前代码没有使用 `NEXTASSETS_SERVER_HOST`，后端总是监听所有网卡。测试中我们把 `main.go` 末行改成了 `r.Run(host + ":" + port)`，让它只监听本机。公网部署请务必用防火墙限制 18080。

**4. 扫描节点**

节点需要 CGO（libpcap），GeoIP 识别要另外下载 MaxMind GeoLite2 数据库（`GeoLite2-City.mmdb` / `GeoLite2-ASN.mmdb`），通过 `GEOLITE_CITY_PATH`、`GEOLITE_ASN_PATH` 指定路径；不提供也能运行，只是国家 / 地区显示为 unknown。

```bash
cd scanner && CGO_ENABLED=1 go build -o nextassets_scanner .
NEXTASSETS_NATS_URL=nats://127.0.0.1:4222 \
NEXTASSETS_NODE_ID=<节点ID> NEXTASSETS_NODE_TOKEN=<节点Token> \
FSCAN_POC_PATH=../fscan/webscan/pocs \
./nextassets_scanner agent
```

节点 ID 和 Token 在下一节的"分布式节点"页面创建。由于内置引擎的源码目前不在仓库中，我们测试时只编译出了 fscan 引擎可用的节点，下文的扫描都使用 fscan 引擎。

## 使用流程

### 1. 添加扫描节点

进入"分布式节点"，点击"添加节点"，填写名称和区域。平台生成节点 ID 和 Token，Token 只在创建时显示一次。如需更换，使用"重置 Token"，旧 Token 立即失效。

我们创建了三个节点，分别以 `scanner-node-01/02/03` 的主机名启动。节点上线后，列表会显示在线状态、出口 IP、版本、活跃任务数和最后心跳时间。页面下半部分是腾讯云弹性节点：在系统设置里填好凭证后，选区域、规格和数量即可一键开通，云主机会通过 cloud-init 自动安装 Docker 并以节点身份回连平台。

![分布式节点](/images/articles/nextassets-lite/13-nodes.png)

### 2. 创建项目

"项目管理"是组织任务的入口。项目只有名称和描述两个字段，可以切换块状或列表视图。我们建了两个项目："本地演示环境 - Demo Lab"放三个单目标任务，"内网资产盘点 - Demo"放一个覆盖三台主机的汇总任务。

![项目列表](/images/articles/nextassets-lite/02-projects.png)

### 3. 新建扫描任务

在项目详情页点击"创建任务"，或在"扫描任务"页点击"新建扫描"，都会打开一个三步向导。

**第一步：目标。** 每行一个，可以混合粘贴 IP、网段、域名和 URL，向导会实时统计各类目标的数量；URL 会自动提取域名，无法识别的输入会单独计数并在提交时忽略。

![新建扫描：目标](/images/articles/nextassets-lite/07a-task-wizard-targets.png)

**第二步：参数。** 先选择引擎（NextAssets 或 fscan），再设置端口（常用 Web、Top1000、全端口、数据库、内网常见或自定义）、并发线程、超时和标签。NextAssets 引擎可以单独开关弱口令检测和网站截图；fscan 引擎有扫描模式、Web 超时、代理和 POC 过滤等选项。

![新建扫描：参数](/images/articles/nextassets-lite/07b-task-wizard-params.png)

**第三步：确认。** 填写任务名称，选择目标节点（默认"自动分配"给第一个在线节点）和所属项目，核对引擎、端口和目标统计后点击"确认下发"。

![新建扫描：确认](/images/articles/nextassets-lite/07c-task-wizard-confirm.png)

这次演示一共下发了五个任务：

| 任务 | 目标 | 端口 | 节点 |
|---|---|---|---|
| Web 站点探测 | 127.0.0.11（nginx 两个站点） | 80, 8080 | scanner-node-01 |
| API 网关探测 | 127.0.0.12（nginx + Python HTTP） | 8000, 9000 | scanner-node-02 |
| 数据库端口巡检 | 127.0.0.13（Redis） | 数据库预设 | scanner-node-03 |
| 网段盘点 | 127.0.0.11–13 | 80, 8000, 8080, 9000, 6379 | 自动分配 |
| 内置引擎测试 | 127.0.0.11 | 常用 Web | scanner-node-01 |

前三个任务分别指定到三台节点上并行执行。

### 4. 跟踪任务

"扫描任务"页汇总了所有任务，可以按项目、状态、节点和名称筛选，并显示进度、执行节点、引擎和起止时间。

![扫描任务列表](/images/articles/nextassets-lite/06-scan-tasks.png)

点进任意任务可以看到详情：引擎、端口、参数、执行节点、目标列表，以及发现的资产数、漏洞数和日志条数。资产表里的"来源任务"一列会列出所有扫到这项资产的任务。可以看到，同一个 `127.0.0.11:80` 既被"Web 站点探测"发现，也被"网段盘点"发现，但在资产库中只记录一条。

![任务详情](/images/articles/nextassets-lite/08-task-detail.png)

"日志"标签页保存了节点回传的每一行输出，任务结束后仍可完整回看，适合排查参数和超时问题。

![任务日志](/images/articles/nextassets-lite/10-task-logs.png)

"漏洞"标签页列出本任务命中的问题。演示用的 Redis 实例故意没有设置密码，fscan 识别出了"未授权访问"。

![任务漏洞](/images/articles/nextassets-lite/09-task-vulns.png)

### 5. 按项目查看结果

项目详情页顶部是任务数、资产数、域名数、IP 数和漏洞数，下方三个标签分别是任务列表、资产和漏洞。

![项目详情](/images/articles/nextassets-lite/03-project-detail.png)

资产标签按 IP、端口展示，并附带来源任务。右上角的"批量复制 IP"可以把当前列表直接导出给其他工具。

![项目资产](/images/articles/nextassets-lite/04-project-assets.png)

![项目漏洞](/images/articles/nextassets-lite/05-project-vulns.png)

### 6. 资产中心

"资产中心"以项目为单位组织所有结果：左侧是项目和任务导航，上方按严重、高、中、低统计漏洞数量，下方是任务卡片和"站点关联图谱"，用图的形式展示任务与主机之间的发现关系。

![资产中心](/images/articles/nextassets-lite/11-asset-center.png)

### 7. 首页与语法检索

首页顶部是项目、任务、资产和在线扫描器的计数，中间是资产搜索框，下方是项目资产分布、任务资产排行、实时动态和每日新增趋势，右侧是 AI 助手。

![首页](/images/articles/nextassets-lite/01-dashboard.png)

搜索框支持一套类 FOFA 的 DSL，常用字段如下：

| 字段 | 含义 | 示例 |
|---|---|---|
| `ip` | IP，支持 CIDR | `ip="10.0.0.0/24"` |
| `ip.port` | 端口，支持 `IN`、`=`、`!=` | `ip.port IN (80,443,8080)` |
| `domain` | 域名 | `domain="example.com"` |
| `hash` | 资产哈希 | `hash="c4ca4238a0b923820dcc509a6f75849b"` |
| `country` / `province` | 国家 / 省份 | `country="cn"` |
| `create_time` / `update_time` | 时间 | `create_time>="2026-01-01"` |

条件之间可以用 `&&`、`||`、`!` 和括号组合，`~` 表示模糊匹配。其他字段会落到资产上下文（JSON）中按键查询。

### 8. 系统设置

所有业务配置都在这里修改，点击右上角"保存配置"后批量提交。密码类字段留空表示不修改。

- **腾讯云弹性节点**：SecretId、SecretKey、默认区域、实例规格、镜像 ID、VPC 和安全组。
- **AI 助手**：OpenAI 兼容的 API Base、API Key 和模型。开启后，首页助手会通过平台代理调用该接口。
- **扫描节点**：节点镜像，以及供云节点回连的公网 NATS 地址。
- **默认扫描参数**：端口范围、并发、超时、是否截图。

![系统设置：腾讯云](/images/articles/nextassets-lite/14-settings-cloud.png)

![系统设置：AI 助手](/images/articles/nextassets-lite/15-settings-ai.png)

![系统设置：扫描节点](/images/articles/nextassets-lite/16-settings-node.png)

![系统设置：默认扫描参数](/images/articles/nextassets-lite/17-settings-scan.png)

## 常见问题

**任务一直显示"已下发"，没有变成"运行中"？**
这是当前版本的显示问题：节点上报的进度能正常更新（进度条会走），完成后状态会直接变为"已完成"。原因是节点发送的状态字段名与平台读取的字段名不一致，已反馈给上游。

**fscan 引擎的服务名不准，例如 nginx 被识别成 SMTP？**
fscan 会对一个端口依次尝试多种协议插件，每个插件都会回传一条结果。平台以"IP:端口"为单位去重，后到的结果会覆盖先到的，所以最终保存的服务名取决于最后返回的插件。需要准确的服务名时，以任务日志中的 `web`、`identified` 等行为准。

**向导里的 fscan 选项（`-m`、`-nobr`、`-nopoc`、代理等）好像没生效？**
是的。当前版本的节点只识别另一套键名，这些选项会被忽略，节点日志会提示"忽略未知 fscan_opts 键"。POC 检测默认关闭，弱口令检测只受"弱口令爆破"开关控制。

**选 NextAssets 引擎的任务"已完成"，但资产数为 0？**
内置引擎的源码目前不在开源仓库中。在上游补齐之前，请使用 fscan 引擎。

**首页的项目数、任务数是 0？**
首页概览在后端启动时计算一次，并缓存一小时。调用 `POST /api/v1/dashboard/cache/clear` 清除看板缓存，再刷新页面即可更新资产数；项目数和任务数目前还没有接入新的项目 / 任务表。

**单个目标要扫一到三分钟？**
fscan 完成服务识别后，SDK 不一定立即返回。节点为每个目标设置了 180 秒的硬超时，超时后会记录"已跳过"并继续下一个目标。本次测试中，单目标耗时在 60 到 180 秒之间。

**节点名称被改成了主机名？**
节点心跳会携带主机名并覆盖界面上填写的名称。想要可读的名称，请直接设置扫描机的主机名。

## 安全加固建议

NextAssets 本身就是扫描器，部署时请按"高价值资产"对待。根据我们对 `5ab5a7d` 的代码审计：

1. **不要把平台直接暴露在公网。** 当前版本的 Web 和 API 没有登录认证，系统设置（包括云凭证和 AI Key）、节点管理和任务下发都可直接调用。请只在本机、内网或 VPN 内访问，或在前面加一层带认证的反向代理。
2. **保护 NATS。** NATS 默认没有认证，而 14222 端口需要对扫描节点开放。请为 NATS 配置账号与 TLS，并用防火墙只放行自己的节点 IP。
3. **删除调试端口映射。** 生产环境请去掉 PostgreSQL（15432）和 Redis（16379）的宿主机映射，并把默认数据库口令改为强密码。
4. **使用最小权限的云账号。** 腾讯云凭证请使用只有 CVM 创建、查询、销毁权限的子账号。
5. **妥善保管节点 Token**，节点下线或疑似泄露时立即"重置 Token"。
6. **及时更新依赖。** 审计时发现 `golang.org/x/net`、`pgx`、`protobuf`、`react-router` 等依赖存在已修复的漏洞版本，请升级后再构建。

## 结语

NextAssets Lite 把平台、分布式节点、项目化管理和结果去重做成了一条完整的链路，用来搭建自己的小型测绘平台或 SRC 资产监控已经足够。随着缺失源码补齐、认证功能加入，它会更适合正式环境。

项目地址：[github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)。欢迎提交 Issue 和 PR。
