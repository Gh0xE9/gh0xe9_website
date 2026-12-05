import type { Locale } from './i18n';
import type { DeckScene } from './showcase-content';

/* ============================================================
   Product deck content — a walkthrough of a product's real
   flow, read off its own README. Scenes are played by the same
   deck engine as the services; the instrument on the right acts
   out the stage you are on. NextAssets plays the "harvest disc":
   many scanner nodes, results converging into one centre.
   ============================================================ */

export type ProductDeckUi = {
  scrollHint: string;
  play: string;
  pause: string;
  /** label of the back link in the outro */
  back: string;
  sceneOf: string;
};

export type ProductDeck = {
  id: 'nextassets';
  /** deck engine mode: which instrument plays */
  mode: 'nextassets';
  name: string;
  scenes: DeckScene[];
  ui: ProductDeckUi;
};

const zh: Omit<ProductDeck, 'id' | 'mode'> = {
  name: 'NextAssets',
  scenes: [
    {
      kind: 'boot',
      name: '启动',
      kicker: 'GH0XE9 / PRODUCT',
      title: 'NextAssets',
      body: '全网攻击面分析与资产管理平台。',
    },
    {
      kind: 'intro',
      name: '是什么',
      kicker: 'WHAT IT IS',
      title: '自动化资产发现与管理平台',
      body: '面向企业网络安全人员与互联网情报分析人员，覆盖域名、IP、端口的多维测绘；采集结果自动清洗、去重，沉淀为可检索的资产库。',
      lines: ['DOMAIN — 域名', 'IP — 地址', 'PORT — 端口', 'SERVICE — 服务'],
    },
    {
      kind: 'stage',
      name: '节点上线',
      kicker: 'NODES ONLINE',
      title: '弹性节点，开机即上线',
      body: '在自己的云账号里下发扫描节点，装好即注册，断线自动重连。',
      lines: ['多云弹性节点：cloud-init 自动安装扫描器', 'NATS 消息队列：注册、心跳、Token 认证', '任务中断自动重投递，节点并发可调'],
    },
    {
      kind: 'stage',
      name: '目标分发',
      kicker: 'TARGET SLICING',
      title: '大网段切片，平均下发',
      body: '一个任务的所有目标，交给所有在线节点并行执行。',
      lines: ['大网段（/24+）与多目标列表自动展开', '轮询切分，平均下发到所有在线节点', '多引擎、多任务并行，互不阻塞'],
    },
    {
      kind: 'stage',
      name: '分布式扫描',
      kicker: 'DISTRIBUTED SCAN',
      title: '每个节点，扫自己那一份',
      body: '两套引擎在同一批目标上并行，结果实时回传。',
      lines: ['测绘引擎：端口扫描、服务识别、Web 探测、网站截图', 'fscan：指纹识别、弱口令检测、内置 POC 检测', '不限时任务：实时进度与逐条日志全程回传'],
    },
    {
      kind: 'stage',
      name: '汇总沉淀',
      kicker: 'HARVEST',
      title: '多个节点，一个中心',
      body: '所有节点的结果，沿同一条路汇入资产中心。',
      lines: ['按 hash 聚合，跨任务资产自动去重', '项目 → 任务 → 资产，来源可追溯', 'DSL 检索：ip / domain / port / country'],
    },
    {
      kind: 'stage',
      name: '风险与运营',
      kicker: 'RISK & OPERATIONS',
      title: '风险冒头，平台不停',
      body: '命中立起尖刺；外部数据引入，平台按点运转。',
      lines: ['fscan 命中写入漏洞中心并关联资产', 'FOFA / Hunter / Quake 被动测绘，ICP 备案与股权穿透', '定时扫描、暴露监测、通知推送；AI 助手与 MCP 接口'],
    },
    {
      kind: 'outro',
      name: '下一步',
      kicker: 'GET STARTED',
      title: '开源，可 SaaS 也可本地部署',
      body: 'MIT 许可。',
    },
  ],
  ui: {
    scrollHint: '滚动 / 方向键 翻页',
    play: '放映',
    pause: '暂停',
    back: '返回产品',
    sceneOf: ' / ',
  },
};

const en: Omit<ProductDeck, 'id' | 'mode'> = {
  name: 'NextAssets',
  scenes: [
    {
      kind: 'boot',
      name: 'Boot',
      kicker: 'GH0XE9 / PRODUCT',
      title: 'NextAssets',
      body: 'Attack surface analysis and asset management platform.',
    },
    {
      kind: 'intro',
      name: 'What it is',
      kicker: 'WHAT IT IS',
      title: 'Automated asset discovery and management',
      body: 'Multi-dimensional mapping across domains, IPs and ports for security practitioners and internet intelligence analysts — results cleaned, deduplicated and kept as a searchable asset base.',
      lines: ['DOMAIN', 'IP', 'PORT', 'SERVICE'],
    },
    {
      kind: 'stage',
      name: 'Nodes',
      kicker: 'NODES ONLINE',
      title: 'Elastic nodes, online at boot',
      body: 'Scanner nodes are dispatched into your own cloud account, register as soon as they are up, and reconnect on their own.',
      lines: ['Multi-cloud elastic nodes: cloud-init installs the scanner', 'NATS message queue: registration, heartbeat, token auth', 'Interrupted tasks are re-dispatched; per-node concurrency is configurable'],
    },
    {
      kind: 'stage',
      name: 'Dispatch',
      kicker: 'TARGET SLICING',
      title: 'Wide ranges, split and shared',
      body: 'Every target of a task is handed to every online node.',
      lines: ['Large ranges (/24+) and target lists expand automatically', 'Round-robin slicing spreads the load across all online nodes', 'Engines and tasks run in parallel without blocking each other'],
    },
    {
      kind: 'stage',
      name: 'Scan',
      kicker: 'DISTRIBUTED SCAN',
      title: 'Every node sweeps its own share',
      body: 'Two engines run over the same targets in parallel; results stream back live.',
      lines: ['Mapping engine: port scan, service identification, web probe, screenshots', 'fscan: fingerprinting, weak-password checks, built-in POCs', 'Untimed tasks: live progress and line-by-line logs throughout'],
    },
    {
      kind: 'stage',
      name: 'Harvest',
      kicker: 'HARVEST',
      title: 'Many nodes, one centre',
      body: "Every node's results travel the same way into the asset center.",
      lines: ['Aggregated by hash, deduplicated across tasks', 'Project → task → asset, traceable to its source', 'DSL search: ip / domain / port / country'],
    },
    {
      kind: 'stage',
      name: 'Ops',
      kicker: 'RISK & OPERATIONS',
      title: 'Risks surface, the platform keeps turning',
      body: 'Hits raise spikes; outside data flows in and the schedule runs.',
      lines: ['fscan hits go to the vulnerability center and link to assets', 'FOFA / Hunter / Quake passive mapping, ICP filing and equity lookup', 'Scheduled scans, exposure monitoring, notices; AI assistant and MCP interface'],
    },
    {
      kind: 'outro',
      name: 'Next',
      kicker: 'GET STARTED',
      title: 'Open source, SaaS or local',
      body: 'MIT licensed.',
    },
  ],
  ui: {
    scrollHint: 'Scroll / arrow keys',
    play: 'Play',
    pause: 'Pause',
    back: 'Back to products',
    sceneOf: ' / ',
  },
};

const ko: Omit<ProductDeck, 'id' | 'mode'> = {
  name: 'NextAssets',
  scenes: [
    {
      kind: 'boot',
      name: '부팅',
      kicker: 'GH0XE9 / PRODUCT',
      title: 'NextAssets',
      body: '공격 표면 분석과 자산 관리 플랫폼.',
    },
    {
      kind: 'intro',
      name: '소개',
      kicker: 'WHAT IT IS',
      title: '자동화 자산 탐지·관리 플랫폼',
      body: '기업 보안 담당자와 인터넷 인텔리전스 분석가를 위한 도메인·IP·포트 다차원 매핑. 수집 결과는 자동으로 정리·중복 제거되어 검색 가능한 자산 저장소로 쌓입니다.',
      lines: ['DOMAIN', 'IP', 'PORT', 'SERVICE'],
    },
    {
      kind: 'stage',
      name: '노드',
      kicker: 'NODES ONLINE',
      title: '탄력적 노드, 부팅 즉시 온라인',
      body: '자신의 클라우드 계정에 스캐너 노드를 내려받으면 설치 직후 등록되고, 연결이 끊겨도 스스로 다시 붙습니다.',
      lines: ['멀티클라우드 탄력 노드: cloud-init가 스캐너 자동 설치', 'NATS 메시지 큐: 등록·하트비트·Token 인증', '중단된 작업은 자동 재배분, 노드별 동시 실행 수 조절 가능'],
    },
    {
      kind: 'stage',
      name: '대상 배분',
      kicker: 'TARGET SLICING',
      title: '광대역 분할, 고르게 배분',
      body: '하나의 작업에 속한 모든 대상을 모든 온라인 노드가 나누어 수행합니다.',
      lines: ['대역(/24+)과 다중 대상 목록 자동 확장', '라운드 로빈 분할로 온라인 노드 전체에 고르게 배분', '멀티 엔진·멀티 태스크 병렬 실행'],
    },
    {
      kind: 'stage',
      name: '스캔',
      kicker: 'DISTRIBUTED SCAN',
      title: '각 노드가 자기 몫을 훑습니다',
      body: '두 엔진이 같은 대상을 병렬로 훑고, 결과는 실시간으로 돌아옵니다.',
      lines: ['매핑 엔진: 포트 스캔, 서비스 식별, Web 탐지, 사이트 캡처', 'fscan: 핑거프린트, 약한 암호 점검, 내장 POC 점검', '무제한 작업: 실시간 진행률과 줄 단위 로그 실시간 전송'],
    },
    {
      kind: 'stage',
      name: '적재',
      kicker: 'HARVEST',
      title: '여러 노드, 하나의 중심',
      body: '모든 노드의 결과가 같은 길로 자산 센터에 모입니다.',
      lines: ['hash 기반 집계로 작업 간 자산 중복 제거', '프로젝트 → 작업 → 자산, 출처 추적 가능', 'DSL 검색: ip / domain / port / country'],
    },
    {
      kind: 'stage',
      name: '운영',
      kicker: 'RISK & OPERATIONS',
      title: '위험이 드러나도, 멈추지 않습니다',
      body: '적중은 중심에 표시되고, 외부 데이터가 들어오며 예약대로 실행됩니다.',
      lines: ['fscan 적중은 취약점 센터에 보관되고 자산과 연결', 'FOFA / Hunter / Quake 패시브 매핑, ICP 등록·지분 조회', '예약 스캔·노출 모니터링·알림, AI 어시스턴트와 MCP 인터페이스'],
    },
    {
      kind: 'outro',
      name: '다음',
      kicker: 'GET STARTED',
      title: '오픈 소스, SaaS 또는 자체 호스팅',
      body: 'MIT 라이선스.',
    },
  ],
  ui: {
    scrollHint: '스크롤 / 방향키',
    play: '재생',
    pause: '일시정지',
    back: '제품으로 돌아가기',
    sceneOf: ' / ',
  },
};

const decks: Record<Locale, Omit<ProductDeck, 'id' | 'mode'>> = { zh, en, ko };

/** the path of a product's walkthrough, or null when it has none */
export const showcasePath = (id: string): string | null => (id === 'nextassets' ? '/products/nextassets/' : null);

export function getProductDeck(locale: Locale): ProductDeck {
  const base = decks[locale] ?? decks.zh;
  const stageCount = base.scenes.filter((s) => s.kind === 'stage').length;
  let k = 0;
  const scenes = base.scenes.map((s) => (s.kind === 'stage' ? { ...s, stageNo: ++k, stageCount } : s));
  return { id: 'nextassets', mode: 'nextassets', name: base.name, scenes, ui: base.ui };
}
