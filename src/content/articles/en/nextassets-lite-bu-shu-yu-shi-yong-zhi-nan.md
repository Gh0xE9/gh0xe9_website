---
title: "NextAssets Lite Is Open Source: Deploying and Using a Distributed Asset-Mapping Platform"
description: Gh0xE9 has open-sourced NextAssets Lite. This guide explains the problem it solves and how it is built, then walks through a real local deployment from the first project to the final results.
pubDate: 2026-11-29
tags:
  - Cybersecurity
  - NextAssets
  - Asset Discovery
lang: en
---

Gh0xE9 has released the Lite edition of NextAssets under the MIT license: [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets).

NextAssets is an automated asset discovery and management platform for security practitioners. It replaces the usual mess of scanners running on different boxes and results scattered across files with a single workflow. You create a project and a scan task in the web UI. The task travels over a message queue to any number of scanner nodes. Results flow back to the platform, where they are deduplicated, filed under the right project and task, and searchable with a query language.

This guide is based on commit `5ab5a7d` on `main`. Every screenshot comes from a real deployment on a test machine: one platform and three scanner nodes. The scan targets were test services we started on that same machine for this purpose (two nginx sites, a Python HTTP server and a Redis instance), all bound to loopback addresses `127.0.0.11–13`. Nothing outside the machine was scanned.

> Use NextAssets only for authorized security testing, asset mapping and teaching, and stay within the written scope you have been given.

## The problem it solves

Anyone who maps an external attack surface or monitors bug-bounty scope runs into the same three problems:

- **Scattered scanning.** VPSes in different regions each run their own scans, and someone has to merge the output by hand.
- **Duplicates and noise.** The same IP and port get found again and again, with no single place that records where each finding came from.
- **No audit trail.** Weeks later, it is hard to tell which task found an asset, what parameters it used, and where its logs went.

NextAssets splits the work between a platform and distributed probes. The platform owns projects, tasks, results and configuration. Scanner nodes only execute, sending their findings back over NATS JetStream. Assets are deduplicated globally, while the platform keeps a record of every task that found them.

## Architecture

| Component | Details |
|---|---|
| Platform backend | Go (Gin + GORM). The frontend build is embedded into the same binary with `embed`; listens on 8080 by default |
| Frontend | React 18, Ant Design, Vite |
| Storage | PostgreSQL 16 for assets, tasks, projects and settings; Redis 7 for dashboard caching and live log tails |
| Messaging | NATS 2 with JetStream, using three streams: `SCAN_TASKS`, `SCAN_RESULTS`, `NODE_EVENTS` |
| Scanner node | `nextassets_scanner agent` with two engines: the in-house NextAssets engine (port scanning, HTTP probing, screenshots, GeoIP) and an embedded fscan SDK (service detection, weak-credential checks, POC checks) |
| Elastic nodes | Optional. With Tencent Cloud credentials, CVM scanner nodes can be created or destroyed from the UI |

A task moves through the system like this:

1. You create a task in the UI. The platform writes it to `scan_tasks` and publishes it to `scan.tasks.<node ID>`. If no node is chosen, it goes to the first node that is online.
2. The node, subscribed to its own task subject, runs the scan and publishes assets, vulnerabilities, log lines and progress to `scan.results.<task ID>`.
3. The platform consumes those results. Assets are deduplicated by hash and linked to the task, vulnerabilities and logs are stored, and the task is marked complete when it finishes.
4. Each node sends a token-authenticated heartbeat at a regular interval, which drives its online status in the UI.

All business configuration lives in the `system_settings` database table and is edited on the Settings page: cloud credentials, the AI assistant, default scan parameters, the scanner image and the public NATS address. No config files are involved.

## Lite and the SaaS edition

The open-source repository is the Lite edition. Its About page spells out the scope. Lite is aimed at individual researchers and small teams and works out of the box. It includes distributed scanning, both engines, full project/task/asset management, Tencent Cloud elastic nodes and UI-based configuration. Enterprise features such as multi-tenancy, scan orchestration, a reporting center and RBAC are reserved for the full edition. According to the README, the SaaS edition also adds automated POC verification and a query backend rebuilt for very large asset volumes.

![About page](/images/articles/nextassets-lite/18-about.png)

## Deployment

### Option 1: Docker Compose (recommended by the repository)

The README's method needs only Docker with the Compose plugin:

```bash
git clone https://github.com/Gh0xE9/NextAssets.git
cd NextAssets
docker compose up -d
```

Then open `http://localhost:18080`. On first start the platform creates its tables and indexes automatically. Compose starts PostgreSQL, Redis, NATS and the platform backend. A local scanner node lives in the `agent` profile; start it with `docker compose --profile agent up -d` when you need it.

Host port mappings:

| Service | Host port | Purpose |
|---|---|---|
| Platform web | 18080 | UI and API |
| NATS | 14222 | Remote scanner nodes connect here |
| PostgreSQL | 15432 | Local debugging; remove in production |
| Redis | 16379 | Local debugging; remove in production |

> Note: as of commit `5ab5a7d`, two pieces of source are missing from the repository: `backend/wire_gen.go` and the scanner's `scanner/biz/scanner/` package. Both are excluded by `.gitignore` rules in their directories. Building the images from source will therefore fail for now, and no `gh0xe9/nextassets-*` images have been published on Docker Hub yet. Once upstream adds the missing files, the commands above will work as written.

### Option 2: Manual deployment without Docker (what we tested)

Our test machine had no Docker, so we started each component by hand and bound everything to `127.0.0.1`. Environment: Debian, Go 1.27, Node 22, pnpm 10.

**1. Infrastructure**

```bash
sudo apt-get install -y postgresql redis-server libpcap-dev chromium
sudo service postgresql start && sudo service redis-server start
sudo -u postgres psql -c "CREATE USER nextassets WITH PASSWORD 'use-a-strong-password';" \
                      -c "CREATE DATABASE nextassets OWNER nextassets;"

# NATS: download nats-server from github.com/nats-io/nats-server/releases,
# enable JetStream and listen on localhost only
nats-server -a 127.0.0.1 -p 4222 -js -sd ./nats-data -m 8222
```

**2. Build the frontend and embed it into the backend**

```bash
cd frontend && pnpm install --frozen-lockfile && pnpm run build
cd ../backend && rm -rf dict && cp -r ../frontend/dist dict
```

**3. Build and start the platform**

Until upstream commits `wire_gen.go`, you have to add it yourself. `wire.go` declares only two constructors, so a hand-written equivalent is enough. In our test, `wire v0.6.0` could not compile on Go 1.27 because of the old `x/tools` version it depends on. Create `backend/wire_gen.go`:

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

Then build and run:

```bash
go build -o nextassets .
NEXTASSETS_SERVER_PORT=18080 \
NEXTASSETS_MYSQL_HOST=127.0.0.1 NEXTASSETS_MYSQL_PASSWORD='your-password' \
NEXTASSETS_REDIS_HOST=127.0.0.1 \
NEXTASSETS_NATS_URL=nats://127.0.0.1:4222 \
GIN_MODE=release ./nextassets
```

The platform is ready once the log shows that the server has started, NATS is connected and the `scan.results` consumer is running.

> The environment variables say `MYSQL`, but the database is PostgreSQL; the name is historical. Also, the current code ignores `NEXTASSETS_SERVER_HOST` and always listens on every interface. For our test we changed the last line of `main.go` to `r.Run(host + ":" + port)` so it would listen on localhost only. On a public server, firewall port 18080 without exception.

**4. Scanner nodes**

Nodes need CGO (libpcap). GeoIP lookups require the MaxMind GeoLite2 databases (`GeoLite2-City.mmdb`, `GeoLite2-ASN.mmdb`), which you download separately and point to with `GEOLITE_CITY_PATH` and `GEOLITE_ASN_PATH`. Without them the node still runs, and country/region shows as unknown.

```bash
cd scanner && CGO_ENABLED=1 go build -o nextassets_scanner .
NEXTASSETS_NATS_URL=nats://127.0.0.1:4222 \
NEXTASSETS_NODE_ID=<node ID> NEXTASSETS_NODE_TOKEN=<node token> \
FSCAN_POC_PATH=../fscan/webscan/pocs \
./nextassets_scanner agent
```

You create the node ID and token on the Distributed Nodes page, covered next. Because the built-in engine's source is not in the repository yet, the nodes we built could only run the fscan engine, so every scan below uses fscan.

## Walkthrough

The interface is in Chinese. Page and button names below are given in English translation.

### 1. Add scanner nodes

Open **Distributed Nodes** and click **Add Node**, then enter a name and region. The platform generates a node ID and a token. The token is shown only once, at creation. To rotate it, use **Reset Token**; the old token stops working immediately.

We created three nodes and started them with the hostnames `scanner-node-01/02/03`. Once a node is up, the list shows its status, egress IP, version, active task count and last heartbeat. The lower half of the page handles Tencent Cloud elastic nodes. After you enter credentials in Settings, choose a region, instance type and count, and the platform provisions the machines. Each one installs Docker through cloud-init and joins the platform as a node.

![Distributed nodes](/images/articles/nextassets-lite/13-nodes.png)

### 2. Create a project

Projects are how tasks are organized. A project has just a name and a description, and the list can be shown as cards or as a table. We created two: "Demo Lab", holding three single-target tasks, and "Internal Asset Inventory", holding one task that covers all three hosts.

![Projects](/images/articles/nextassets-lite/02-projects.png)

### 3. Create a scan task

Click **Create Task** on a project page, or **New Scan** on the Scan Tasks page. Both open a three-step wizard.

**Step 1: Targets.** Enter one target per line. IPs, CIDR ranges, domains and URLs can be mixed, and the wizard counts each type as you type. Domains are extracted from URLs automatically. Anything it cannot parse is counted separately and dropped on submit.

![New scan: targets](/images/articles/nextassets-lite/07a-task-wizard-targets.png)

**Step 2: Parameters.** Choose an engine (NextAssets or fscan), then set ports, thread count, timeout and tags. Port presets cover common web ports, the top 1,000, all ports, database ports and common internal ports, or you can enter your own. The NextAssets engine has separate switches for weak-credential checks and website screenshots. The fscan engine adds a scan mode, web timeout, proxy and POC filter.

![New scan: parameters](/images/articles/nextassets-lite/07b-task-wizard-params.png)

**Step 3: Confirm.** Name the task, pick a node (the default, auto-assign, sends it to the first online node) and a project. Review the engine, ports and target counts, then click **Confirm**.

![New scan: confirm](/images/articles/nextassets-lite/07c-task-wizard-confirm.png)

For the demo we dispatched five tasks:

| Task | Targets | Ports | Node |
|---|---|---|---|
| Web site probe | 127.0.0.11 (two nginx sites) | 80, 8080 | scanner-node-01 |
| API gateway probe | 127.0.0.12 (nginx + Python HTTP) | 8000, 9000 | scanner-node-02 |
| Database port check | 127.0.0.13 (Redis) | Database preset | scanner-node-03 |
| Range inventory | 127.0.0.11–13 | 80, 8000, 8080, 9000, 6379 | Auto-assign |
| Built-in engine test | 127.0.0.11 | Common web | scanner-node-01 |

The first three were pinned to different nodes and ran in parallel.

### 4. Track tasks

The **Scan Tasks** page lists every task. You can filter by project, status, node and name, and each row shows progress, node, engine, and start and finish times.

![Scan task list](/images/articles/nextassets-lite/06-scan-tasks.png)

Open any task to see its details: engine, ports, parameters, node, targets, and the number of assets, vulnerabilities and log lines it produced. The **Source tasks** column in the asset table lists every task that found a given asset. `127.0.0.11:80`, for example, was found by both "Web site probe" and "Range inventory", yet it is stored as a single asset.

![Task details](/images/articles/nextassets-lite/08-task-detail.png)

The **Logs** tab keeps every line the node sent back, so you can review it in full after the task ends. It is the first place to look when parameters or timeouts misbehave.

![Task logs](/images/articles/nextassets-lite/10-task-logs.png)

The **Vulnerabilities** tab lists what the task found. Our demo Redis instance had no password on purpose, and fscan flagged it as unauthorized access.

![Task vulnerabilities](/images/articles/nextassets-lite/09-task-vulns.png)

### 5. Review results by project

The top of a project page shows counts of tasks, assets, domains, IPs and vulnerabilities. Below that are three tabs: tasks, assets and vulnerabilities.

![Project details](/images/articles/nextassets-lite/03-project-detail.png)

The assets tab lists each IP and port with the tasks that found it. **Copy IPs** in the top-right corner copies the current list for use in other tools.

![Project assets](/images/articles/nextassets-lite/04-project-assets.png)

![Project vulnerabilities](/images/articles/nextassets-lite/05-project-vulns.png)

### 6. Asset Center

The **Asset Center** organizes everything by project. Project and task navigation sits on the left. Across the top, vulnerabilities are counted by severity (critical, high, medium, low). Below are task cards and a site relationship graph that shows which task discovered which host.

![Asset Center](/images/articles/nextassets-lite/11-asset-center.png)

### 7. Home page and query syntax

The home page opens with counts of projects, tasks, assets and online scanners, followed by an asset search box. Below are charts for assets per project, top tasks by asset count, a live activity feed and a daily trend. The AI assistant sits on the right.

![Home](/images/articles/nextassets-lite/01-dashboard.png)

The search box takes a FOFA-style query language. The most useful fields are:

| Field | Meaning | Example |
|---|---|---|
| `ip` | IP address, CIDR supported | `ip="10.0.0.0/24"` |
| `ip.port` | Port; supports `IN`, `=`, `!=` | `ip.port IN (80,443,8080)` |
| `domain` | Domain | `domain="example.com"` |
| `hash` | Asset hash | `hash="c4ca4238a0b923820dcc509a6f75849b"` |
| `country` / `province` | Country / province | `country="cn"` |
| `create_time` / `update_time` | Timestamps | `create_time>="2026-01-01"` |

Conditions combine with `&&`, `||`, `!` and parentheses, and `~` means a fuzzy match. Any other field name is looked up as a key in the asset's JSON context.

### 8. Settings

Every business setting is edited here and saved in one batch with **Save** in the top-right corner. Leaving a password field empty keeps its current value.

- **Tencent Cloud elastic nodes:** SecretId, SecretKey, default region, instance type, image ID, VPC and security group.
- **AI assistant:** an OpenAI-compatible API base, API key and model. When enabled, the home-page assistant calls this endpoint through the platform.
- **Scanner nodes:** the node image, plus the public NATS address that cloud nodes connect back to.
- **Default scan parameters:** port range, concurrency, timeout and screenshots.

![Settings: Tencent Cloud](/images/articles/nextassets-lite/14-settings-cloud.png)

![Settings: AI assistant](/images/articles/nextassets-lite/15-settings-ai.png)

![Settings: scanner nodes](/images/articles/nextassets-lite/16-settings-node.png)

![Settings: default scan parameters](/images/articles/nextassets-lite/17-settings-scan.png)

## FAQ and troubleshooting

**A task stays at "Dispatched" and never shows "Running".**
This is a display issue in the current version. Progress from the node does update (the progress bar moves), and the status switches straight to "Completed" at the end. The node and the platform use different field names for the status value; we have reported it upstream.

**fscan names the wrong service, for example SMTP on an nginx port.**
fscan tries several protocol plugins on each port, and every plugin reports a result. The platform deduplicates by IP and port, so each new result overwrites the last, and the stored service name is whichever plugin answered last. When the exact service matters, go by the `web` and `identified` lines in the task log.

**The fscan options in the wizard (`-m`, `-nobr`, `-nopoc`, proxy and so on) seem to have no effect.**
They don't, for now. The node expects a different set of key names, so it ignores these and logs "ignoring unknown fscan_opts key". POC checks are off by default, and weak-credential checks follow only the weak-credential switch.

**A NextAssets-engine task shows "Completed" with zero assets.**
The built-in engine's source is not in the open-source repository yet. Use the fscan engine until upstream adds it.

**The home page shows zero projects and tasks.**
The overview is computed once when the backend starts and cached for an hour. Call `POST /api/v1/dashboard/cache/clear` and reload the page to refresh the asset count. The project and task counts are not yet wired to the new project and task tables.

**Each target takes one to three minutes.**
After fscan finishes service detection, the SDK does not always return right away. The node gives each target a hard 180-second timeout, then logs it as skipped and moves on. In our test, a single target took between 60 and 180 seconds.

**My node's name was replaced by its hostname.**
Heartbeats carry the hostname and overwrite the name entered in the UI. If you want readable names, set the scanner machine's hostname.

## Hardening recommendations

NextAssets is a scanner, so treat any deployment of it as a high-value system. Based on our code review of `5ab5a7d`:

1. **Do not expose the platform to the internet.** The web UI and API have no login in the current version. Settings (including cloud credentials and the AI key), node management and task dispatch are all open to anyone who can reach them. Keep it on localhost, an internal network or a VPN, or put an authenticating reverse proxy in front.
2. **Protect NATS.** NATS has no authentication by default, yet port 14222 has to be reachable by your nodes. Configure NATS accounts and TLS, and firewall the port so only your own node IPs can connect.
3. **Remove the debug port mappings.** In production, drop the host mappings for PostgreSQL (15432) and Redis (16379), and replace the default database password with a strong one.
4. **Use a least-privilege cloud account.** Give the Tencent Cloud credentials to a sub-account that can only create, list and destroy CVM instances.
5. **Guard node tokens.** Reset a node's token as soon as the node is retired or the token may have leaked.
6. **Keep dependencies current.** Our review found fixed vulnerabilities in the versions of `golang.org/x/net`, `pgx`, `protobuf` and `react-router` that the repository pins. Upgrade them before you build.

## Closing

NextAssets Lite ties together the platform, distributed nodes, project-based organization and result deduplication. That is already enough to run your own small asset-mapping platform or bug-bounty scope monitor. Once the missing source is restored and authentication lands, it will be a much better fit for production use.

Repository: [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets). Issues and pull requests are welcome.
