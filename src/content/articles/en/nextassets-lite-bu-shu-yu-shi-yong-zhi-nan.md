---
title: "NextAssets Lite Is Open Source: Deploying and Using a Distributed Asset-Mapping Platform"
description: "A practical guide to NextAssets Lite: architecture, a real local deployment, change monitoring, report export, the English/Chinese UI, English logs, and AWS as a cloud asset source."
pubDate: 2026-11-29
updatedDate: 2026-11-30
tags:
  - Cybersecurity
  - NextAssets
  - Asset Discovery
lang: en
---

Gh0xE9 has released the Lite edition of NextAssets under the MIT license: [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets).

NextAssets is an automated asset discovery and management platform for security practitioners. It turns "scanners scattered across machines, results scattered across files" into a single pipeline: create projects and tasks in a web UI, distribute tasks through a message queue to any number of scanner nodes, and let the results flow back to the platform, where they are deduplicated, filed by project and task, and searchable with a query language.

This article describes the current product. Besides the features covered in the previous walkthrough (asset-detail checks, per-node NATS isolation, pause and retry, change monitoring, and report export), it now also covers the English/Chinese user interface, English logs, and AWS as a cloud asset source. The project is published at [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets).

Every screenshot comes from a real deployment. The deployment and everyday-use screenshots in this English article show the English UI and were retaken on a Debian 13 test machine with Docker 26.1 and Compose 2.26, starting from a local checkout; AWS screenshots used a mock endpoint on localhost, not a real cloud account. Every scan target was a local service started for this purpose on the test machine (nginx containers, a Python HTTP service and similar, on loopback addresses or the internal compose network). No external target was scanned. Passwords, tokens and key seeds are redacted in the screenshots.

> Use NextAssets only for authorized security testing, asset discovery and education, within the written scope of your authorization.

## The problem it solves

Mapping an external attack surface or monitoring assets for a bug bounty program usually runs into three problems:

- **Scattered scanning**: VPS instances in different regions each run their own scans, and the results have to be merged by hand.
- **Duplicates and noise**: the same IP and port are found repeatedly, with no common deduplication or record of where a result came from.
- **No audit trail**: it is hard to tell afterwards which task found which asset, with which parameters, and where the logs are; and nobody notices when an asset changes.

NextAssets uses a "platform plus distributed probes" model. The platform owns projects, tasks, results and configuration; scanner nodes only execute and send results back over NATS JetStream. Assets are deduplicated globally while keeping the link to every task that found them, and scheduled rescans record the differences between runs and send notifications.

## Architecture

| Component | Description |
|---|---|
| Platform backend | Go (Gin + GORM); the frontend build is embedded into the same binary with `embed` |
| Frontend | React 18 + Ant Design + Vite |
| Storage | PostgreSQL 16 (assets, tasks, projects, settings, change history), Redis 7 (dashboard cache, task log tailing) |
| Messaging | NATS 2 JetStream with per-node authentication (auth callout) |
| Scanner node | `nextassets_scanner agent` with two engines: the NextAssets engine (port scanning, service and web fingerprinting, TLS, screenshots, passive web checks) and the embedded fscan SDK |
| Cloud | Optional Tencent Cloud CVM scanner nodes (create or destroy from the UI with an AK/SK); AWS as an asset source (read-only sync of EC2 instances and Elastic IPs) |

A task moves through the system like this:

1. A task created in the UI is written to the task table and published to `scan.tasks.<node ID>`. If no node is chosen, an online node is assigned automatically.
2. The node subscribes to its own task subject, runs the scan, and publishes assets, vulnerabilities, logs, progress and checkpoints to the result subject.
3. The platform verifies that each result really comes from the task's assigned node, stores assets deduplicated by hash and linked to the task, and stores vulnerabilities and logs.
4. Nodes send periodic heartbeats that drive their online status. If a node goes offline mid-task, the platform can resume the task from its checkpoint on another online node.

Business settings (default scan parameters, retry and resume, notification channels and notification language, scanner image and connect address, Tencent Cloud and AWS credentials, AI assistant) live in the `system_settings` database table and are edited on the System Settings page; deployment passwords and keys live in `.env`.

## Lite and SaaS editions

The open-source release is the Lite edition. Its About page states that it targets individual researchers and small teams and works out of the box, with distributed scanning, two engines, end-to-end project, task and asset management, Tencent Cloud elastic nodes and visual configuration. Enterprise features such as multi-tenancy, scan workflow orchestration and RBAC are only in the full edition.

![About page](/images/articles/nextassets-lite/u07-about.png)

## Deployment

All you need is a Linux host with Docker and the Compose v2 plugin, plus `git` and `openssl`. All images are built locally from source; no prebuilt images are required. The web UI listens on `18080` by default and every API requires login. NATS binds to `127.0.0.1:14222` by default and only needs to be exposed when remote nodes connect.

### 1. Clone and configure `.env`

```bash
git clone https://github.com/Gh0xE9/NextAssets.git
cd NextAssets
cp .env.example .env
# replace the four infrastructure passwords with long random strings
for k in POSTGRES_PASSWORD REDIS_PASSWORD NATS_TOKEN NATS_SYS_PASSWORD; do
  sed -i "s/^$k=.*/$k=$(openssl rand -hex 24)/" .env
done
# account key for per-node NATS auth: line 1 is the seed, line 2 the public key
docker run --rm natsio/nats-box nk -gen account -pubout > /tmp/nk.txt
sed -i "s/^NATS_CALLOUT_SEED=.*/NATS_CALLOUT_SEED=$(sed -n 1p /tmp/nk.txt)/; s/^NATS_CALLOUT_ISSUER=.*/NATS_CALLOUT_ISSUER=$(sed -n 2p /tmp/nk.txt)/" .env
rm -f /tmp/nk.txt
# master key that encrypts cloud credentials, the AI key and notification webhooks; back it up
sed -i "s/^SECRET_KEY=.*/SECRET_KEY=$(openssl rand -hex 32)/" .env
```

![Configure .env](/images/articles/nextassets-lite/en/d01-env.png)

Key variables:

| Variable | Purpose |
|---|---|
| `POSTGRES_PASSWORD` / `REDIS_PASSWORD` | Database and Redis passwords, required |
| `NATS_TOKEN` | Password the platform itself uses for NATS, required |
| `NATS_SYS_PASSWORD` | NATS system account password, used to disconnect a node when it is deleted or its token is reset, required |
| `NATS_CALLOUT_SEED` / `NATS_CALLOUT_ISSUER` | Signing key for per-node credentials, required |
| `ADMIN_PASSWORD` | Initial admin password; if empty, a random one is generated on first start and must be changed at first login |
| `SECRET_KEY` | Master key for encrypting sensitive settings, recommended |
| `NATS_BIND` | NATS listen address, default `127.0.0.1`; set to `0.0.0.0` with a firewall when remote nodes connect |

### 2. Build the images and start

```bash
docker compose --profile agent build
docker compose up -d
docker compose ps
```

The build produces two images: `nextassets-platform` (frontend and backend) and `nextassets-scanner` (scanner node). The platform runs four services, PostgreSQL, Redis, NATS and the backend; tables and migrations are created on first start.

![Build images](/images/articles/nextassets-lite/en/d02-build.png)

![Start services](/images/articles/nextassets-lite/en/d03-compose-up.png)

### 3. First login and password change

When `ADMIN_PASSWORD` is empty, the initial password is printed only once, in the backend log of the first start:

```bash
docker compose logs backend | grep -A2 "admin account initialized"
```

![Initial password in the log](/images/articles/nextassets-lite/en/d04-admin-password-log.png)

Open `http://<server IP>:18080` and sign in as `admin` with the initial password. After signing in with the generated password, the platform forces a "change admin password" dialog before anything else can be used. Repeated failed logins trigger a lockout.

![Login](/images/articles/nextassets-lite/en/d05-login.png)

![Forced password change](/images/articles/nextassets-lite/en/d06-force-change-password.png)

### 4. Add and connect a scanner node

On the Nodes page, click "Add node", enter a name and click "Create and generate connect command". The dialog shows the node ID, the node token and the start command. **The token is shown only once**; the platform stores only its hash, and a lost token can be reset from the node actions.

![Add node](/images/articles/nextassets-lite/en/d07-node-create.png)

![Connect info](/images/articles/nextassets-lite/en/d08-node-connect-info.png)

A local node connects over the internal compose network: put the node ID and token into `SCANNER_NODE_ID` and `SCANNER_NODE_TOKEN` in `.env` and start the `scanner` service. Once the log shows `connected to NATS` and `subscribed to task subject: scan.tasks.<ID>`, the node appears online in the list.

```bash
docker compose --profile agent up -d scanner
docker compose logs scanner | tail
```

![Start the local node](/images/articles/nextassets-lite/en/d09-scanner-up.png)

![Node online](/images/articles/nextassets-lite/en/d10-node-online.png)

For a remote node, set the node connect address under System Settings → Scanner nodes (for example `nats://<platform public IP>:14222`), change `NATS_BIND` in `.env` to `0.0.0.0`, run `docker compose up -d nats`, allow only the scanner IPs in your firewall, and then run the Docker or binary start command from the dialog on the scanning machine.

The GeoIP databases (GeoLite2-City / GeoLite2-ASN) are not distributed with the repository because of the MaxMind EULA. Download them yourself into `./scanner/mmdb/` if you need them; scanning works without them.

### 5. The first scan

Create a project under Projects, then click "Create task" in the project to open the three-step wizard.

**Step 1: targets.** One per line; IPs, CIDRs, domains and URLs can be mixed. The wizard counts each target type live, and unrecognized lines are counted separately and dropped on submit.

![New scan: targets](/images/articles/nextassets-lite/en/d11-task-targets.png)

**Step 2: parameters.** Choose the engine (NextAssets or fscan) and set the port preset, concurrency, timeout and tags. The wizard starts from the defaults in System Settings. The NextAssets engine can also toggle screenshots, directory probing and the same-origin crawler.

![New scan: parameters](/images/articles/nextassets-lite/en/d12-task-params.png)

**Step 3: confirm.** Name the task, choose a node (automatic by default) and the project, review, and dispatch.

![New scan: confirm](/images/articles/nextassets-lite/en/d13-task-confirm.png)

The demo scanned a temporary nginx container on the compose network. When the task finishes, its detail page shows the engine, parameters, executing node, progress, discovered assets, vulnerabilities and the full log.

![Task detail](/images/articles/nextassets-lite/en/d14-task-detail.png)

## Everyday use

### Dashboard and query syntax

The web UI is available in English and Simplified Chinese. The language follows the browser by default and can be switched from the header or the sign-in page. The dashboard shows counts of projects, tasks, assets and online scanners at the top, an asset search box in the middle, then asset distribution by project, top tasks by assets, live activity and the daily trend, with the AI assistant on the right (configure an OpenAI-compatible endpoint in System Settings first).

![Dashboard](/images/articles/nextassets-lite/en/u01-dashboard.png)

The search box accepts a FOFA-like DSL. Common fields:

| Field | Meaning | Example |
|---|---|---|
| `ip` | IP, CIDR supported | `ip="10.0.0.0/24"` |
| `ip.port` | Port, supports `IN`, `=`, `!=` | `ip.port IN (80,443,8080)` |
| `domain` | Domain | `domain="example.com"` |
| `hash` | Asset hash | `hash="c4ca4238a0b923820dcc509a6f75849b"` |
| `country` / `province` | Country / province | `country="cn"` |
| `create_time` / `update_time` | Time | `create_time>="2026-01-01"` |

Conditions combine with `&&`, `||`, `!` and parentheses, and `~` means fuzzy match. A malformed query returns an error instead of every asset.

![Asset search](/images/articles/nextassets-lite/u06-assets-dsl.png)

### Projects, tasks and assets

Projects are where tasks are organized. The project detail page shows counts of tasks, assets, domains, IPs and vulnerabilities, followed by tabs for tasks, assets, vulnerabilities and "Monitoring & changes".

![Projects](/images/articles/nextassets-lite/u02-projects.png)

![Project detail](/images/articles/nextassets-lite/u03-project-detail.png)

The Task Center lists every task with filters for project, status, node and name. The Asset Center lists all deduplicated assets with port, service and title; its "source tasks" column records every task that found an asset.

![Task Center](/images/articles/nextassets-lite/u04-scan-tasks.png)

![Asset Center](/images/articles/nextassets-lite/en/u05-assets.png)

The Nodes page shows each node's status, host, version, active tasks and last heartbeat.

![Nodes](/images/articles/nextassets-lite/en/u08-nodes.png)

Asset detail pages collect ports, certificates, fingerprints and the passive web checks described below.

![Asset detail](/images/articles/nextassets-lite/en/u09-asset-detail.png)

## What is new in this version

### Asset detail: directory scan, crawler, CORS, Source Map

When the NextAssets engine scans a web service, it runs a few passive checks. Their results appear in the "Scan results" tabs of the asset detail page, and the "Scan overview" on the left summarizes the counts. These checks send ordinary GET requests and record response characteristics only; there is no exploitation and no brute force:

- **Directory scan**: probes a small built-in list of common paths with rate limiting, recording only status code, length and title.
- **Crawler**: follows same-origin links only, up to 2 levels / 30 pages, never external links.
- **CORS**: sends requests with an external Origin and a null Origin, inspects only the response headers, and flags overly permissive configurations.
- **Source Map**: checks same-origin JavaScript for a SourceMap header, a `sourceMappingURL` comment or a `.map` file, and lists only the source file names and count without reconstructing source code.

![Directory scan](/images/articles/nextassets-lite/f1-dirscan.png)

![Crawler](/images/articles/nextassets-lite/f1-spider.png)

![CORS](/images/articles/nextassets-lite/f1-cors.png)

![Source Map](/images/articles/nextassets-lite/f1-sourcemap.png)

### Per-node NATS isolation

Each node uses its own NATS credentials (user `node-<ID>`, password = node token), and the platform issues its permissions through auth callout. A node can reach only its own task, result, heartbeat and cancel subjects; a wrong token is rejected, and so is any access to another node's subjects. Deleting a node or resetting its token disconnects its existing connection immediately. Results are additionally checked against the task's assigned node.

### Pause, resume, checkpoints and retry

Running tasks can be paused and resumed at any time. Nodes record a checkpoint per target, so a resumed task skips targets that are already done. If a node goes offline or restarts mid-task, the platform can automatically resume the task from its checkpoint on an online node; failed tasks are retried with the configured count and interval, and the task detail shows the attempt count and the latest error.

![Paused task](/images/articles/nextassets-lite/f3-task-paused.png)

![Automatic resume after interruption](/images/articles/nextassets-lite/f3-auto-resumed.png)

![Automatic retry after failure](/images/articles/nextassets-lite/f3-retried.png)

Retry count, retry interval and automatic resume are configured under System Settings → Default scan parameters.

![Retry and resume settings](/images/articles/nextassets-lite/f3-settings-retry.png)

### Change monitoring and notifications

The project's "Monitoring & changes" tab enables scheduled rescans: set the targets, port range and interval (5 minutes to 30 days). After each rescan the platform compares the results with the project's existing assets and records new ports, assets going offline, assets coming back and title changes. A rescan can also be started on demand.

![Scheduled rescan settings](/images/articles/nextassets-lite/f4-monitor-config.png)

![Project change history](/images/articles/nextassets-lite/en/f4-project-changes.png)

Changes across all projects are collected under Asset Center → Asset changes, and each asset's changes also appear on its detail page.

![Asset changes](/images/articles/nextassets-lite/f4-global-changes.png)

Changes can be pushed to DingTalk, Feishu or WeCom bots, or to a generic webhook. DingTalk and Feishu signing are supported, and the generic webhook carries an HMAC-SHA256 signature header so the receiver can verify it. The language of those messages is set under System Settings → Notifications (`notify.lang`, Chinese or English). Webhook URLs and secrets are stored encrypted like other secrets, and the page shows only their last few characters. Each channel has a "Test" button that sends a test message with the saved configuration.

![Notification settings](/images/articles/nextassets-lite/en/f4-settings-notify.png)

![Test notification](/images/articles/nextassets-lite/f4-notify-test.png)

### Report export

"Export report" on the project and task detail pages produces Excel (xlsx) or PDF. The Excel report has five sheets, overview, assets, vulnerabilities, asset changes and scan tasks, with cells written as text; the PDF report embeds a CJK font. Labels in the export follow the UI language. Reports do not include the raw requests and responses of vulnerabilities.

![Export report](/images/articles/nextassets-lite/f5-export-menu.png)

![PDF report](/images/articles/nextassets-lite/f5-pdf.png)

### Security hardening

Compared with the first open-source release, this version tightens security across the board:

- Every API requires login, repeated failed logins trigger a lockout, and write operations are recorded in an audit log; a random initial password must be changed on first use.
- Sensitive settings such as cloud credentials, the AI key and notification webhooks are write-only, returned masked by the API, and encrypted at rest when `SECRET_KEY` is set.
- Node tokens are stored only as hashes and shown once; NATS requires authentication, listens on localhost by default and isolates permissions per node.
- Database, Redis and NATS passwords must be set explicitly in `.env`; there are no default passwords.

### English and Chinese UI

The whole frontend is available in English and Simplified Chinese. On first visit the language follows the browser (`navigator.languages`); afterwards the choice is remembered and can be changed from the globe menu in the header or on the sign-in page. Ant Design and date formats follow the same setting. API requests send an `X-Lang` header, and report exports use the selected language.

![Switching the UI language](/images/articles/nextassets-lite/en/f6-language.png)

### Logs in English

Platform, scanner and startup logs are in English, so the same grep and troubleshooting steps work regardless of the UI language. The initial admin password is printed next to `admin account initialized`; a connected node logs `connected to NATS` and `subscribed to task subject: scan.tasks.<ID>`. The vendored third-party fscan engine may still print some of its own messages in Chinese.

### AWS asset source (EC2 / Elastic IP)

Besides provisioning Tencent Cloud CVM scanner nodes, the platform can import EC2 instances and Elastic IPs from an AWS account into the Asset Center. It uses the official AWS SDK for Go v2 and only calls the read-only APIs `ec2:DescribeInstances`, `ec2:DescribeAddresses` and `ec2:DescribeRegions`.

Under System Settings → AWS, enter the Access Key ID, the Secret Access Key and the regions to sync (comma-separated, for example `us-east-1,ap-northeast-1`). Both keys are write-only and are stored AES-GCM encrypted when `SECRET_KEY` is set. Only the keys saved in settings are used; environment variables and `~/.aws` on the platform host are ignored. Click "Test connection", optionally pick a project, then "Sync now". Running instances and associated Elastic IPs are marked online; stopped instances and unassociated Elastic IPs are offline. An address that is also found by a later scan is merged into the same asset, tagged `aws`, `ec2` or `eip`, and the region. Importing does not scan anything; only scan addresses you own or are authorized to test.

Create a dedicated IAM user with only this minimal policy. These Describe actions do not support resource-level permissions, so `Resource` must be `*`:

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

![AWS settings](/images/articles/nextassets-lite/en/f6-aws-settings.png)

![Assets imported from AWS](/images/articles/nextassets-lite/en/f6-aws-assets.png)

The AWS screenshots were taken against a local mock endpoint on localhost, not a real AWS account.

## Troubleshooting

```bash
docker compose --profile agent ps -a      # service status
docker compose logs --tail 50 backend     # platform log
docker compose logs --tail 50 scanner     # node log
```

![Troubleshooting](/images/articles/nextassets-lite/en/d15-troubleshooting.png)

**`backend` keeps restarting with Redis or NATS connection timeouts?**
Usually the host firewall blocks forwarding between Docker bridges. Check the default policy in `iptables -S FORWARD`, allow forwarding for the Docker bridges (`br-*`) and restart.

**A node stays "not connected"?**
Check `docker compose logs scanner`. An authorization failure means the node ID or token is wrong; the token is shown only once, so reset it, update `.env` and start again. For remote nodes, also check the connect address, `NATS_BIND` and the firewall.

**Lost the initial password?**
It appears only once, in the log of the first initialization. If there is no data yet, `docker compose down -v` removes the volumes and `up -d` initializes again (this deletes all data).

**A single target scans slowly?**
Service identification in the fscan engine can take a long time on some targets. Nodes apply a hard timeout per target, log it as skipped and move on. Use the NextAssets engine when you need faster results.

**Upgrading**
`git pull && docker compose --profile agent build && docker compose --profile agent up -d`.

## Closing

NextAssets Lite connects the platform, distributed nodes, project-based management, deduplication, change monitoring, report export and an optional AWS asset source into one pipeline, with an English or Chinese UI, which is enough to run your own small asset-mapping platform or bug bounty asset monitor. Still treat it as a high-value asset when deploying: access it only from an internal network or VPN, or put a reverse proxy with authentication and TLS in front of it.

Project: [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets). Issues and pull requests are welcome.
