import { describe, expect, it } from 'vitest';
import {
  formatDiagnostics,
  hasErrors,
  validateTrama,
  type TramaDiagnostic,
} from '../src/validate.js';
import type { TramaDocument, TramaEdge, TramaNode } from '../src/schema/index.js';

const pos = { x: 0, y: 0 };

function doc(nodes: TramaNode[], edges: TramaEdge[] = []): TramaDocument {
  return {
    trama: '1',
    id: 'm',
    question: null,
    createdAt: 0,
    updatedAt: 0,
    execution: { steps: 10, stepUnit: null },
    nodes,
    edges,
  };
}

const value = (id: string, over: Partial<Extract<TramaNode, { kind: 'value' }>> = {}) =>
  ({
    kind: 'value',
    id,
    label: id,
    initialValue: { kind: 'numeric', n: 0, unitId: 'kg' },
    position: pos,
    combiner: 'sum',
    isFocal: true,
    ...over,
  }) as TramaNode;

const constant = (id: string, over: Record<string, unknown> = {}) =>
  ({
    kind: 'constant',
    id,
    label: id,
    value: { kind: 'numeric', n: 1, unitId: 'kg' },
    position: pos,
    isFocal: false,
    ...over,
  }) as TramaNode;

const edge = (id: string, from: string, to: string, over: Partial<TramaEdge> = {}) =>
  ({
    id,
    from,
    to,
    shape: { kind: 'none', params: {} },
    inverted: false,
    lag: 0,
    ...over,
  }) as TramaEdge;

const codes = (ds: TramaDiagnostic[]) => ds.map((d) => d.code);

describe('validateTrama — 정상 문서', () => {
  it('진단이 없다', () => {
    const d = validateTrama(doc([constant('c'), value('v')], [edge('e', 'c', 'v')]));
    expect(d).toEqual([]);
    expect(hasErrors(d)).toBe(false);
  });
});

describe('validateTrama — 구조', () => {
  it('중복 node id 를 잡는다', () => {
    const d = validateTrama(doc([value('v'), value('v')]));
    expect(codes(d)).toContain('duplicate-node-id');
  });

  it('중복 edge id 를 잡는다', () => {
    const d = validateTrama(
      doc([constant('c'), value('v')], [edge('e', 'c', 'v'), edge('e', 'c', 'v')]),
    );
    expect(codes(d)).toContain('duplicate-edge-id');
  });

  it('존재하지 않는 노드를 가리키는 엣지를 잡는다 — parseTrama 는 통과시킨다', () => {
    const d = validateTrama(doc([value('v')], [edge('e', 'ghost', 'v')]));
    expect(codes(d)).toContain('edge-dangling');
    expect(d.find((x) => x.code === 'edge-dangling')?.path).toBe('edges[0].from');
  });

  it('lag=0 사이클을 진단으로 낸다 — throw 하지 않는다', () => {
    const d = validateTrama(
      doc([value('a'), value('b')], [edge('e1', 'a', 'b'), edge('e2', 'b', 'a')]),
    );
    expect(codes(d)).toContain('instantaneous-cycle');
  });

  it('observe 사이클에서도 스택이 무너지지 않는다', () => {
    const observe = (id: string) =>
      ({
        kind: 'observe',
        id,
        label: id,
        capacity: { kind: 'unbounded' },
        extraction: { kind: 'realtime' },
        visualization: 'sparkline',
        position: pos,
        isFocal: false,
      }) as TramaNode;
    const d = validateTrama(
      doc([observe('o1'), observe('o2')], [edge('e1', 'o1', 'o2'), edge('e2', 'o2', 'o1')]),
    );
    expect(codes(d)).toContain('instantaneous-cycle');
  });
});

describe('validateTrama — 참조 키', () => {
  it('없는 combiner 를 잡는다', () => {
    const d = validateTrama(doc([value('v', { combiner: 'nope' })]));
    expect(codes(d)).toContain('unknown-combiner');
  });

  it('combiner 의 valueKind 불일치를 잡는다', () => {
    const d = validateTrama(
      doc([value('v', { initialValue: { kind: 'boolean', b: true }, combiner: 'sum' })]),
    );
    expect(codes(d)).toContain('combiner-kind-mismatch');
  });

  it('없는 constantKey 를 잡는다', () => {
    const d = validateTrama(doc([constant('c', { constantKey: 'nope' })]));
    expect(codes(d)).toContain('unknown-constant-key');
  });

  it('없는 단위를 잡는다', () => {
    const d = validateTrama(
      doc([value('v', { initialValue: { kind: 'numeric', n: 0, unitId: 'furlong' } })]),
    );
    expect(codes(d)).toContain('unknown-unit');
  });

  it('skin·visualization 은 허용 목록이 주입될 때만 검사한다', () => {
    const withSkin = doc([value('v', { skin: { kind: 'made-up', params: {} } })]);
    expect(codes(validateTrama(withSkin))).not.toContain('unknown-skin');
    expect(codes(validateTrama(withSkin, { allowedSkinKinds: ['cell-array'] }))).toContain(
      'unknown-skin',
    );
  });
});

describe('validateTrama — 엣지', () => {
  it('입력을 받지 않는 노드로 향하는 엣지를 잡는다', () => {
    const d = validateTrama(doc([value('v'), constant('c')], [edge('e', 'v', 'c')]));
    expect(codes(d)).toContain('input-not-accepted');
  });

  it('슬롯 범위를 벗어난 slotIndex 를 잡는다 — stock 은 슬롯 2개', () => {
    const stock = {
      kind: 'stock',
      id: 's',
      label: 's',
      unitId: 'kg',
      initialLevel: 0,
      capacity: { min: null, max: null },
      position: pos,
      isFocal: false,
    } as TramaNode;
    const d = validateTrama(doc([constant('c'), stock], [edge('e', 'c', 's', { slotIndex: 2 })]));
    expect(codes(d)).toContain('slot-out-of-range');
  });

  it('expression 의 슬롯 수는 variables 를 따라간다', () => {
    const expr = {
      kind: 'expression',
      id: 'x',
      label: 'x',
      latex: 'a + b',
      variables: ['a', 'b'],
      position: pos,
      isFocal: false,
    } as TramaNode;
    const ok = validateTrama(doc([constant('c'), expr], [edge('e', 'c', 'x', { slotIndex: 1 })]));
    expect(codes(ok)).not.toContain('slot-out-of-range');
    const bad = validateTrama(doc([constant('c'), expr], [edge('e', 'c', 'x', { slotIndex: 2 })]));
    expect(codes(bad)).toContain('slot-out-of-range');
  });

  it('없는 shape 과 잘못된 params 를 잡는다', () => {
    const d = validateTrama(
      doc([constant('c'), value('v')], [edge('e', 'c', 'v', { shape: { kind: 'nope', params: {} } })]),
    );
    expect(codes(d)).toContain('unknown-shape');
    const d2 = validateTrama(
      doc(
        [constant('c'), value('v')],
        [edge('e', 'c', 'v', { shape: { kind: 'linear', params: { slope: 'x' } } })],
      ),
    );
    expect(codes(d2)).toContain('invalid-shape-params');
  });

  it('피드백 대상이 될 수 없는 노드로 향하는 lag=1 엣지를 잡는다', () => {
    const d = validateTrama(doc([value('v'), constant('c')], [edge('e', 'v', 'c', { lag: 1 })]));
    expect(codes(d)).toContain('feedback-target-invalid');
  });

  it('포트 종류 불일치를 잡는다 — boolean 출력이 numeric 입력으로', () => {
    const flag = value('flag', { initialValue: { kind: 'boolean', b: true }, combiner: 'and' });
    const num = value('num');
    const d = validateTrama(doc([flag, num], [edge('e', 'flag', 'num')]));
    expect(codes(d)).toContain('port-type-mismatch');
  });
});

describe('validateTrama — 경고', () => {
  it('focal 노드가 없으면 경고한다', () => {
    const d = validateTrama(doc([value('v', { isFocal: false })]));
    expect(codes(d)).toContain('no-focal-node');
    expect(hasErrors(d)).toBe(false);
  });

  it('position 이 없으면 경고한다 — 문서로는 유효하나 그려지지 않는다', () => {
    const d = validateTrama(doc([value('v', { position: null })]));
    expect(codes(d)).toContain('missing-position');
  });

  it('고립된 노드를 경고한다', () => {
    const d = validateTrama(doc([constant('c'), value('v')], []));
    expect(codes(d).filter((c) => c === 'isolated-node')).toHaveLength(2);
  });

  it('과도한 steps 를 경고한다', () => {
    const base = doc([value('v')]);
    const d = validateTrama({ ...base, execution: { steps: 99_999, stepUnit: null } });
    expect(codes(d)).toContain('steps-out-of-range');
  });
});

describe('formatDiagnostics', () => {
  it('재시도 프롬프트에 붙일 한 덩어리 텍스트를 만든다', () => {
    const d = validateTrama(doc([value('v', { combiner: 'nope' })]));
    const text = formatDiagnostics(d);
    expect(text).toContain('[error]');
    expect(text).toContain('unknown-combiner');
    expect(text.split('\n')).toHaveLength(d.length);
  });
});
