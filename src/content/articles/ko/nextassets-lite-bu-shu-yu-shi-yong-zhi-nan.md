---
title: "NextAssets Lite 오픈소스 공개: 분산형 자산 매핑 플랫폼 배포 및 사용 가이드"
description: Gh0xE9가 NextAssets Lite를 오픈소스로 공개했습니다. 어떤 문제를 해결하는지, 어떤 구조로 이루어져 있는지 소개하고, 실제 로컬 배포를 통해 프로젝트 생성부터 작업 실행, 결과 확인까지 전 과정을 살펴봅니다.
pubDate: 2026-11-29
tags:
  - 사이버 보안
  - NextAssets
  - 자산 매핑
lang: ko
---

Gh0xE9가 NextAssets의 Lite 버전을 MIT 라이선스로 공개했습니다. 저장소는 [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)입니다.

NextAssets는 보안 실무자를 위한 자동화 자산 탐지·관리 플랫폼입니다. 스캐너는 여러 서버에 흩어져 있고 결과는 파일마다 따로 쌓이는 상황을 하나의 흐름으로 정리해 줍니다. 웹 화면에서 프로젝트와 스캔 작업을 만들면, 작업은 메시지 큐를 통해 여러 대의 스캔 노드로 전달됩니다. 결과는 다시 플랫폼으로 돌아와 자동으로 중복이 제거되고, 프로젝트와 작업 단위로 정리되며, 전용 쿼리 문법으로 검색할 수 있습니다.

이 글은 저장소 `main` 브랜치의 커밋 `5ab5a7d`를 기준으로 합니다. 모든 스크린샷은 테스트 머신에 실제로 배포한 환경에서 찍었습니다. 구성은 플랫폼 1대와 스캔 노드 3대입니다. 스캔 대상은 같은 머신에서 이번 테스트를 위해 직접 띄운 서비스(nginx 사이트 2개, Python HTTP 서버, Redis)뿐이며, 모두 루프백 주소 `127.0.0.11–13`에만 바인딩했습니다. 외부 대상은 일절 스캔하지 않았습니다.

> NextAssets는 허가받은 보안 테스트, 자산 매핑, 교육 목적으로만 사용해야 합니다. 반드시 서면으로 허가받은 범위 안에서 사용하십시오.

## 해결하려는 문제

외부 공격 표면을 정리하거나 버그 바운티 범위를 모니터링하다 보면 대개 세 가지 문제에 부딪힙니다.

- **흩어진 스캔**: 지역별 VPS가 각자 스캔을 돌리고, 결과는 사람이 손으로 합쳐야 합니다.
- **중복과 노이즈**: 같은 IP와 포트가 반복해서 발견되지만, 어디서 발견했는지 한곳에 기록되지 않습니다.
- **추적의 어려움**: 시간이 지나면 어떤 작업이 어떤 자산을 찾았는지, 어떤 파라미터를 썼는지, 로그는 어디 있는지 파악하기 어렵습니다.

NextAssets는 이 일을 '플랫폼'과 '분산 프로브'로 나눕니다. 플랫폼은 프로젝트, 작업, 결과, 설정을 맡고, 스캔 노드는 실행만 담당한 뒤 결과를 NATS JetStream으로 플랫폼에 보냅니다. 자산은 전역적으로 중복 제거되지만, 그 자산을 찾아낸 작업과의 연결은 모두 남습니다.

## 아키텍처

| 구성 요소 | 설명 |
|---|---|
| 플랫폼 백엔드 | Go(Gin + GORM). 프런트엔드 빌드 결과물을 `embed`로 같은 바이너리에 포함하며, 기본 포트는 8080 |
| 프런트엔드 | React 18, Ant Design, Vite |
| 저장소 | PostgreSQL 16(자산, 작업, 프로젝트, 설정), Redis 7(대시보드 캐시, 실시간 로그 조회) |
| 메시징 | NATS 2 JetStream. `SCAN_TASKS`, `SCAN_RESULTS`, `NODE_EVENTS` 세 개의 스트림 사용 |
| 스캔 노드 | `nextassets_scanner agent`. 자체 개발 NextAssets 엔진(포트 스캔, HTTP 탐지, 스크린샷, GeoIP)과 내장 fscan SDK(서비스 식별, 취약한 계정 점검, POC 점검) 두 가지 엔진 탑재 |
| 탄력 노드 | 선택 사항. Tencent Cloud 자격 증명을 입력하면 화면에서 CVM 스캔 노드를 바로 생성하거나 삭제 가능 |

작업은 다음 순서로 처리됩니다.

1. 화면에서 작업을 만들면 플랫폼이 `scan_tasks`에 기록하고 `scan.tasks.<노드 ID>`로 발행합니다. 노드를 지정하지 않으면 온라인 상태인 첫 번째 노드에 배정됩니다.
2. 노드는 자신의 작업 주제를 구독하고 있다가 스캔을 실행하고, 자산, 취약점, 로그, 진행률을 `scan.results.<작업 ID>`로 발행합니다.
3. 플랫폼은 이 결과를 소비합니다. 자산은 해시 기준으로 중복을 제거해 작업과 연결하고, 취약점과 로그도 저장합니다. 작업이 끝나면 완료 상태로 바뀝니다.
4. 각 노드는 일정한 간격으로 토큰이 담긴 하트비트를 보내며, 플랫폼은 이를 기준으로 온라인 상태를 표시합니다.

클라우드 자격 증명, AI 어시스턴트, 기본 스캔 파라미터, 스캔 노드 이미지, 공인 NATS 주소 등 모든 업무 설정은 데이터베이스의 `system_settings` 테이블에 저장되며 '시스템 설정' 화면에서 바로 수정합니다. 별도의 설정 파일은 필요 없습니다.

## Lite 버전과 SaaS 버전

저장소에 공개된 것은 Lite(경량) 버전입니다. '정보' 페이지에 범위가 명확히 적혀 있습니다. Lite는 개인 연구자와 소규모 팀을 위한 버전으로, 설치 후 바로 쓸 수 있습니다. 분산 스캔, 두 가지 엔진, 프로젝트·작업·자산 전 과정 관리, Tencent Cloud 탄력 노드, 화면 기반 설정을 포함합니다. 멀티 테넌시, 스캔 워크플로 오케스트레이션, 보고서 센터, RBAC 같은 엔터프라이즈 기능은 정식 버전에서만 제공됩니다. README에 따르면 SaaS 버전에는 자동화된 POC 검증과 대규모 자산에 맞게 새로 작성한 쿼리 백엔드도 들어 있습니다.

![정보 페이지](/images/articles/nextassets-lite/18-about.png)

## 배포

### 방법 1: Docker Compose (저장소 권장 방식)

README가 안내하는 방식은 Docker와 Compose 플러그인만 있으면 됩니다.

```bash
git clone https://github.com/Gh0xE9/NextAssets.git
cd NextAssets
docker compose up -d
```

실행 후 `http://localhost:18080`에 접속합니다. 처음 시작할 때 테이블과 인덱스가 자동으로 만들어집니다. Compose는 PostgreSQL, Redis, NATS, 플랫폼 백엔드를 띄우며, 로컬 스캔 노드는 `agent` 프로필에 들어 있어 필요할 때 `docker compose --profile agent up -d`로 실행합니다.

호스트 포트 매핑은 다음과 같습니다.

| 서비스 | 호스트 포트 | 용도 |
|---|---|---|
| 플랫폼 웹 | 18080 | 화면과 API |
| NATS | 14222 | 외부 스캔 노드 접속용 |
| PostgreSQL | 15432 | 로컬 디버깅용, 운영 환경에서는 제거 |
| Redis | 16379 | 로컬 디버깅용, 운영 환경에서는 제거 |

> 참고: 커밋 `5ab5a7d` 기준으로 저장소에서 두 가지 소스가 빠져 있습니다. `backend/wire_gen.go`와 스캐너의 `scanner/biz/scanner/` 패키지로, 둘 다 각 디렉터리의 `.gitignore` 규칙 때문에 제외되었습니다. 그래서 지금은 소스에서 이미지를 빌드하면 실패하며, Docker Hub에도 `gh0xe9/nextassets-*` 이미지가 아직 올라와 있지 않습니다. 업스트림에서 누락된 파일을 추가하면 위 명령을 그대로 사용할 수 있습니다.

### 방법 2: Docker 없이 수동 배포 (이번 테스트 방식)

테스트 머신에 Docker가 없어서 구성 요소를 하나씩 직접 실행했고, 모두 `127.0.0.1`에만 바인딩했습니다. 환경은 Debian, Go 1.27, Node 22, pnpm 10입니다.

**1. 기반 서비스**

```bash
sudo apt-get install -y postgresql redis-server libpcap-dev chromium
sudo service postgresql start && sudo service redis-server start
sudo -u postgres psql -c "CREATE USER nextassets WITH PASSWORD '강력한-비밀번호로-변경';" \
                      -c "CREATE DATABASE nextassets OWNER nextassets;"

# NATS: github.com/nats-io/nats-server/releases 에서 nats-server를 내려받아
# JetStream을 켜고 로컬에서만 수신
nats-server -a 127.0.0.1 -p 4222 -js -sd ./nats-data -m 8222
```

**2. 프런트엔드 빌드 후 백엔드에 포함**

```bash
cd frontend && pnpm install --frozen-lockfile && pnpm run build
cd ../backend && rm -rf dict && cp -r ../frontend/dist dict
```

**3. 플랫폼 빌드 및 실행**

업스트림에 `wire_gen.go`가 추가되기 전까지는 직접 만들어야 합니다. `wire.go`에는 생성자 두 개만 선언되어 있으므로 같은 동작을 하는 코드를 손으로 작성하면 됩니다. 테스트 당시 `wire v0.6.0`은 의존하는 구버전 `x/tools` 때문에 Go 1.27에서 컴파일되지 않았습니다. `backend/wire_gen.go`를 다음과 같이 만듭니다.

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

이제 빌드하고 실행합니다.

```bash
go build -o nextassets .
NEXTASSETS_SERVER_PORT=18080 \
NEXTASSETS_MYSQL_HOST=127.0.0.1 NEXTASSETS_MYSQL_PASSWORD='비밀번호' \
NEXTASSETS_REDIS_HOST=127.0.0.1 \
NEXTASSETS_NATS_URL=nats://127.0.0.1:4222 \
GIN_MODE=release ./nextassets
```

로그에 서버 시작 완료, NATS 연결 성공, `scan.results` 컨슈머 시작 메시지가 모두 나오면 준비가 끝난 것입니다.

> 환경 변수 이름에 `MYSQL`이 들어 있지만 실제로 연결하는 데이터베이스는 PostgreSQL입니다. 예전 이름이 남은 것입니다. 또한 현재 코드는 `NEXTASSETS_SERVER_HOST`를 사용하지 않아 항상 모든 네트워크 인터페이스에서 수신합니다. 테스트에서는 `main.go`의 마지막 줄을 `r.Run(host + ":" + port)`로 바꿔 로컬에서만 수신하도록 했습니다. 공인 서버에 배포한다면 반드시 방화벽으로 18080 포트를 막으십시오.

**4. 스캔 노드**

노드는 CGO(libpcap)가 필요합니다. GeoIP 식별에는 MaxMind GeoLite2 데이터베이스(`GeoLite2-City.mmdb`, `GeoLite2-ASN.mmdb`)를 따로 내려받아 `GEOLITE_CITY_PATH`, `GEOLITE_ASN_PATH`로 경로를 지정해야 합니다. 없어도 노드는 동작하지만 국가와 지역이 unknown으로 표시됩니다.

```bash
cd scanner && CGO_ENABLED=1 go build -o nextassets_scanner .
NEXTASSETS_NATS_URL=nats://127.0.0.1:4222 \
NEXTASSETS_NODE_ID=<노드 ID> NEXTASSETS_NODE_TOKEN=<노드 토큰> \
FSCAN_POC_PATH=../fscan/webscan/pocs \
./nextassets_scanner agent
```

노드 ID와 토큰은 다음 절에서 설명할 '분산 노드' 페이지에서 만듭니다. 내장 엔진의 소스가 아직 저장소에 없기 때문에 이번에 빌드한 노드는 fscan 엔진만 사용할 수 있었고, 아래의 모든 스캔은 fscan 엔진으로 진행했습니다.

## 사용 방법

화면은 중국어로 되어 있습니다. 아래에서는 메뉴와 버튼 이름을 한국어로 옮겨 적었습니다.

### 1. 스캔 노드 추가

'분산 노드' 메뉴에서 '노드 추가'를 누르고 이름과 지역을 입력합니다. 플랫폼이 노드 ID와 토큰을 생성하는데, 토큰은 생성할 때 한 번만 표시됩니다. 바꿔야 할 때는 '토큰 재설정'을 사용하며, 기존 토큰은 즉시 무효가 됩니다.

이번에는 노드 3개를 만들고 각각 `scanner-node-01/02/03`이라는 호스트 이름으로 실행했습니다. 노드가 연결되면 목록에 상태, 외부 IP, 버전, 실행 중인 작업 수, 마지막 하트비트 시각이 표시됩니다. 페이지 아래쪽은 Tencent Cloud 탄력 노드 영역입니다. 시스템 설정에 자격 증명을 넣은 뒤 지역, 인스턴스 사양, 수량을 고르면 바로 생성됩니다. 새 인스턴스는 cloud-init으로 Docker를 설치하고 노드로서 플랫폼에 접속합니다.

![분산 노드](/images/articles/nextassets-lite/13-nodes.png)

### 2. 프로젝트 만들기

작업은 '프로젝트 관리'에서 묶어 관리합니다. 프로젝트에는 이름과 설명만 있으며, 카드형과 목록형 보기를 전환할 수 있습니다. 이번에는 프로젝트 두 개를 만들었습니다. 'Demo Lab'에는 대상이 하나씩인 작업 세 개를, '내부망 자산 점검 - Demo'에는 세 호스트를 한 번에 다루는 작업 하나를 넣었습니다.

![프로젝트 목록](/images/articles/nextassets-lite/02-projects.png)

### 3. 스캔 작업 만들기

프로젝트 상세 화면의 '작업 생성'이나 '스캔 작업' 화면의 '새 스캔'을 누르면 3단계 마법사가 열립니다.

**1단계: 대상.** 한 줄에 하나씩 입력합니다. IP, 대역, 도메인, URL을 섞어 붙여 넣어도 되며, 마법사가 종류별 개수를 바로 집계합니다. URL에서는 도메인을 자동으로 추출하고, 인식할 수 없는 입력은 따로 세어 두었다가 제출할 때 제외합니다.

![새 스캔: 대상](/images/articles/nextassets-lite/07a-task-wizard-targets.png)

**2단계: 파라미터.** 먼저 엔진(NextAssets 또는 fscan)을 고르고 포트, 동시 스레드 수, 타임아웃, 태그를 정합니다. 포트는 주요 웹 포트, Top 1000, 전체 포트, 데이터베이스 포트, 내부망 주요 포트 같은 프리셋을 고르거나 직접 입력할 수 있습니다. NextAssets 엔진에서는 취약한 계정 점검과 웹사이트 스크린샷을 따로 켜고 끌 수 있고, fscan 엔진에는 스캔 모드, 웹 타임아웃, 프록시, POC 필터 옵션이 있습니다.

![새 스캔: 파라미터](/images/articles/nextassets-lite/07b-task-wizard-params.png)

**3단계: 확인.** 작업 이름을 입력하고 대상 노드와 소속 프로젝트를 고릅니다. 노드는 기본값인 '자동 배정'으로 두면 온라인 상태인 첫 번째 노드로 갑니다. 엔진, 포트, 대상 집계를 확인한 뒤 '발행 확인'을 누릅니다.

![새 스캔: 확인](/images/articles/nextassets-lite/07c-task-wizard-confirm.png)

이번 데모에서는 작업 다섯 개를 발행했습니다.

| 작업 | 대상 | 포트 | 노드 |
|---|---|---|---|
| 웹 사이트 탐지 | 127.0.0.11 (nginx 사이트 2개) | 80, 8080 | scanner-node-01 |
| API 게이트웨이 탐지 | 127.0.0.12 (nginx + Python HTTP) | 8000, 9000 | scanner-node-02 |
| 데이터베이스 포트 점검 | 127.0.0.13 (Redis) | 데이터베이스 프리셋 | scanner-node-03 |
| 대역 점검 | 127.0.0.11–13 | 80, 8000, 8080, 9000, 6379 | 자동 배정 |
| 내장 엔진 테스트 | 127.0.0.11 | 주요 웹 포트 | scanner-node-01 |

앞의 세 작업은 서로 다른 노드에 지정해 동시에 실행했습니다.

### 4. 작업 추적

'스캔 작업' 화면에서는 모든 작업을 한눈에 볼 수 있습니다. 프로젝트, 상태, 노드, 이름으로 필터링할 수 있고, 진행률, 실행 노드, 엔진, 시작·종료 시각이 표시됩니다.

![스캔 작업 목록](/images/articles/nextassets-lite/06-scan-tasks.png)

작업을 열면 엔진, 포트, 파라미터, 실행 노드, 대상 목록과 함께 발견한 자산 수, 취약점 수, 로그 줄 수를 볼 수 있습니다. 자산 표의 '출처 작업' 열에는 그 자산을 발견한 모든 작업이 나옵니다. 예를 들어 `127.0.0.11:80`은 '웹 사이트 탐지'와 '대역 점검' 두 작업에서 모두 발견되었지만, 자산 목록에는 한 건으로만 저장됩니다.

![작업 상세](/images/articles/nextassets-lite/08-task-detail.png)

'로그' 탭에는 노드가 보낸 출력이 한 줄도 빠짐없이 남아 있어, 작업이 끝난 뒤에도 전부 다시 볼 수 있습니다. 파라미터나 타임아웃 문제를 확인할 때 가장 먼저 볼 곳입니다.

![작업 로그](/images/articles/nextassets-lite/10-task-logs.png)

'취약점' 탭에는 이 작업에서 발견된 문제가 표시됩니다. 데모용 Redis는 일부러 비밀번호 없이 띄웠고, fscan은 이를 '무단 접근'으로 탐지했습니다.

![작업 취약점](/images/articles/nextassets-lite/09-task-vulns.png)

### 5. 프로젝트별 결과 보기

프로젝트 상세 화면 위쪽에는 작업, 자산, 도메인, IP, 취약점 수가 표시되고, 아래에는 작업 목록, 자산, 취약점 세 탭이 있습니다.

![프로젝트 상세](/images/articles/nextassets-lite/03-project-detail.png)

자산 탭은 IP와 포트별로 자산을 보여 주며, 출처 작업도 함께 표시합니다. 오른쪽 위의 'IP 일괄 복사'로 현재 목록을 다른 도구에 바로 넘길 수 있습니다.

![프로젝트 자산](/images/articles/nextassets-lite/04-project-assets.png)

![프로젝트 취약점](/images/articles/nextassets-lite/05-project-vulns.png)

### 6. 자산 센터

'자산 센터'는 모든 결과를 프로젝트 단위로 정리해 보여 줍니다. 왼쪽에는 프로젝트와 작업 탐색 영역이 있고, 위쪽에는 심각도(긴급, 높음, 중간, 낮음)별 취약점 수가 표시됩니다. 아래쪽에는 작업 카드와 함께, 어떤 작업이 어떤 호스트를 발견했는지 그래프로 보여 주는 '사이트 관계 그래프'가 있습니다.

![자산 센터](/images/articles/nextassets-lite/11-asset-center.png)

### 7. 홈 화면과 검색 문법

홈 화면 위쪽에는 프로젝트, 작업, 자산, 온라인 스캐너 수가 표시되고, 가운데에 자산 검색창이 있습니다. 아래쪽에는 프로젝트별 자산 분포, 작업별 자산 순위, 실시간 변동, 일별 신규 추이 차트가 있으며, 오른쪽에는 AI 어시스턴트가 있습니다.

![홈](/images/articles/nextassets-lite/01-dashboard.png)

검색창은 FOFA와 비슷한 쿼리 문법을 지원합니다. 자주 쓰는 필드는 다음과 같습니다.

| 필드 | 의미 | 예시 |
|---|---|---|
| `ip` | IP, CIDR 지원 | `ip="10.0.0.0/24"` |
| `ip.port` | 포트, `IN`, `=`, `!=` 지원 | `ip.port IN (80,443,8080)` |
| `domain` | 도메인 | `domain="example.com"` |
| `hash` | 자산 해시 | `hash="c4ca4238a0b923820dcc509a6f75849b"` |
| `country` / `province` | 국가 / 성(省) | `country="cn"` |
| `create_time` / `update_time` | 시각 | `create_time>="2026-01-01"` |

조건은 `&&`, `||`, `!`, 괄호로 조합하며, `~`는 부분 일치 검색입니다. 그 밖의 필드 이름은 자산의 JSON 컨텍스트에서 해당 키로 조회합니다.

### 8. 시스템 설정

모든 업무 설정은 여기서 수정하고, 오른쪽 위의 '설정 저장'을 누르면 한 번에 반영됩니다. 비밀번호 항목을 비워 두면 기존 값이 유지됩니다.

- **Tencent Cloud 탄력 노드**: SecretId, SecretKey, 기본 지역, 인스턴스 사양, 이미지 ID, VPC, 보안 그룹.
- **AI 어시스턴트**: OpenAI 호환 API Base, API Key, 모델. 켜면 홈 화면의 어시스턴트가 플랫폼을 거쳐 이 엔드포인트를 호출합니다.
- **스캔 노드**: 노드 이미지와, 클라우드 노드가 접속할 공인 NATS 주소.
- **기본 스캔 파라미터**: 포트 범위, 동시 실행 수, 타임아웃, 스크린샷 여부.

![시스템 설정: Tencent Cloud](/images/articles/nextassets-lite/14-settings-cloud.png)

![시스템 설정: AI 어시스턴트](/images/articles/nextassets-lite/15-settings-ai.png)

![시스템 설정: 스캔 노드](/images/articles/nextassets-lite/16-settings-node.png)

![시스템 설정: 기본 스캔 파라미터](/images/articles/nextassets-lite/17-settings-scan.png)

## 자주 묻는 질문

**작업이 계속 '발행됨'으로 남고 '실행 중'으로 바뀌지 않습니다.**
현재 버전의 표시 문제입니다. 노드가 보내는 진행률은 정상적으로 갱신되어 진행 막대는 움직이고, 작업이 끝나면 상태가 바로 '완료'로 바뀝니다. 노드가 보내는 상태 필드 이름과 플랫폼이 읽는 필드 이름이 서로 달라 생기는 문제이며, 업스트림에 전달했습니다.

**fscan이 서비스를 잘못 표시합니다. 예를 들어 nginx 포트가 SMTP로 나옵니다.**
fscan은 포트마다 여러 프로토콜 플러그인을 차례로 시도하고, 플러그인마다 결과를 하나씩 보냅니다. 플랫폼은 'IP:포트' 단위로 중복을 제거하기 때문에 나중에 온 결과가 앞의 결과를 덮어쓰고, 최종 서비스 이름은 마지막으로 응답한 플러그인에 따라 정해집니다. 정확한 서비스가 필요하면 작업 로그의 `web`, `identified` 줄을 기준으로 판단하십시오.

**마법사의 fscan 옵션(`-m`, `-nobr`, `-nopoc`, 프록시 등)이 적용되지 않는 것 같습니다.**
맞습니다. 현재 노드는 다른 키 이름을 기대하기 때문에 이 옵션들을 무시하고, 노드 로그에 '알 수 없는 fscan_opts 키 무시'라고 남깁니다. POC 점검은 기본적으로 꺼져 있고, 취약한 계정 점검은 해당 스위치로만 제어됩니다.

**NextAssets 엔진으로 실행한 작업이 '완료'인데 자산이 0개입니다.**
내장 엔진의 소스가 아직 오픈소스 저장소에 없습니다. 업스트림에서 추가할 때까지는 fscan 엔진을 사용하십시오.

**홈 화면의 프로젝트 수와 작업 수가 0입니다.**
홈 화면 개요는 백엔드가 시작될 때 한 번 계산되어 1시간 동안 캐시됩니다. `POST /api/v1/dashboard/cache/clear`로 캐시를 지운 뒤 페이지를 새로 고치면 자산 수가 갱신됩니다. 프로젝트 수와 작업 수는 아직 새 프로젝트·작업 테이블과 연결되어 있지 않습니다.

**대상 하나를 스캔하는 데 1~3분이 걸립니다.**
fscan이 서비스 식별을 마친 뒤에도 SDK가 곧바로 반환하지 않는 경우가 있습니다. 노드는 대상마다 180초의 하드 타임아웃을 두고, 시간이 지나면 '건너뜀'으로 기록한 뒤 다음 대상으로 넘어갑니다. 이번 테스트에서 대상 하나에 60~180초가 걸렸습니다.

**노드 이름이 호스트 이름으로 바뀌었습니다.**
하트비트에 호스트 이름이 담겨 화면에서 입력한 이름을 덮어씁니다. 알아보기 쉬운 이름을 원하면 스캔 머신의 호스트 이름을 직접 설정하십시오.

## 보안 강화 권장 사항

NextAssets는 그 자체가 스캐너이므로, 배포할 때는 중요 자산으로 취급해야 합니다. `5ab5a7d` 코드 감사 결과를 바탕으로 다음을 권장합니다.

1. **플랫폼을 인터넷에 그대로 노출하지 마십시오.** 현재 버전의 웹과 API에는 로그인 인증이 없어, 시스템 설정(클라우드 자격 증명과 AI 키 포함), 노드 관리, 작업 발행을 누구나 바로 호출할 수 있습니다. 로컬, 내부망, VPN 안에서만 접근하게 하거나 앞단에 인증이 있는 리버스 프록시를 두십시오.
2. **NATS를 보호하십시오.** NATS는 기본적으로 인증이 없지만 14222 포트는 스캔 노드에 열어 두어야 합니다. NATS 계정과 TLS를 설정하고, 방화벽으로 자신의 노드 IP만 허용하십시오.
3. **디버그용 포트 매핑을 제거하십시오.** 운영 환경에서는 PostgreSQL(15432)과 Redis(16379)의 호스트 매핑을 없애고, 기본 데이터베이스 비밀번호를 강력한 비밀번호로 바꾸십시오.
4. **최소 권한 클라우드 계정을 사용하십시오.** Tencent Cloud 자격 증명은 CVM 생성, 조회, 삭제 권한만 가진 하위 계정으로 발급하십시오.
5. **노드 토큰을 안전하게 관리하십시오.** 노드를 폐기하거나 유출이 의심되면 즉시 '토큰 재설정'을 실행하십시오.
6. **의존성을 최신으로 유지하십시오.** 감사 과정에서 저장소가 사용하는 `golang.org/x/net`, `pgx`, `protobuf`, `react-router` 버전에 이미 수정된 취약점이 있는 것을 확인했습니다. 업그레이드한 뒤 빌드하십시오.

## 맺으며

NextAssets Lite는 플랫폼, 분산 노드, 프로젝트 단위 관리, 결과 중복 제거를 하나의 흐름으로 묶었습니다. 자체 소규모 자산 매핑 플랫폼이나 버그 바운티 범위 모니터링을 구축하기에는 이미 충분합니다. 누락된 소스가 보완되고 인증 기능이 추가되면 운영 환경에도 훨씬 잘 맞게 될 것입니다.

저장소: [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets). Issue와 PR을 환영합니다.
