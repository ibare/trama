interface PackageEntry {
  name: string;
  role: string;
  description: string;
  exports: ReadonlyArray<string>;
  peer?: ReadonlyArray<string>;
  /** npm 에 발행되는 패키지. 나머지는 워크스페이스 내부용이다. */
  published?: boolean;
}

const packages: ReadonlyArray<PackageEntry> = [
  {
    name: '@trama-chain/core',
    role: '도메인 모델·실행·스키마·검증',
    description:
      '모델 타입, 함수 카테고리 정의, 실행 엔진(timestep, feedback), 단위(unit) 시스템, 스키마(Zod) 검증, 마크다운 ↔ JSON 직렬화 / 파싱. React 도 DOM 도 쓰지 않아 브라우저와 Node 양쪽에서 동작한다. 트라마의 모든 표면이 이 패키지 위에서 동작한다.',
    exports: [
      'createEmptyModel / addValueNode / connectEdge — 모델 조작',
      'modelToDocument / documentToModel — 모델 ↔ Document',
      'serializeTrama / parseTrama — Document ↔ JSON',
      'serializeTramaMarkdown / extractAndParseTramaFromMarkdown — 마크다운 펜스 round-trip',
      'validateTrama / hasErrors / formatDiagnostics — 진단 목록 검증 (core/validate)',
      'buildTramaSpec / SPEC_EXAMPLES — LLM 프롬프트용 문서 명세 (core/spec)',
      'executeModel / captureSnapshot — 실행과 스냅샷 (core/execution)',
      'TramaParseError, TramaSchema (Zod)',
    ],
    published: true,
  },
  {
    name: '@trama-chain/tokens',
    role: '디자인 토큰',
    description:
      'JSON으로 정의된 디자인 토큰을 TS 상수와 스코프된 CSS 변수로 빌드. 변수는 [data-trama-root] 셀렉터 안에서만 노출되어 외부 페이지의 Tailwind·전역 CSS와 충돌하지 않는다.',
    exports: ['tokens (TS 상수 트리)', 'tokens.css (스코프된 :root 셀렉터)'],
    published: true,
  },
  {
    name: '@trama-chain/layout',
    role: '노드 기하·그래프 자동 배치',
    description:
      '노드 한 개의 크기·핀·소켓 위치를 계산해 편집기와 정적 뷰어가 같은 기하를 공유하게 한다. 좌표가 없는 문서에 배치를 채워 넣는 자동 배치도 여기 있다 — 흐름을 좌에서 우로 놓고, 같은 문서면 항상 같은 좌표가 나온다. React 비의존.',
    exports: [
      'getNodeLayout — 노드 한 개의 크기·핀·소켓',
      'withAutoLayout — 문서의 빈 좌표를 채워 새 문서 반환',
      'autoLayoutPositions — 노드 중심 좌표 Map',
    ],
    published: true,
  },
  {
    name: '@trama-chain/projector-web',
    role: '풀 캔버스 인터랙티브 편집기',
    description:
      'React 컴포넌트로 노출되는 트라마 편집기. SVG 캔버스, 노드 인터랙션, shape 직접 조작, 식 편집, 상수 엣지, 실행 시각화를 모두 포함.',
    exports: [
      'TramaEditor — 풀 캔버스 컴포넌트 (value, onChange, readOnly)',
      'shapeRegistry / combinerRegistry — 등록된 함수·결합기 카탈로그',
      'useTrama — TramaEditor Provider 안에서 인스턴스별 store에 접근',
    ],
    peer: ['react ^19', 'react-dom ^19', 'fizzex ^0.6.0'],
  },
  {
    name: '@trama-chain/projector-static',
    role: '정적 읽기 전용 임베드',
    description:
      'TramaDocument 의 미리 박제된 NodeSnapshot 을 받아 인터랙션 없이 그래프를 SVG 로 그려주는 zero-compute 렌더러. 블로그·문서 사이트·PDF 출력에 적합.',
    exports: [
      'TramaStaticView — 정적 SVG 렌더러',
      'defaultStaticRenderers — 9 종 NodeKind 매핑',
      'renderStaticNode — 단일 노드 디스패처',
    ],
    peer: ['react ^19'],
  },
  {
    name: '@trama-chain/host-tiptap',
    role: 'Tiptap 노드 확장',
    description:
      'tramaBlock 펜스를 Tiptap NodeView로 마운트. 내부 React 트리는 호스트와 분리되어 ProseMirror 트랜잭션과 round-trip된다.',
    exports: [
      'TramaExtension — Tiptap Node.create 산출',
      'TRAMA_NODE_NAME, TRAMA_FENCE_LANG, TRAMA_FENCE_RE',
      'renderTramaFenceHTML / tramaNodeToMarkdown — 마크다운 round-trip',
      'mountTramaEditor — NodeView 안에서 호출하는 React 마운트 헬퍼',
      'bootstrapTrama — projector-web 스코프 CSS 1회 주입',
    ],
    peer: [
      '@tiptap/core ^3.22.5',
      '@tiptap/pm ^3.22.5',
      'react ^19',
      'react-dom ^19',
    ],
  },
  {
    name: '@trama-chain/tiptap',
    role: '외부 호스트용 단일 ESM 번들',
    description:
      'host-tiptap + projector-web + core를 Rollup으로 단일 파일에 인라인. 외부 호스트가 trama 패키지를 이것 하나만 의존하면 되도록 만든 배포 산출물. fizzex 는 React·Tiptap 과 함께 external 이라 호스트가 제공한다.',
    exports: ['(host-tiptap의 모든 공개 API와 동일한 표면)'],
    peer: [
      '@tiptap/core ^3.22.5',
      '@tiptap/pm ^3.22.5',
      'react ^19',
      'react-dom ^19',
      'fizzex ^0.6.0',
    ],
    published: true,
  },
  {
    name: '@trama-chain/static-projector',
    role: '정적 뷰어 단일 ESM 번들',
    description:
      'projector-static + core + layout + tokens 를 단일 파일에 인라인. 스냅샷이 담긴 문서를 계산 없이 SVG 로 그린다.',
    exports: ['(projector-static의 모든 공개 API와 동일한 표면)'],
    peer: ['react ^19'],
    published: true,
  },
];

export default function ApiReference(): JSX.Element {
  return (
    <article className="trama-api">
      <header className="trama-api-header">
        <h1>API 레퍼런스</h1>
        <p>
          워크스페이스 패키지의 공개 표면 개요. 각 패키지의 자세한 시그니처는 GitHub의 소스(또는 빌드 후
          <code> *.d.ts</code>)를 참고. <strong>npm</strong> 표시가 붙은 것은 레지스트리에서 바로 받을 수
          있고, 나머지는 워크스페이스 내부용이거나 번들에 인라인되어 나간다.
        </p>
      </header>

      <div className="trama-api-list">
        {packages.map((pkg) => (
          <section key={pkg.name} className="trama-api-card">
            <header>
              <h2>
                <code>{pkg.name}</code>
                {pkg.published && <span className="trama-api-npm">npm</span>}
              </h2>
              <span className="trama-api-role">{pkg.role}</span>
            </header>
            <p>{pkg.description}</p>
            <h3>주요 export</h3>
            <ul>
              {pkg.exports.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
            {pkg.peer && pkg.peer.length > 0 && (
              <>
                <h3>peer 의존성</h3>
                <ul>
                  {pkg.peer.map((p, i) => (
                    <li key={i}>
                      <code>{p}</code>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        ))}
      </div>

      <style>{`
        .trama-api {
          max-width: 960px;
          margin: 0 auto;
          padding: 4rem 1.5rem 6rem;
        }
        .trama-api-header h1 {
          font-size: 2.25rem;
          margin: 0 0 0.75rem;
          letter-spacing: -0.015em;
        }
        .trama-api-header p {
          color: var(--trama-fg-soft);
          margin: 0 0 2.5rem;
        }
        .trama-api-header code {
          background: var(--trama-bg-soft);
          padding: 0.0625rem 0.375rem;
          border-radius: 4px;
          font-size: 0.875em;
        }
        .trama-api-list { display: grid; gap: 1.25rem; }
        .trama-api-card {
          background: var(--trama-bg);
          border: 1px solid var(--trama-border);
          border-radius: var(--trama-radius);
          padding: 1.5rem 1.75rem;
        }
        .trama-api-card header {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          gap: 1rem;
          flex-wrap: wrap;
          margin-bottom: 0.5rem;
        }
        .trama-api-card h2 {
          margin: 0;
          font-size: 1.0625rem;
        }
        .trama-api-card h2 code {
          font-family: var(--trama-font-mono);
          background: transparent;
          padding: 0;
        }
        .trama-api-npm {
          margin-left: 0.5rem;
          font-family: var(--trama-font-mono);
          font-size: 0.6875rem;
          font-weight: 500;
          letter-spacing: 0.04em;
          color: var(--trama-fg-muted);
          border: 1px solid var(--trama-border);
          border-radius: 999px;
          padding: 0.0625rem 0.4375rem;
          vertical-align: 0.1em;
        }
        .trama-api-role {
          font-size: 0.8125rem;
          color: var(--trama-fg-muted);
        }
        .trama-api-card > p {
          color: var(--trama-fg-soft);
          margin: 0 0 1rem;
          font-size: 0.9375rem;
        }
        .trama-api-card h3 {
          margin: 1rem 0 0.5rem;
          font-size: 0.75rem;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--trama-fg-muted);
        }
        .trama-api-card ul {
          margin: 0;
          padding-left: 1.25rem;
          color: var(--trama-fg-soft);
          font-size: 0.9375rem;
        }
        .trama-api-card ul li { margin-bottom: 0.25rem; }
        .trama-api-card code {
          font-family: var(--trama-font-mono);
          font-size: 0.875em;
          background: var(--trama-bg-soft);
          padding: 0.0625rem 0.375rem;
          border-radius: 4px;
        }
      `}</style>
    </article>
  );
}
