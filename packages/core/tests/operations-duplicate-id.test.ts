import { describe, expect, it } from 'vitest';
import { addEdge, addValueNode, createEmptyModel } from '../src/index.js';

/**
 * 중복 id 방어 — id 고유성은 호출자 계약이지만, 계약을 어긴 입력이 와도 모델
 * 무결성(nodeOrder/edgeOrder 의 키 유일성)은 깨지면 안 된다. add 류는 이미
 * 존재하는 id 면 no-op(같은 모델 참조 반환)으로 거부한다.
 */
describe('operations — 중복 id add 는 no-op', () => {
  const none = () => ({ kind: 'none' as const, params: {} });

  it('addValueNode 중복 id — 모델 불변, nodeOrder 중복 없음', () => {
    let m = createEmptyModel(0);
    m = addValueNode(m, { id: 'n', label: 'A', unitId: 'count', initialNumber: 1 });
    const before = m;
    m = addValueNode(m, { id: 'n', label: 'B', unitId: 'count', initialNumber: 9 });
    expect(m).toBe(before); // no-op — 같은 참조
    expect(m.nodeOrder.filter((id) => id === 'n')).toHaveLength(1);
    // 기존 노드 값도 덮어쓰이지 않음.
    const node = m.nodes['n'];
    expect(node?.label).toBe('A');
  });

  it('addEdge 중복 id — 모델 불변, edgeOrder 중복 없음', () => {
    let m = createEmptyModel(0);
    m = addValueNode(m, { id: 'a', label: 'A', unitId: 'count', initialNumber: 1 });
    m = addValueNode(m, { id: 'b', label: 'B', unitId: 'count', initialNumber: 2 });
    m = addEdge(m, { id: 'e', from: 'a', to: 'b', shape: none() });
    const before = m;
    m = addEdge(m, { id: 'e', from: 'a', to: 'b', shape: none() });
    expect(m).toBe(before); // no-op
    expect(m.edgeOrder.filter((id) => id === 'e')).toHaveLength(1);
  });
});
