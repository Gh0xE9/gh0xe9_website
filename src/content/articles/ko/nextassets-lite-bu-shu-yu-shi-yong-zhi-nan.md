---
title: "NextAssets Lite 오픈소스 공개: 분산형 자산 매핑 플랫폼 배포 및 사용 가이드"
description: NextAssets Lite 배포 및 사용 가이드. 아키텍처, 로컬 배포, 변경 모니터링, 보고서 내보내기, 영어/중국어 UI, 영어 로그, AWS 자산 소스를 다룹니다.
pubDate: 2026-11-29
updatedDate: 2026-11-30
tags:
  - 사이버 보안
  - NextAssets
  - 자산 매핑
lang: ko
---

Gh0xE9가 NextAssets의 Lite 버전을 MIT 라이선스로 공개했습니다. 저장소는 [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)입니다.

NextAssets는 보안 실무자를 위한 자동화 자산 발견 및 관리 플랫폼입니다. "스캐너는 여러 곳에 흩어져 있고 결과는 여러 파일에 흩어져 있는" 상황을 하나의 흐름으로 묶습니다. 웹 UI에서 프로젝트를 만들고 작업을 배포하면, 작업은 메시지 큐를 통해 여러 스캔 노드로 전달되고, 결과는 플랫폼으로 돌아와 자동으로 중복 제거되어 프로젝트와 작업별로 정리되며 쿼리 문법으로 검색할 수 있습니다.

이 글은 현재 제품을 기준으로 합니다. 이전 가이드에서 다룬 기능(자산 상세 점검, 노드별 NATS 격리, 일시 정지와 재시도, 변경 모니터링, 보고서 내보내기)에 더해, 영어/중국어 인터페이스, 영어 로그, AWS 자산 소스도 다룹니다. 프로젝트 홈은 [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets)입니다.

모든 스크린샷은 실제 배포에서 찍었습니다. 이 한국어 글의 배포 및 일상 사용 스크린샷은 영어 UI이며, Debian 13 + Docker 26.1 + Compose 2.26 테스트 머신에서 로컬 배포를 다시 진행해 찍었습니다. AWS 관련 스크린샷은 실제 클라우드 계정이 아니라 로컬호스트의 모의 엔드포인트를 사용했습니다. 스캔 대상은 모두 테스트 머신에 따로 띄운 로컬 서비스(nginx 컨테이너, Python HTTP 서비스 등, 루프백 주소 또는 compose 내부 네트워크)이며 외부 대상은 스캔하지 않았습니다. 스크린샷 속 비밀번호, 토큰, 키 시드는 가려져 있습니다.

> NextAssets는 승인된 보안 테스트, 자산 매핑, 교육 목적으로만 사용해야 합니다. 대상의 서면 승인 범위 안에서 사용하십시오.

## 해결하려는 문제

외부 공격 표면을 정리하거나 버그 바운티 자산을 모니터링할 때 흔히 세 가지 문제가 생깁니다.

- **분산된 스캔**: 지역과 출구가 다른 VPS가 각자 스캔하고, 결과는 손으로 합쳐야 합니다.
- **중복과 노이즈**: 같은 IP와 포트가 여러 번 발견되지만 공통된 중복 제거나 출처 기록이 없습니다.
- **추적의 어려움**: 어떤 작업이 어떤 자산을 어떤 매개변수로 찾았는지, 로그는 어디 있는지 나중에 확인하기 어렵고, 자산이 바뀌어도 알아차리지 못합니다.

NextAssets는 "플랫폼 + 분산 프로브" 방식을 씁니다. 플랫폼은 프로젝트, 작업, 결과, 설정을 맡고, 스캔 노드는 실행만 담당한 뒤 결과를 NATS JetStream으로 플랫폼에 돌려보냅니다. 자산은 전역으로 중복 제거되지만 "어떤 작업들이 발견했는지"의 연결은 유지되며, 정기 재스캔은 실행 간 차이를 기록하고 알림을 보냅니다.

## 아키텍처

| 구성 요소 | 설명 |
|---|---|
| 플랫폼 백엔드 | Go(Gin + GORM). 프런트엔드 빌드 결과는 `embed`로 같은 바이너리에 포함 |
| 프런트엔드 | React 18 + Ant Design + Vite |
| 저장소 | PostgreSQL 16(자산, 작업, 프로젝트, 설정, 변경 기록), Redis 7(대시보드 캐시, 작업 로그 tail) |
| 메시징 | NATS 2 JetStream, 노드별 인증(auth callout) |
| 스캔 노드 | `nextassets_scanner agent`. 두 엔진: NextAssets 엔진(포트 스캔, 서비스 및 웹 핑거프린트, TLS, 스크린샷, 수동 웹 점검)과 내장 fscan SDK |
| 클라우드 | 선택 사항. Tencent Cloud AK/SK로 UI에서 CVM 스캔 노드를 생성하거나 삭제할 수 있고, AWS의 EC2 인스턴스와 탄력적 IP를 읽기 전용으로 자산에 동기화할 수도 있습니다 |

작업은 다음과 같이 흐릅니다.

1. UI에서 만든 작업은 작업 테이블에 기록되고 `scan.tasks.<노드 ID>`로 발행됩니다. 노드를 지정하지 않으면 온라인 노드에 자동 배정됩니다.
2. 노드는 자신의 작업 주제를 구독해 스캔을 실행하고, 자산, 취약점, 로그, 진행률, 체크포인트를 결과 주제로 발행합니다.
3. 플랫폼은 결과가 실제로 해당 작업의 실행 노드에서 왔는지 확인하고, 자산을 해시로 중복 제거해 작업과 연결해 저장하며, 취약점과 로그도 저장합니다.
4. 노드는 주기적으로 하트비트를 보내고 플랫폼은 이를 바탕으로 온라인 상태를 표시합니다. 노드가 오프라인이 되어 작업이 중단되면 플랫폼은 체크포인트부터 다른 온라인 노드에서 작업을 이어 갈 수 있습니다.

업무 설정(기본 스캔 매개변수, 재시도와 재개, 알림 채널과 알림 언어, 스캐너 이미지와 연결 주소, Tencent Cloud 및 AWS 자격 증명, AI 어시스턴트)은 데이터베이스 `system_settings` 테이블에 저장되며 "시스템 설정" 페이지에서 수정합니다. 배포 관련 비밀번호와 키는 `.env`에 둡니다.

## Lite와 SaaS 버전

오픈소스로 공개된 것은 Lite 버전입니다. "정보" 페이지에 따르면 개인 연구자와 소규모 팀을 위한 것으로, 바로 사용할 수 있으며 분산 스캔, 두 엔진, 프로젝트 / 작업 / 자산 전체 관리, Tencent Cloud 탄력 노드, 시각적 설정을 포함합니다. 멀티 테넌시, 스캔 워크플로 오케스트레이션, RBAC 같은 기업용 기능은 정식 버전에서만 제공됩니다.

![정보 페이지](/images/articles/nextassets-lite/u07-about.png)

## 배포

Docker와 Compose v2 플러그인, `git`, `openssl`이 설치된 Linux 호스트만 있으면 됩니다. 모든 이미지는 소스에서 로컬로 빌드하며 사전 빌드 이미지는 필요 없습니다. 웹은 기본적으로 `18080`에서 수신하고 모든 API는 로그인이 필요합니다. NATS는 기본적으로 `127.0.0.1:14222`에만 바인딩되며 원격 노드를 연결할 때만 외부에 개방하면 됩니다.

### 1. 코드 받기와 `.env` 설정

```bash
git clone https://github.com/Gh0xE9/NextAssets.git
cd NextAssets
cp .env.example .env
# 인프라 비밀번호 4개를 긴 무작위 문자열로 교체
for k in POSTGRES_PASSWORD REDIS_PASSWORD NATS_TOKEN NATS_SYS_PASSWORD; do
  sed -i "s/^$k=.*/$k=$(openssl rand -hex 24)/" .env
done
# 노드별 NATS 인증용 계정 키: 첫 줄은 시드, 둘째 줄은 공개 키
docker run --rm natsio/nats-box nk -gen account -pubout > /tmp/nk.txt
sed -i "s/^NATS_CALLOUT_SEED=.*/NATS_CALLOUT_SEED=$(sed -n 1p /tmp/nk.txt)/; s/^NATS_CALLOUT_ISSUER=.*/NATS_CALLOUT_ISSUER=$(sed -n 2p /tmp/nk.txt)/" .env
rm -f /tmp/nk.txt
# 클라우드 자격 증명, AI 키, 알림 Webhook 을 암호화하는 마스터 키, 반드시 백업
sed -i "s/^SECRET_KEY=.*/SECRET_KEY=$(openssl rand -hex 32)/" .env
```

![.env 설정](/images/articles/nextassets-lite/en/d01-env.png)

주요 변수:

| 변수 | 역할 |
|---|---|
| `POSTGRES_PASSWORD` / `REDIS_PASSWORD` | 데이터베이스와 Redis 비밀번호, 필수 |
| `NATS_TOKEN` | 플랫폼 자체가 NATS에 접속할 때 쓰는 비밀번호, 필수 |
| `NATS_SYS_PASSWORD` | NATS 시스템 계정 비밀번호. 노드 삭제나 토큰 재설정 시 해당 노드의 연결을 끊는 데 사용, 필수 |
| `NATS_CALLOUT_SEED` / `NATS_CALLOUT_ISSUER` | 노드별 자격 증명 서명 키, 필수 |
| `ADMIN_PASSWORD` | 관리자 초기 비밀번호. 비워 두면 최초 시작 시 무작위로 생성되며 첫 로그인 때 반드시 변경 |
| `SECRET_KEY` | 민감한 설정의 암호화 마스터 키, 설정 권장 |
| `NATS_BIND` | NATS 수신 주소, 기본값 `127.0.0.1`. 원격 노드 연결 시 `0.0.0.0`으로 바꾸고 방화벽과 함께 사용 |

### 2. 이미지 빌드와 시작

```bash
docker compose --profile agent build
docker compose up -d
docker compose ps
```

빌드하면 `nextassets-platform`(프런트엔드 + 백엔드)과 `nextassets-scanner`(스캔 노드) 두 이미지가 생깁니다. 플랫폼은 PostgreSQL, Redis, NATS, 백엔드 네 서비스로 구성되며 최초 시작 시 테이블과 마이그레이션이 자동으로 생성됩니다.

![이미지 빌드](/images/articles/nextassets-lite/en/d02-build.png)

![서비스 시작](/images/articles/nextassets-lite/en/d03-compose-up.png)

### 3. 첫 로그인과 비밀번호 변경

`ADMIN_PASSWORD`를 비워 두면 초기 비밀번호는 백엔드 최초 시작 로그에 한 번만 출력됩니다.

```bash
docker compose logs backend | grep -A2 "admin account initialized"
```

![로그 속 초기 비밀번호](/images/articles/nextassets-lite/en/d04-admin-password-log.png)

`http://<서버 IP>:18080`을 열고 `admin`과 초기 비밀번호로 로그인합니다. 생성된 초기 비밀번호로 로그인하면 "관리자 비밀번호 변경" 창이 강제로 표시되고, 변경해야 계속 사용할 수 있습니다. 로그인에 연속으로 실패하면 잠금이 걸립니다.

![로그인](/images/articles/nextassets-lite/en/d05-login.png)

![비밀번호 강제 변경](/images/articles/nextassets-lite/en/d06-force-change-password.png)

### 4. 스캔 노드 추가 및 연결

"분산 노드" 페이지에서 "노드 추가"를 누르고 이름을 입력한 뒤 "생성 및 연결 명령 생성"을 누릅니다. 창에 노드 ID, 노드 토큰, 시작 명령이 표시됩니다. **토큰은 이번 한 번만 표시**되며 플랫폼은 해시만 저장합니다. 분실하면 노드 작업에서 토큰을 재설정할 수 있습니다.

![노드 추가](/images/articles/nextassets-lite/en/d07-node-create.png)

![연결 정보](/images/articles/nextassets-lite/en/d08-node-connect-info.png)

로컬 노드는 compose 내부 네트워크로 연결됩니다. 노드 ID와 토큰을 `.env`의 `SCANNER_NODE_ID`, `SCANNER_NODE_TOKEN`에 넣고 `scanner` 서비스를 시작합니다. 로그에 `connected to NATS`와 `subscribed to task subject: scan.tasks.<ID>`가 나타나면 연결된 것이며, 노드 목록에 바로 온라인으로 표시됩니다.

```bash
docker compose --profile agent up -d scanner
docker compose logs scanner | tail
```

![로컬 노드 시작](/images/articles/nextassets-lite/en/d09-scanner-up.png)

![노드 온라인](/images/articles/nextassets-lite/en/d10-node-online.png)

원격 노드는 "시스템 설정 → 스캔 노드"에서 노드 연결 주소(예: `nats://<플랫폼 공인 IP>:14222`)를 입력하고, `.env`의 `NATS_BIND`를 `0.0.0.0`으로 바꾼 뒤 `docker compose up -d nats`를 실행하고, 방화벽에서 스캔 머신 IP만 허용한 다음, 스캔 머신에서 창에 표시된 Docker 또는 바이너리 시작 명령을 실행합니다.

GeoIP 데이터베이스(GeoLite2-City / GeoLite2-ASN)는 MaxMind EULA 때문에 저장소에 포함되지 않습니다. 필요하면 직접 내려받아 `./scanner/mmdb/`에 두십시오. 없어도 스캔은 정상 동작합니다.

### 5. 첫 스캔

"프로젝트 관리"에서 프로젝트를 만들고, 프로젝트 상세에서 "작업 생성"을 누르면 3단계 마법사가 열립니다.

**1단계: 대상.** 한 줄에 하나씩, IP, 대역, 도메인, URL을 섞어 붙여 넣을 수 있습니다. 마법사가 대상 종류별 수를 실시간으로 세며, 인식할 수 없는 줄은 따로 세고 제출할 때 제외합니다.

![새 스캔: 대상](/images/articles/nextassets-lite/en/d11-task-targets.png)

**2단계: 매개변수.** 엔진(NextAssets 또는 fscan)을 고르고 포트 프리셋, 동시성, 타임아웃, 태그를 설정합니다. 마법사는 "시스템 설정"의 기본값으로 시작합니다. NextAssets 엔진은 웹 스크린샷, 디렉터리 탐색, 동일 출처 크롤러도 켤 수 있습니다.

![새 스캔: 매개변수](/images/articles/nextassets-lite/en/d12-task-params.png)

**3단계: 확인.** 작업 이름을 입력하고 노드(기본값은 자동 배정)와 프로젝트를 고른 뒤 확인하고 배포합니다.

![새 스캔: 확인](/images/articles/nextassets-lite/en/d13-task-confirm.png)

데모에서는 compose 네트워크에 임시로 띄운 nginx 컨테이너를 스캔했습니다. 작업이 끝나면 작업 상세에서 엔진, 매개변수, 실행 노드, 진행률, 발견한 자산, 취약점, 전체 로그를 볼 수 있습니다.

![작업 상세](/images/articles/nextassets-lite/en/d14-task-detail.png)

## 일상적인 사용

### 대시보드와 쿼리 문법

웹 UI는 영어와 중국어 간체를 제공합니다. 언어는 기본적으로 브라우저를 따르며 헤더나 로그인 페이지에서 바꿀 수 있습니다. 대시보드 상단에는 프로젝트, 작업, 자산, 온라인 스캐너 수가, 가운데에는 자산 검색창이, 아래에는 프로젝트별 자산 분포, 작업별 자산 순위, 실시간 활동, 일별 추이가 있고, 오른쪽에는 AI 어시스턴트가 있습니다(시스템 설정에서 OpenAI 호환 엔드포인트를 먼저 설정해야 합니다).

![대시보드](/images/articles/nextassets-lite/en/u01-dashboard.png)

검색창은 FOFA와 비슷한 DSL을 지원합니다. 자주 쓰는 필드는 다음과 같습니다.

| 필드 | 의미 | 예시 |
|---|---|---|
| `ip` | IP, CIDR 지원 | `ip="10.0.0.0/24"` |
| `ip.port` | 포트, `IN`, `=`, `!=` 지원 | `ip.port IN (80,443,8080)` |
| `domain` | 도메인 | `domain="example.com"` |
| `hash` | 자산 해시 | `hash="c4ca4238a0b923820dcc509a6f75849b"` |
| `country` / `province` | 국가 / 지역 | `country="cn"` |
| `create_time` / `update_time` | 시간 | `create_time>="2026-01-01"` |

조건은 `&&`, `||`, `!`, 괄호로 조합하며 `~`는 부분 일치를 뜻합니다. 문법이 틀리면 전체 자산을 돌려주지 않고 오류를 반환합니다.

![자산 검색](/images/articles/nextassets-lite/u06-assets-dsl.png)

### 프로젝트, 작업, 자산

"프로젝트 관리"는 작업을 정리하는 출발점입니다. 프로젝트 상세 페이지 상단에는 작업, 자산, 도메인, IP, 취약점 수가 있고, 아래에는 작업 목록, 자산, 취약점, "모니터링 및 변경" 탭이 있습니다.

![프로젝트 목록](/images/articles/nextassets-lite/u02-projects.png)

![프로젝트 상세](/images/articles/nextassets-lite/u03-project-detail.png)

"작업 센터"는 모든 작업을 모아 프로젝트, 상태, 노드, 이름으로 필터링할 수 있습니다. "자산 센터"는 중복 제거된 전체 자산을 포트, 서비스, 제목과 함께 보여 주며, "출처 작업" 열에 그 자산을 발견한 모든 작업이 기록됩니다.

![작업 센터](/images/articles/nextassets-lite/u04-scan-tasks.png)

![자산 센터](/images/articles/nextassets-lite/en/u05-assets.png)

"분산 노드" 페이지는 노드별 상태, 호스트, 버전, 활성 작업 수, 마지막 하트비트를 보여 줍니다.

![분산 노드](/images/articles/nextassets-lite/en/u08-nodes.png)

자산 상세 페이지는 포트, 인증서, 핑거프린트와 아래에서 다루는 수동 웹 점검 결과를 모읍니다.

![자산 상세](/images/articles/nextassets-lite/en/u09-asset-detail.png)

## 이번 버전의 주요 기능

### 자산 상세: 디렉터리 스캔, 크롤러, CORS, Source Map

NextAssets 엔진은 웹 서비스를 스캔할 때 몇 가지 수동 점검을 수행합니다. 결과는 자산 상세의 "스캔 결과" 탭에 표시되고, 왼쪽 "스캔 현황 개요"에 항목별 수가 요약됩니다. 이 점검은 일반 GET 요청만 보내고 응답 특성만 기록하며, 취약점 악용이나 무차별 대입은 하지 않습니다.

- **디렉터리 스캔**: 내장된 소형 공통 경로 사전으로 속도를 제한해 탐색하고 상태 코드, 길이, 제목만 기록합니다.
- **크롤러**: 동일 출처 링크만 최대 2단계 / 30페이지까지 따라가며 외부 링크는 따라가지 않습니다.
- **CORS**: 외부 Origin과 null Origin을 담은 요청을 보내 응답 헤더만 확인하고, 지나치게 허용적인 설정을 표시합니다.
- **Source Map**: 동일 출처 JS의 SourceMap 헤더, `sourceMappingURL` 주석, `.map` 파일을 확인하고 소스 파일 이름과 수만 나열하며 소스 코드는 복원하지 않습니다.

![디렉터리 스캔](/images/articles/nextassets-lite/f1-dirscan.png)

![크롤러](/images/articles/nextassets-lite/f1-spider.png)

![CORS](/images/articles/nextassets-lite/f1-cors.png)

![Source Map](/images/articles/nextassets-lite/f1-sourcemap.png)

### 노드별 NATS 격리

각 노드는 자체 NATS 자격 증명(사용자 `node-<ID>`, 비밀번호 = 노드 토큰)을 쓰며, 플랫폼이 auth callout으로 권한을 발급합니다. 노드는 자신의 작업, 결과, 하트비트, 취소 주제에만 접근할 수 있고, 잘못된 토큰이나 다른 노드 주제에 대한 접근은 거부됩니다. 노드를 삭제하거나 토큰을 재설정하면 기존 연결이 즉시 끊깁니다. 결과는 작업의 실행 노드 기준으로 한 번 더 검증됩니다.

### 일시 정지, 재개, 체크포인트, 재시도

실행 중인 작업은 언제든 일시 정지하고 재개할 수 있습니다. 노드는 대상 단위로 체크포인트를 기록하므로 재개하면 완료된 대상은 건너뜁니다. 노드가 오프라인이 되거나 재시작되어 작업이 중단되면 플랫폼이 체크포인트부터 온라인 노드에서 자동으로 이어 갈 수 있고, 실패한 작업은 설정한 횟수와 간격으로 자동 재시도됩니다. 작업 상세에는 실행 횟수와 최근 오류가 표시됩니다.

![일시 정지된 작업](/images/articles/nextassets-lite/f3-task-paused.png)

![중단 후 자동 재개](/images/articles/nextassets-lite/f3-auto-resumed.png)

![실패 후 자동 재시도](/images/articles/nextassets-lite/f3-retried.png)

재시도 횟수, 재시도 간격, 자동 재개 여부는 "시스템 설정 → 기본 스캔 매개변수"에서 설정합니다.

![재시도 및 재개 설정](/images/articles/nextassets-lite/f3-settings-retry.png)

### 자산 변경 모니터링과 알림

프로젝트의 "모니터링 및 변경" 탭에서 정기 재스캔을 켤 수 있습니다. 재스캔 대상, 포트 범위, 간격(5분에서 30일)을 설정합니다. 재스캔이 끝날 때마다 플랫폼은 결과를 프로젝트의 기존 자산과 비교해 새 포트, 자산 오프라인, 자산 복구, 제목 변경을 기록하며, 필요할 때 "즉시 재스캔"도 할 수 있습니다.

![정기 재스캔 설정](/images/articles/nextassets-lite/f4-monitor-config.png)

![프로젝트 변경 기록](/images/articles/nextassets-lite/en/f4-project-changes.png)

모든 프로젝트의 변경은 "자산 센터 → 자산 변경"에 모이고, 개별 자산의 변경은 자산 상세에도 표시됩니다.

![자산 변경](/images/articles/nextassets-lite/f4-global-changes.png)

변경 사항은 DingTalk, Feishu, WeCom 봇이나 일반 Webhook으로 보낼 수 있습니다. DingTalk과 Feishu 서명을 지원하며, 일반 Webhook에는 수신 측이 검증할 수 있도록 HMAC-SHA256 서명 헤더가 붙습니다. 알림 언어는 시스템 설정 → 알림에서 고릅니다(`notify.lang`, 중국어 또는 영어). Webhook 주소와 비밀 값은 다른 비밀과 마찬가지로 암호화되어 저장되며 페이지에는 끝 몇 글자만 표시됩니다. 채널마다 "테스트" 버튼이 있어 저장된 설정으로 테스트 메시지를 보낼 수 있습니다.

![알림 설정](/images/articles/nextassets-lite/en/f4-settings-notify.png)

![테스트 알림](/images/articles/nextassets-lite/f4-notify-test.png)

### 보고서 내보내기

프로젝트 상세와 작업 상세의 "보고서 내보내기"로 Excel(xlsx) 또는 PDF를 만들 수 있습니다. Excel 보고서에는 개요, 자산 목록, 취약점 목록, 자산 변경 기록, 스캔 작업의 다섯 시트가 있고 셀은 텍스트로 기록됩니다. PDF 보고서에는 CJK 글꼴이 포함됩니다. 보고서의 항목 이름은 UI 언어를 따릅니다. 보고서에는 취약점의 원본 요청과 응답이 포함되지 않습니다.

![보고서 내보내기](/images/articles/nextassets-lite/f5-export-menu.png)

![PDF 보고서](/images/articles/nextassets-lite/f5-pdf.png)

### 보안 강화

처음 공개된 버전과 비교해 이번 버전은 보안을 전반적으로 강화했습니다.

- 모든 API는 로그인이 필요하고, 로그인에 연속 실패하면 잠금이 걸리며, 쓰기 작업은 감사 로그에 기록됩니다. 무작위 초기 비밀번호는 첫 사용 시 반드시 변경해야 합니다.
- 클라우드 자격 증명, AI 키, 알림 Webhook 같은 민감한 설정은 쓰기 전용이며 API는 가려진 값을 반환하고, `SECRET_KEY`를 설정하면 암호화되어 저장됩니다.
- 노드 토큰은 해시로만 저장되고 한 번만 표시됩니다. NATS는 인증이 필수이며 기본적으로 로컬에서만 수신하고 노드별로 권한을 격리합니다.
- 데이터베이스, Redis, NATS 비밀번호는 `.env`에 명시적으로 설정해야 하며 기본 비밀번호는 없습니다.

### 영어와 중국어 UI

프런트엔드 전체가 영어와 중국어 간체로 제공됩니다. 처음 방문하면 브라우저 언어(`navigator.languages`)를 따르고, 이후에는 선택이 기억됩니다. 헤더나 로그인 페이지의 지구본 메뉴에서 바꿀 수 있으며, Ant Design과 날짜 형식도 같은 설정을 따릅니다. API 요청에는 `X-Lang` 헤더가 붙고, 내보낸 보고서도 선택한 언어를 사용합니다.

![UI 언어 전환](/images/articles/nextassets-lite/en/f6-language.png)

### 영어 로그

플랫폼, 스캐너, 시작 로그는 모두 영어이므로 UI 언어와 관계없이 같은 grep과 점검 절차를 쓸 수 있습니다. 초기 관리자 비밀번호는 `admin account initialized` 옆에 출력되고, 연결된 노드는 `connected to NATS`와 `subscribed to task subject: scan.tasks.<ID>`를 기록합니다. 서드파티로 포함된 fscan 엔진은 일부 메시지를 중국어로 출력할 수 있습니다.

### AWS 자산 소스(EC2 / 탄력적 IP)

Tencent Cloud CVM 스캔 노드를 여는 것 외에, AWS 계정의 EC2 인스턴스와 탄력적 IP를 자산 센터로 가져올 수 있습니다. 공식 AWS SDK for Go v2를 사용하며 읽기 전용 API `ec2:DescribeInstances`, `ec2:DescribeAddresses`, `ec2:DescribeRegions`만 호출합니다.

시스템 설정 → AWS에서 Access Key ID, Secret Access Key, 동기화할 리전(쉼표로 구분, 예: `us-east-1,ap-northeast-1`)을 입력합니다. 두 키는 쓰기 전용이며 `SECRET_KEY`를 설정하면 AES-GCM으로 암호화되어 저장됩니다. 여기에 저장한 키만 사용하고, 플랫폼 호스트의 환경 변수나 `~/.aws`는 읽지 않습니다. Test connection을 누르고, 필요하면 프로젝트를 고른 뒤 Sync now를 누릅니다. 실행 중인 인스턴스와 연결된 탄력적 IP는 온라인, 중지된 인스턴스와 연결되지 않은 탄력적 IP는 오프라인으로 표시됩니다. 이후 스캔에서 같은 주소가 나오면 하나의 자산으로 합쳐지고 `aws`, `ec2` 또는 `eip`, 리전 태그가 붙습니다. 가져오기 자체는 스캔을 하지 않습니다. 소유하거나 테스트 권한을 받은 주소만 스캔하십시오.

전용 IAM 사용자를 만들고 아래 최소 권한 정책만 부여하십시오. 이 Describe 작업들은 리소스 수준 권한을 지원하지 않으므로 `Resource`는 `*`여야 합니다.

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

![AWS 설정](/images/articles/nextassets-lite/en/f6-aws-settings.png)

![AWS에서 가져온 자산](/images/articles/nextassets-lite/en/f6-aws-assets.png)

AWS 스크린샷은 실제 AWS 계정이 아니라 로컬호스트의 모의 엔드포인트에서 찍었습니다.

## 문제 해결

```bash
docker compose --profile agent ps -a      # 서비스 상태
docker compose logs --tail 50 backend     # 플랫폼 로그
docker compose logs --tail 50 scanner     # 노드 로그
```

![문제 해결](/images/articles/nextassets-lite/en/d15-troubleshooting.png)

**`backend`가 계속 재시작되고 로그에 Redis 또는 NATS 연결 타임아웃이 나오나요?**
보통 호스트 방화벽이 Docker 브리지 간 포워딩을 막고 있습니다. `iptables -S FORWARD`의 기본 정책을 확인하고 Docker 브리지(`br-*`) 포워딩을 허용한 뒤 재시작하십시오.

**노드가 계속 "미연결"인가요?**
`docker compose logs scanner`를 확인하십시오. 인증 거부는 노드 ID나 토큰이 틀렸다는 뜻입니다. 토큰은 한 번만 표시되므로 재설정한 뒤 `.env`를 고치고 다시 시작하십시오. 원격 노드는 연결 주소, `NATS_BIND`, 방화벽도 확인하십시오.

**초기 비밀번호를 잃어버렸나요?**
초기 비밀번호는 최초 초기화 로그에 한 번만 나옵니다. 아직 데이터가 없다면 `docker compose down -v`로 볼륨을 지우고 `up -d`로 다시 초기화할 수 있습니다(모든 데이터 삭제).

**대상 하나의 스캔이 느린가요?**
fscan 엔진은 일부 대상에서 서비스 식별에 시간이 오래 걸릴 수 있습니다. 노드는 대상마다 하드 타임아웃을 두고, 시간이 지나면 "건너뜀"으로 기록한 뒤 다음 대상으로 넘어갑니다. 더 빠른 결과가 필요하면 NextAssets 엔진을 사용하십시오.

**업그레이드**
`git pull && docker compose --profile agent build && docker compose --profile agent up -d`.

## 맺음말

NextAssets Lite는 플랫폼, 분산 노드, 프로젝트 기반 관리, 중복 제거, 변경 모니터링, 보고서 내보내기, 선택적 AWS 자산 소스를 하나의 흐름으로 연결하며 영어 또는 중국어 UI를 제공합니다. 소규모 자산 매핑 플랫폼이나 버그 바운티 자산 모니터링을 직접 운영하기에 충분합니다. 배포할 때는 여전히 고가치 자산으로 다루십시오. 내부망이나 VPN에서만 접근하거나, 인증과 TLS가 있는 리버스 프록시를 앞에 두십시오.

프로젝트: [github.com/Gh0xE9/NextAssets](https://github.com/Gh0xE9/NextAssets). Issue와 PR을 환영합니다.
