import { describe, expect, it } from 'vitest';
import {
  documentToModel,
  modelToDocument,
  serializeTrama,
  type TramaDocument,
  type TramaNode,
} from '../src/schema/index.js';

/**
 * document → model → document 왕복이 필드를 잃지 않는지 고정한다.
 *
 * `displayMode` 가 value·constant·logic-gate·generator 4종에서 양방향 모두
 * 누락돼 있었다 — 편집기에서 compact 로 바꿔 저장하면 다시 열 때 standard 로
 * 돌아갔다. 종류가 늘 때 같은 누락이 재발하지 않게 optional 필드까지 전부 채운
 * 문서로 왕복을 검사한다.
 */

const pos = { x: 12, y: 34 };

/** displayMode 를 갖는 8종 (expression 은 모델·스키마 모두 이 필드가 없다). */
const NODES: TramaNode[] = [
  {
    kind: 'value',
    id: 'v',
    label: '값',
    unitOverride: { min: 0, max: 10, step: 1, suffix: 'kg' },
    initialValue: { kind: 'numeric', n: 3, unitId: 'kg' },
    position: pos,
    combiner: 'sum',
    isFocal: true,
    description: '설명',
    skin: { kind: 'cell-array', params: { cells: 5 } },
    displayMode: 'compact',
  },
  {
    kind: 'constant',
    id: 'c',
    label: '상수',
    value: { kind: 'numeric', n: 3.14, unitId: 'free' },
    constantKey: 'pi',
    position: pos,
    isFocal: false,
    description: null,
    displayMode: 'compact',
  },
  {
    kind: 'condition',
    id: 'cd',
    label: '조건',
    operator: '>',
    threshold: 5,
    position: pos,
    isFocal: false,
    description: null,
    displayMode: 'compact',
  },
  {
    kind: 'logic-gate',
    id: 'lg',
    label: '게이트',
    operator: 'and',
    position: pos,
    isFocal: false,
    description: null,
    displayMode: 'compact',
  },
  {
    kind: 'observe',
    id: 'o',
    label: '관측',
    capacity: { kind: 'windowed', windowMs: 5000 },
    extraction: { kind: 'throttle', intervalMs: 250 },
    visualization: 'sparkline',
    position: pos,
    isFocal: false,
    description: null,
    displayMode: 'compact',
  },
  {
    kind: 'generator',
    id: 'g',
    label: '생성기',
    params: { kind: 'counter', start: 0, step: 2 },
    position: pos,
    isFocal: false,
    description: null,
    displayMode: 'compact',
  },
  {
    kind: 'average',
    id: 'a',
    label: '평균',
    position: pos,
    isFocal: false,
    description: null,
    displayMode: 'compact',
  },
  {
    kind: 'stock',
    id: 's',
    label: '탱크',
    unitId: 'kg',
    unitOverride: { min: 0, max: 100 },
    initialLevel: 10,
    capacity: { min: 0, max: 100 },
    position: pos,
    isFocal: false,
    description: null,
    displayMode: 'compact',
  },
  {
    kind: 'expression',
    id: 'x',
    label: '식',
    latex: 'a + b',
    variables: ['a', 'b'],
    preset: { key: 'add' },
    position: pos,
    isFocal: false,
    description: null,
  },
];

const DOC: TramaDocument = {
  trama: '1',
  id: 'mdl-roundtrip',
  question: '왕복에서 무엇이 사라지나?',
  createdAt: 1731234567890,
  updatedAt: 1731234567890,
  execution: { steps: 12, stepUnit: 'day' },
  nodes: NODES,
  edges: [
    {
      id: 'e1',
      from: 'c',
      to: 'x',
      shape: { kind: 'linear', params: { slope: 2, offset: 1 } },
      inverted: true,
      lag: 0,
      slotIndex: 1,
      sourceSlotIndex: 0,
      description: '엣지 설명',
    },
  ],
};

describe('document ↔ model 왕복', () => {
  it('문서 전체가 손실 없이 돌아온다', () => {
    expect(modelToDocument(documentToModel(DOC))).toEqual(DOC);
  });

  it.each(NODES.map((n) => [n.kind, n.id] as const))(
    '%s 노드의 모든 필드가 보존된다',
    (_kind, id) => {
      const back = modelToDocument(documentToModel(DOC));
      const original = DOC.nodes.find((n) => n.id === id);
      expect(back.nodes.find((n) => n.id === id)).toEqual(original);
    },
  );

  it('displayMode 가 8종 전부에서 보존된다', () => {
    const back = modelToDocument(documentToModel(DOC));
    const withMode = back.nodes.filter(
      (n) => 'displayMode' in n && n.displayMode === 'compact',
    );
    expect(withMode).toHaveLength(8);
  });

  it('노드·엣지 순서가 유지된다', () => {
    const back = modelToDocument(documentToModel(DOC));
    expect(back.nodes.map((n) => n.id)).toEqual(DOC.nodes.map((n) => n.id));
    expect(back.edges.map((e) => e.id)).toEqual(DOC.edges.map((e) => e.id));
  });

  it('직렬화 키 순서가 종류마다 일관된다 — isFocal 다음이 displayMode', () => {
    const out = JSON.parse(serializeTrama(DOC)) as {
      nodes: Record<string, unknown>[];
    };
    for (const node of out.nodes) {
      const keys = Object.keys(node);
      if (!keys.includes('displayMode')) continue;
      const after = keys[keys.indexOf('displayMode') - 1];
      // value 만 skin 이 사이에 낀다. 나머지는 isFocal 바로 다음.
      expect(after === 'isFocal' || after === 'skin').toBe(true);
      // extras 로 밀려나면 description 뒤에 붙는다 — 그게 아니어야 한다.
      expect(keys.indexOf('displayMode')).toBeLessThan(keys.indexOf('description'));
    }
  });
});