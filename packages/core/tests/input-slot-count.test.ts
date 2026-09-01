import { describe, expect, it } from 'vitest';
import { createNodeKindRegistry, getInputSlotCount } from '../src/execution/index.js';
import type { Node } from '../src/model/index.js';

/**
 * 입력 슬롯 arity 는 디스크립터가 소유한다. 호출처(검증기·UI)가 kind 별로
 * 개수를 다시 판정하지 않도록 이 쿼리 하나로 답이 나와야 한다.
 *
 * - `0`   : 입력을 받지 않는다 (inputAccepts 가 null 인 종류와 짝)
 * - `n>0` : 고정 슬롯 n 개
 * - `null`: 슬롯 인덱스로 구분되지 않는 다중 입력
 */

const pos = { x: 0, y: 0 };

const NODES: Record<string, Node> = {
  value: {
    kind: 'value',
    id: 'v',
    label: 'v',
    initialValue: { kind: 'numeric', n: 0, unitId: 'kg' },
    position: pos,
    combiner: 'sum',
    isFocal: false,
  },
  constant: {
    kind: 'constant',
    id: 'c',
    label: 'c',
    value: { kind: 'numeric', n: 1, unitId: 'free' },
    position: pos,
    isFocal: false,
  },
  condition: {
    kind: 'condition',
    id: 'cd',
    label: 'cd',
    operator: '>',
    threshold: 0,
    position: pos,
    isFocal: false,
  },
  'logic-gate': {
    kind: 'logic-gate',
    id: 'lg',
    label: 'lg',
    operator: 'and',
    position: pos,
    isFocal: false,
  },
  observe: {
    kind: 'observe',
    id: 'o',
    label: 'o',
    capacity: { kind: 'unbounded' },
    extraction: { kind: 'realtime' },
    visualization: 'sparkline',
    position: pos,
    isFocal: false,
  },
  expression: {
    kind: 'expression',
    id: 'x',
    label: 'x',
    latex: 'a + b',
    variables: ['a', 'b'],
    position: pos,
    isFocal: false,
  },
  generator: {
    kind: 'generator',
    id: 'g',
    label: 'g',
    params: { kind: 'counter', start: 0, step: 1 },
    position: pos,
    isFocal: false,
  },
  average: {
    kind: 'average',
    id: 'a',
    label: 'a',
    position: pos,
    isFocal: false,
  },
  stock: {
    kind: 'stock',
    id: 's',
    label: 's',
    unitId: 'kg',
    initialLevel: 0,
    capacity: { min: null, max: null },
    position: pos,
    isFocal: false,
  },
};

describe('getInputSlotCount', () => {
  it.each([
    ['value', null],
    ['constant', 0],
    ['condition', 1],
    ['logic-gate', null],
    ['observe', 1],
    ['expression', 2],
    ['generator', null],
    ['average', 1],
    ['stock', 2],
  ] as const)('%s → %s', (kind, expected) => {
    expect(getInputSlotCount(NODES[kind]!)).toBe(expected);
  });

  it('9종 전부가 디스크립터에 arity 를 선언한다', () => {
    // 새 종류를 추가하고 inputSlotCount 를 빠뜨리면 여기서 걸린다.
    expect(Object.keys(NODES)).toHaveLength(9);
    for (const node of Object.values(NODES)) {
      const count = getInputSlotCount(node);
      expect(count === null || Number.isInteger(count)).toBe(true);
    }
  });

  it('expression 의 arity 는 variables 를 따라간다', () => {
    const base = NODES.expression!;
    expect(getInputSlotCount({ ...base, variables: [] } as Node)).toBe(0);
    expect(getInputSlotCount({ ...base, variables: ['a', 'b', 'c'] } as Node)).toBe(3);
  });

  it('미등록 종류는 null 로 폴백한다 — 알 수 없는 arity 를 단정하지 않는다', () => {
    const empty = createNodeKindRegistry();
    expect(getInputSlotCount(NODES.stock!, empty)).toBeNull();
  });
});
