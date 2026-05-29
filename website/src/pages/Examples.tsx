import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TramaEditor } from '@trama-chain/projector-web';
import { modelToDocument, serializeTrama } from '@trama-chain/core';
import { EXAMPLES, type ExampleSpec } from './examples-data.js';

const CANVAS_HEIGHT = 380;

interface PreparedExample extends ExampleSpec {
  json: string;
  fence: string;
}

function prepare(spec: ExampleSpec): PreparedExample {
  const model = spec.build();
  const json = serializeTrama(modelToDocument(model));
  const fence = `\`\`\`trama\n${json}\n\`\`\``;
  return { ...spec, json, fence };
}

function ExampleCard({ ex }: { ex: PreparedExample }): JSX.Element {
  const [tab, setTab] = useState<'model' | 'dsl'>('model');
  const [copied, setCopied] = useState(false);

  const copy = (): void => {
    void navigator.clipboard.writeText(ex.fence).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <section className="trama-example-card">
      <header className="trama-example-head">
        <span className="trama-example-chip">{ex.category}</span>
        <h2>{ex.title}</h2>
        <p>{ex.summary}</p>
      </header>

      <div className="trama-example-tabs" role="tablist" aria-label={`${ex.title} 표시 모드`}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'model'}
          className={tab === 'model' ? 'is-active' : undefined}
          onClick={() => setTab('model')}
        >
          모델
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'dsl'}
          className={tab === 'dsl' ? 'is-active' : undefined}
          onClick={() => setTab('dsl')}
        >
          DSL
        </button>
        <span className="trama-example-tab-spacer" />
        {tab === 'dsl' && (
          <button type="button" className="trama-example-copy" onClick={copy}>
            {copied ? '복사됨' : '복사'}
          </button>
        )}
      </div>

      {tab === 'model' ? (
        <div className="trama-example-canvas">
          <TramaEditor value={ex.json} readOnly height={CANVAS_HEIGHT} />
        </div>
      ) : (
        <pre className="trama-example-fence" style={{ height: CANVAS_HEIGHT }}>
          {ex.fence}
        </pre>
      )}
    </section>
  );
}

export default function Examples(): JSX.Element {
  const prepared = useMemo<ReadonlyArray<PreparedExample>>(
    () => EXAMPLES.map(prepare),
    [],
  );

  return (
    <article className="trama-examples">
      <header className="trama-examples-header">
        <h1>예제</h1>
        <p>
          기본 모델부터 복잡한 결합까지 15가지 — 각 예제는 <strong>모델</strong> 탭에서 캔버스로
          확인하고, <strong>DSL</strong> 탭에서 그대로 마크다운에 붙여 넣을 수 있다.
          직접 만들고 싶다면 <Link to="/playground">플레이그라운드</Link>로.
        </p>
        <p className="trama-examples-note-inline">
          ※ 모델 탭은 우상단 미니 플레이어로 재생 / 일시정지 / 리셋 / 속도 조절이 가능합니다. 편집은
          비활성 — 직접 만들어 보려면 DSL 을 복사해 플레이그라운드나 Tiptap × trama 호스트에 붙여 넣으세요.
        </p>
      </header>

      <div className="trama-examples-list">
        {prepared.map((ex) => (
          <ExampleCard key={ex.id} ex={ex} />
        ))}
      </div>

      <style>{`
        .trama-examples {
          max-width: 1080px;
          margin: 0 auto;
          padding: 4rem 1.5rem 6rem;
        }
        .trama-examples-header h1 {
          font-size: 2.25rem;
          margin: 0 0 0.75rem;
          letter-spacing: -0.015em;
        }
        .trama-examples-header p {
          color: var(--trama-fg-soft);
          margin: 0 0 0.75rem;
        }
        .trama-examples-note-inline {
          font-size: 0.875rem;
          color: var(--trama-fg-soft);
          margin: 0 0 2.5rem;
        }
        .trama-examples-list {
          display: grid;
          gap: 1.5rem;
        }
        .trama-example-card {
          background: var(--trama-bg);
          border: 1px solid var(--trama-border);
          border-radius: var(--trama-radius);
          padding: 1.25rem 1.25rem 0;
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }
        .trama-example-head {
          padding-bottom: 0.875rem;
        }
        .trama-example-chip {
          display: inline-block;
          padding: 0.125rem 0.5rem;
          background: var(--trama-bg-soft);
          color: var(--trama-fg-soft);
          border-radius: 999px;
          font-size: 0.6875rem;
          letter-spacing: 0.02em;
          margin-bottom: 0.5rem;
        }
        .trama-example-card h2 {
          margin: 0 0 0.375rem;
          font-size: 1.125rem;
          letter-spacing: -0.01em;
        }
        .trama-example-card p {
          margin: 0;
          color: var(--trama-fg-soft);
          font-size: 0.9375rem;
          line-height: 1.55;
        }
        .trama-example-tabs {
          display: flex;
          align-items: center;
          gap: 0.25rem;
          border-bottom: 1px solid var(--trama-border);
          padding-bottom: 0;
          margin: 0 -1.25rem;
          padding-left: 1.25rem;
          padding-right: 1.25rem;
        }
        .trama-example-tabs button {
          padding: 0.5rem 0.875rem;
          border: none;
          background: transparent;
          color: var(--trama-fg-soft);
          font-size: 0.8125rem;
          cursor: pointer;
          border-bottom: 2px solid transparent;
          margin-bottom: -1px;
        }
        .trama-example-tabs button:hover {
          color: var(--trama-fg);
        }
        .trama-example-tabs button.is-active {
          color: var(--trama-fg);
          border-bottom-color: var(--trama-accent);
        }
        .trama-example-tab-spacer {
          flex: 1;
        }
        .trama-example-copy {
          padding: 0.25rem 0.625rem !important;
          background: var(--trama-bg-soft) !important;
          color: var(--trama-fg) !important;
          border-radius: 4px !important;
          font-size: 0.75rem !important;
          border-bottom-color: transparent !important;
          margin-bottom: 0.375rem !important;
        }
        .trama-example-canvas {
          position: relative;
          margin: 0 -1.25rem;
        }
        .trama-example-fence {
          margin: 0 -1.25rem;
          padding: 1rem 1.25rem;
          background: var(--trama-bg-strong);
          color: var(--trama-fg-inverse);
          font-size: 0.75rem;
          line-height: 1.55;
          overflow: auto;
          white-space: pre;
        }
      `}</style>
    </article>
  );
}
