---
title: NextAssets Lite 开源：分布式资产测绘平台的部署与使用指南
description: NextAssets Lite 部署与使用指南：架构、本地部署、变化监控、报告导出，以及中英文界面、英文日志和 AWS 资产源。
pubDate: 2026-11-29
updatedDate: 2026-11-30
tags:
  - 网络安全
  - NextAssets
  - 资产测绘
lang: zh
---

Gh0xE9 已将 NextAssets 的 Lite 版本以 MIT 协议开源：[github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)。

NextAssets 是一个面向安全从业者的自动化资产发现与管理平台。它把"扫描器分散在各地、结果散落在各个文件里"这件事收拢成一条链路：在 Web 界面里建项目、下发任务，任务通过消息队列分发到任意多台扫描节点，结果回流到平台后自动去重、按项目和任务归档，再用一套查询语法检索。

本文按当前项目编写，在此前已经介绍的五项功能（资产详情检查、NATS 按节点隔离、任务暂停与重试、变化监控、报告导出）之外，补充中英文界面、英文日志和 AWS 资产源。项目主页：[github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)。

文中截图全部来自实际部署。本文中文版的部署和日常界面截图使用中文界面，在 Debian 13 + Docker 26.1 + Compose 2.26 的测试机上重新走了一遍本地部署；AWS 相关截图来自本机的模拟端点，不涉及真实云账号。扫描对象都是测试机上专门启动的本地服务（nginx 容器、Python HTTP 服务等，位于回环地址或 compose 内部网络），没有扫描任何外部目标。截图中的口令、Token 和密钥种子已打码。

> NextAssets 只能用于已获授权的安全测试、资产测绘与教学。请在目标的书面授权范围内使用。

## 它解决什么问题

做外部攻击面梳理或 SRC 资产监控时，常见的痛点有三个：

- **扫描分散**：不同地区、不同出口的 VPS 各跑各的，结果要手工合并。
- **重复与噪音**：同一个 IP、同一个端口被多次扫到，没有统一的去重和来源记录。
- **难以复盘**：哪个任务发现了哪项资产、用了什么参数、日志在哪，事后很难追溯；资产变了也没人知道。

NextAssets 的做法是"平台 + 分布式探针"：平台负责项目、任务、结果与配置；扫描节点只负责执行，执行完把结果通过 NATS JetStream 发回平台。资产全局去重，但会保留"由哪些任务发现"的关联；定时复扫会把前后差异记录下来并推送通知。

## 架构

| 组成 | 说明 |
|---|---|
| 平台后端 | Go（Gin + GORM），前端构建产物通过 `embed` 打包进同一个二进制 |
| 前端 | React 18 + Ant Design + Vite |
| 存储 | PostgreSQL 16（资产、任务、项目、设置、变化记录），Redis 7（看板缓存、任务日志尾读） |
| 消息 | NATS 2 JetStream，节点级认证（auth callout） |
| 扫描节点 | `nextassets_scanner agent`，双引擎：NextAssets 引擎（端口扫描、服务与 Web 指纹、TLS、截图、被动 Web 检查）与嵌入式 fscan SDK |
| 云 | 可选：填入腾讯云 AK/SK 后可在界面开通或销毁 CVM 扫描节点；也可把 AWS 的 EC2 实例和弹性 IP 只读同步为资产 |

任务的流转过程是：

1. 在界面创建任务，平台写入任务表，再把任务发布到 `scan.tasks.<节点ID>`。未指定节点时自动分配给在线节点。
2. 节点订阅自己的任务主题，执行扫描，把资产、漏洞、日志、进度和断点逐条发布到结果主题。
3. 平台校验结果确实来自该任务的执行节点，资产按哈希去重入库并关联任务，漏洞和日志落库。
4. 节点定期发送心跳，平台据此显示在线状态；节点离线导致任务中断时，平台可以把任务从断点续扫到其他在线节点。

业务配置（默认扫描参数、重试与续扫、通知渠道和通知语言、扫描节点镜像和接入地址、腾讯云与 AWS 凭证、AI 助手）都存放在数据库的 `system_settings` 表里，直接在"系统设置"页面修改；部署相关的口令和密钥写在 `.env` 中。

## Lite 与 SaaS 版

仓库开源的是 Lite（轻量）版，"关于"页面写得很清楚：它面向个人研究者和小团队，开箱即用，包含分布式扫描、双引擎、项目 / 任务 / 资产全链路管理、腾讯云弹性节点和可视化配置。多租户、扫描流程编排、RBAC 等企业能力只在完整版提供。

![关于页面](/images/articles/nextassets-lite/u07-about.png)

## 部署

部署只需要一台装有 Docker 和 Compose v2 插件的 Linux 主机，以及 `git` 和 `openssl`。所有镜像都从源码在本地构建，不依赖预构建镜像。Web 默认监听 `18080`，所有接口都需要登录；NATS 默认只绑定 `127.0.0.1:14222`，只有接入远程节点时才需要对外开放。

### 1. 拉取代码并配置 `.env`

```bash
git clone https://github.com/Gh0xE9/NextAssets.git
cd NextAssets
cp .env.example .env
# 四个基础设施口令换成随机长字符串
for k in POSTGRES_PASSWORD REDIS_PASSWORD NATS_TOKEN NATS_SYS_PASSWORD; do
  sed -i "s/^$k=.*/$k=$(openssl rand -hex 24)/" .env
done
# 节点级 NATS 认证的账户密钥：第一行是种子，第二行是公钥
docker run --rm natsio/nats-box nk -gen account -pubout > /tmp/nk.txt
sed -i "s/^NATS_CALLOUT_SEED=.*/NATS_CALLOUT_SEED=$(sed -n 1p /tmp/nk.txt)/; s/^NATS_CALLOUT_ISSUER=.*/NATS_CALLOUT_ISSUER=$(sed -n 2p /tmp/nk.txt)/" .env
rm -f /tmp/nk.txt
# 加密保存云凭证、AI Key、通知 Webhook 的主密钥，请备份
sed -i "s/^SECRET_KEY=.*/SECRET_KEY=$(openssl rand -hex 32)/" .env
```

![配置 .env](/images/articles/nextassets-lite/zh/d01-env.png)

几个关键变量：

| 变量 | 作用 |
|---|---|
| `POSTGRES_PASSWORD` / `REDIS_PASSWORD` | 数据库与 Redis 口令，必填 |
| `NATS_TOKEN` | 平台自身连接 NATS 的口令，必填 |
| `NATS_SYS_PASSWORD` | NATS 系统账户口令，删除节点或重置 Token 时用来踢掉该节点的连接，必填 |
| `NATS_CALLOUT_SEED` / `NATS_CALLOUT_ISSUER` | 节点级凭据的签发密钥，必填 |
| `ADMIN_PASSWORD` | 管理员初始密码；留空则首次启动随机生成，首次登录必须修改 |
| `SECRET_KEY` | 敏感配置加密主密钥，建议设置 |
| `NATS_BIND` | NATS 监听地址，默认 `127.0.0.1`，接入远程节点时改为 `0.0.0.0` 并配合防火墙 |

### 2. 构建镜像并启动

```bash
docker compose --profile agent build
docker compose up -d
docker compose ps
```

构建产出两个镜像：`nextassets-platform`（前端 + 后端）和 `nextassets-scanner`（扫描节点）。平台由 PostgreSQL、Redis、NATS 和后端四个服务组成，首次启动自动建表和迁移。

![构建镜像](/images/articles/nextassets-lite/zh/d02-build.png)

![启动服务](/images/articles/nextassets-lite/zh/d03-compose-up.png)

### 3. 首次登录并修改密码

`ADMIN_PASSWORD` 留空时，初始密码只在后端首次启动的日志里打印一次：

```bash
docker compose logs backend | grep -A2 "admin account initialized"
```

![日志中的初始密码](/images/articles/nextassets-lite/zh/d04-admin-password-log.png)

打开 `http://<服务器IP>:18080`，用 `admin` 和初始密码登录。用生成的初始密码登录后，平台会强制弹出"修改管理员密码"，改完才能继续使用。连续登录失败会触发锁定。

![登录](/images/articles/nextassets-lite/zh/d05-login.png)

![强制修改密码](/images/articles/nextassets-lite/zh/d06-force-change-password.png)

### 4. 添加扫描节点并接入

在"分布式节点"页点击"添加节点"，填写名称后点"创建并生成接入命令"。弹窗里会给出节点 ID、节点 Token 和启动命令。**Token 只显示这一次**，平台只保存它的哈希，遗失后可在节点操作中"重置 Token"。

![添加节点](/images/articles/nextassets-lite/zh/d07-node-create.png)

![接入信息](/images/articles/nextassets-lite/zh/d08-node-connect-info.png)

本机节点直接走 compose 内部网络：把节点 ID 和 Token 写进 `.env` 的 `SCANNER_NODE_ID`、`SCANNER_NODE_TOKEN`，然后启动 `scanner` 服务。日志出现 `connected to NATS` 和 `subscribed to task subject: scan.tasks.<ID>` 即接入成功，节点列表随即显示在线。

```bash
docker compose --profile agent up -d scanner
docker compose logs scanner | tail
```

![启动本机节点](/images/articles/nextassets-lite/zh/d09-scanner-up.png)

![节点在线](/images/articles/nextassets-lite/zh/d10-node-online.png)

远程节点需要在"系统设置 → 扫描节点"里填写节点接入地址（如 `nats://<平台公网IP>:14222`），把 `.env` 的 `NATS_BIND` 改成 `0.0.0.0` 后执行 `docker compose up -d nats`，并用防火墙只放行扫描机 IP，然后在扫描机上执行弹窗里的 Docker 或二进制启动命令。

GeoIP 数据库（GeoLite2-City / GeoLite2-ASN）受 MaxMind EULA 限制不随仓库分发，需要时自行下载放到 `./scanner/mmdb/`；不放也能正常扫描。

### 5. 第一次扫描

进入"项目管理"新建项目，在项目详情里点"创建任务"，打开三步向导。

**第一步：目标。** 每行一个，可以混合粘贴 IP、网段、域名和 URL，向导会实时统计各类目标数量，无法识别的输入会单独计数并在提交时忽略。

![新建扫描：目标](/images/articles/nextassets-lite/zh/d11-task-targets.png)

**第二步：参数。** 选择引擎（NextAssets 或 fscan），设置端口预设、并发、超时和标签。向导会带上"系统设置"里的默认参数。NextAssets 引擎还可以开关网站截图、目录探测和同源爬虫。

![新建扫描：参数](/images/articles/nextassets-lite/zh/d12-task-params.png)

**第三步：确认。** 填写任务名称，选择节点（默认自动分配）和所属项目，核对后下发。

![新建扫描：确认](/images/articles/nextassets-lite/zh/d13-task-confirm.png)

演示中扫描的是 compose 网络里临时启动的一个 nginx 容器。任务完成后，任务详情里能看到引擎、参数、执行节点、进度、发现的资产、漏洞和完整日志。

![任务详情](/images/articles/nextassets-lite/zh/d14-task-detail.png)

## 日常使用

### 首页与语法检索

Web 界面提供简体中文和 English，默认跟随浏览器语言，也可在页眉或登录页切换。首页顶部是项目、任务、资产和在线扫描器的计数，中间是资产搜索框，下方是项目资产分布、任务资产排行、实时动态和每日新增趋势，右侧是 AI 助手（需要在系统设置中配置 OpenAI 兼容接口）。

![首页](/images/articles/nextassets-lite/zh/u01-dashboard.png)

搜索框支持一套类 FOFA 的 DSL，常用字段如下：

| 字段 | 含义 | 示例 |
|---|---|---|
| `ip` | IP，支持 CIDR | `ip="10.0.0.0/24"` |
| `ip.port` | 端口，支持 `IN`、`=`、`!=` | `ip.port IN (80,443,8080)` |
| `domain` | 域名 | `domain="example.com"` |
| `hash` | 资产哈希 | `hash="c4ca4238a0b923820dcc509a6f75849b"` |
| `country` / `province` | 国家 / 省份 | `country="cn"` |
| `create_time` / `update_time` | 时间 | `create_time>="2026-01-01"` |

条件之间可以用 `&&`、`||`、`!` 和括号组合，`~` 表示模糊匹配。语法写错时会直接报错，而不是返回全部资产。

![资产检索](/images/articles/nextassets-lite/u06-assets-dsl.png)

### 项目、任务与资产

"项目管理"是组织任务的入口。项目详情页顶部是任务、资产、域名、IP 和漏洞计数，下方是任务列表、资产、漏洞以及"监控与变更"标签。

![项目列表](/images/articles/nextassets-lite/u02-projects.png)

![项目详情](/images/articles/nextassets-lite/u03-project-detail.png)

"任务中心"汇总所有任务，可以按项目、状态、节点和名称筛选；"资产中心"列出去重后的全部资产，包括端口、服务和标题，"来源任务"一列记录扫到这项资产的所有任务。

![任务中心](/images/articles/nextassets-lite/u04-scan-tasks.png)

![资产中心](/images/articles/nextassets-lite/zh/u05-assets.png)

"分布式节点"页显示每个节点的在线状态、主机、版本、活跃任务数和最后心跳。

![分布式节点](/images/articles/nextassets-lite/zh/u08-nodes.png)

资产详情页汇总端口、证书、指纹，以及下文的被动 Web 检查结果。

![资产详情](/images/articles/nextassets-lite/zh/u09-asset-detail.png)

## 新版本的主要功能

### 资产详情：目录扫描、爬虫、CORS、Source Map

NextAssets 引擎在扫描 Web 服务时会做几项被动检查，结果显示在资产详情的"扫描结果"标签页里，左侧"扫描状况概览"汇总各项数量。这些检查只发送普通的 GET 请求、只记录响应特征，不做漏洞利用，也不爆破：

- **目录扫描**：使用内置的小型常见路径字典并限速探测，只记录状态码、长度和标题。
- **爬虫**：只爬同源链接，最多 2 层 / 30 页，不跟随外部链接。
- **CORS**：发送带外部 Origin 与 null Origin 的请求，只检查响应头，标出配置过宽的情况。
- **Source Map**：检查同源 JS 的 SourceMap 响应头、`sourceMappingURL` 注释与 `.map` 文件，只列出源文件名和数量，不还原源码。

![目录扫描](/images/articles/nextassets-lite/f1-dirscan.png)

![爬虫](/images/articles/nextassets-lite/f1-spider.png)

![CORS](/images/articles/nextassets-lite/f1-cors.png)

![Source Map](/images/articles/nextassets-lite/f1-sourcemap.png)

### NATS 按节点隔离

每个节点使用自己的 NATS 凭据（用户 `node-<ID>`，密码即节点 Token），由平台通过 auth callout 签发权限：节点只能访问自己的任务、结果、心跳和取消通道，用错 Token 或冒用其他节点的身份都会被拒绝。删除节点或重置 Token 后，平台会立即断开该节点的现有连接。节点上报的结果还会按"任务的执行节点"再校验一次。

### 暂停、恢复、断点续扫与失败重试

运行中的任务可以随时暂停和恢复，节点会按目标记录断点，恢复后跳过已完成的目标继续扫。节点离线或重启导致任务中断时，平台可以自动把任务从断点续扫到在线节点；任务失败后按设置的次数和间隔自动重试，任务详情里会显示执行次数和最近一次错误。

![暂停中的任务](/images/articles/nextassets-lite/f3-task-paused.png)

![中断后自动续扫](/images/articles/nextassets-lite/f3-auto-resumed.png)

![失败后自动重试](/images/articles/nextassets-lite/f3-retried.png)

重试次数、重试间隔和是否自动续扫在"系统设置 → 默认扫描参数"中配置。

![重试与续扫设置](/images/articles/nextassets-lite/f3-settings-retry.png)

### 资产变化监控与通知

在项目的"监控与变更"标签里可以开启定时复扫：填写复扫目标、端口范围和间隔（5 分钟到 30 天）。每次复扫完成后，平台把结果和项目已有资产对比，记录新增端口、资产下线、资产恢复和标题变化，也可以随时"立即复扫"。

![定时复扫配置](/images/articles/nextassets-lite/f4-monitor-config.png)

![项目变更记录](/images/articles/nextassets-lite/zh/f4-project-changes.png)

所有项目的变化汇总在"资产中心 → 资产变更"，单个资产的变化也会显示在资产详情里。

![资产变更](/images/articles/nextassets-lite/f4-global-changes.png)

变化可以推送到钉钉、飞书、企业微信机器人或通用 Webhook。钉钉和飞书支持加签，通用 Webhook 会带上 HMAC-SHA256 签名头，方便接收端校验。推送所用语言在「系统设置 → 通知」里选择（`notify.lang`，中文或英文）。Webhook 地址和密钥按密钥类字段加密存储，页面只显示末尾几位。每个渠道都有"测试"按钮，用已保存的配置发送一条测试消息。

![通知设置](/images/articles/nextassets-lite/zh/f4-settings-notify.png)

![测试通知](/images/articles/nextassets-lite/f4-notify-test.png)

### 报告导出

项目详情页和任务详情页的"导出报告"可以导出 Excel（xlsx）或 PDF。Excel 报告包含概览、资产清单、漏洞清单、资产变化记录和扫描任务五个工作表，单元格按文本写入；PDF 报告内置中文字体。报告中的栏目名称跟随界面语言。报告不包含漏洞的原始请求与响应内容。

![导出报告](/images/articles/nextassets-lite/f5-export-menu.png)

![PDF 报告](/images/articles/nextassets-lite/f5-pdf.png)

### 安全加固

相比最初开源的版本，这一版在安全上做了系统性的收紧：

- 所有接口都需要登录，连续登录失败会锁定，写操作记录审计日志；首次使用随机初始密码时强制修改。
- 云凭证、AI Key、通知 Webhook 等敏感配置只写不读，接口返回脱敏值；设置 `SECRET_KEY` 后加密存储。
- 节点 Token 只保存哈希、只显示一次；NATS 必须认证，默认只监听本机，并按节点隔离权限。
- 数据库、Redis 和 NATS 的口令都必须在 `.env` 中显式设置，不再使用默认口令。

### 中英文界面

前端完整提供简体中文和 English。首次访问时按浏览器语言（`navigator.languages`）选择，之后会记住，也可在页眉或登录页的地球图标菜单里切换。Ant Design 组件和日期格式随界面语言变化。接口请求会带上 `X-Lang` 头，导出的报告也使用当前界面语言。

![切换界面语言](/images/articles/nextassets-lite/zh/f6-language.png)

### 日志使用英文

平台、扫描器和启动日志统一为英文，排障时用同一组关键词即可，与界面语言无关。例如初始管理员密码打印在 `admin account initialized` 附近；节点接入成功后会打印 `connected to NATS` 和 `subscribed to task subject: scan.tasks.<ID>`。第三方嵌入的 fscan 引擎仍可能输出部分中文。

### AWS 资产源（EC2 / 弹性 IP）

除了用腾讯云开通 CVM 扫描节点，平台还可以把 AWS 账号中的 EC2 实例和弹性 IP 导入资产中心。实现使用官方 AWS SDK for Go v2，只调用只读接口 `ec2:DescribeInstances`、`ec2:DescribeAddresses`、`ec2:DescribeRegions`。

在「系统设置 → AWS」填写 Access Key ID、Secret Access Key 和同步区域（逗号分隔，例如 `us-east-1,ap-northeast-1`）。两个密钥只写不读，设置 `SECRET_KEY` 后以 AES-GCM 加密入库。平台只使用这里保存的密钥，不读取宿主机的环境变量或 `~/.aws`。点「测试连接」，可选一个项目，再点「立即同步」。运行中的实例和已绑定的弹性 IP 记为在线，已停止的实例和未绑定的弹性 IP 记为离线。之后扫描到同一地址会合并到同一条资产，并打上 `aws`、`ec2` 或 `eip` 以及区域标签。导入本身不发起扫描，只扫描你拥有或已获授权的地址。

建议单独创建 IAM 用户，只授予下面这条最小权限策略。这几个 Describe 操作不支持资源级权限，`Resource` 只能写 `*`：

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "NextAssetsReadOnlyEC2",
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeInstances",
        "ec2:DescribeAddresses",
        "ec2:DescribeRegions"
      ],
      "Resource": "*"
    }
  ]
}
```

![AWS 设置](/images/articles/nextassets-lite/zh/f6-aws-settings.png)

![从 AWS 同步的资产](/images/articles/nextassets-lite/zh/f6-aws-assets.png)

AWS 相关截图来自本机的模拟端点，不是真实的 AWS 账号。

## 常见问题

```bash
docker compose --profile agent ps -a      # 服务状态
docker compose logs --tail 50 backend     # 平台日志
docker compose logs --tail 50 scanner     # 节点日志
```

![常见问题排查](/images/articles/nextassets-lite/zh/d15-troubleshooting.png)

**`backend` 反复重启，日志里是 Redis 或 NATS 连接超时？**
通常是宿主机防火墙拦截了 Docker 网桥之间的转发。检查 `iptables -S FORWARD` 的默认策略，放行 Docker 网桥（`br-*`）的转发后重启即可。

**节点一直显示未接入？**
查看 `docker compose logs scanner`。认证被拒绝说明节点 ID 或 Token 不对，Token 只显示一次，可以重置后更新 `.env` 再启动；远程节点还要检查接入地址、`NATS_BIND` 和防火墙。

**忘记了初始密码？**
初始密码只在首次初始化的日志中出现一次。如果还没有数据，可以 `docker compose down -v` 删除数据卷后重新 `up -d`（会清空所有数据）。

**单个目标扫得很慢？**
fscan 引擎对部分目标的服务识别耗时较长，节点为每个目标设置了硬超时，超时后记录"已跳过"并继续下一个目标。需要更快的结果时可以优先使用 NextAssets 引擎。

**升级**
`git pull && docker compose --profile agent build && docker compose --profile agent up -d`。

## 结语

NextAssets Lite 把平台、分布式节点、项目化管理、结果去重、变化监控、报告导出和可选的 AWS 资产源做成了一条完整的链路，界面可在中英文之间切换，用来搭建自己的小型测绘平台或 SRC 资产监控已经足够。部署时仍请把它当作高价值资产对待：只在内网或 VPN 内访问，或在前面加一层带认证和 TLS 的反向代理。

项目地址：[github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)。欢迎提交 Issue 和 PR。
