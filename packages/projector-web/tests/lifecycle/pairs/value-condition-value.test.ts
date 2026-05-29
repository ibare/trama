import { afterEach, describe, expect, it } from 'vitest';
import { outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Value → Condition → Value 체인.
 *
 * contract:
 *   - ConditionNode 는 *데이터 게이트* 시맨틱: value op threshold 가 참이면 입력값을
 *     단위 보존한 채 통과, 거짓이면 invalid (다음 노드 도달 안 함).
 *   - 입력 슬롯 0 또는 1. addEdge 가 slot 검증 (slot 2+ reject).
 *   - 정적 시점에는 펄스 cascade 가 없어 downstream 은 pending. 실제 통과/차단
 *     평가는 펄스 도착 시점.
 */
describe('L2 Value → Condition → Value 페어', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('A → Cond → B 체인 — 정적 시점 상태', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 15 });
    const cond = env.modelStore
      .getState()
      .addConditionNode({ label: '>10', operator: '>', threshold: 10 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !cond || !b) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: cond.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });
    env.modelStore.getState().addEdge({
      from: cond.id,
      to: b.id,
      shape: { kind: 'none', params: {} },
    });

    const exec = env.modelStore.getState().executionState;
    // A: 권위 유지
    expect(exec.validOutputs.has(outputKey(a.id, 0))).toBe(true);
    // Cond: 입력 도착 전이라 valid 아님 (initialValidSlots=[])
    expect(exec.validOutputs.has(outputKey(cond.id, 0))).toBe(false);
    // B: incoming edge 있어 pending
    expect(exec.pendingOutputs.has(outputKey(b.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('Condition slot 0 / slot 1 둘 다 입력 허용', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const cond = env.modelStore.getState().addConditionNode({ label: 'c' });
    if (!a || !cond) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: cond.id,
        shape: { kind: 'none', params: {} },
        slotIndex: 0,
      }),
    ).not.toBeNull();
    // slot 1 도 OK
    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: cond.id,
        shape: { kind: 'none', params: {} },
        slotIndex: 1,
      }),
    ).not.toBeNull();

    assertStructuralInvariants(env.modelStore);
  });

  it('Condition slot 2 — reject (slot 0/1 만 허용)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const cond = env.modelStore.getState().addConditionNode({ label: 'c' });
    if (!a || !cond) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: a.id,
      to: cond.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 2,
    });
    expect(edge).toBeNull();
    expect(env.modelStore.getState().model.edgeOrder.length).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('같은 slot 두 번 — 두 번째 reject (slot 점유)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 3 });
    const cond = env.modelStore.getState().addConditionNode({ label: 'c' });
    if (!a || !b || !cond) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: cond.id,
        shape: { kind: 'none', params: {} },
        slotIndex: 0,
      }),
    ).not.toBeNull();
    // 같은 slot 0 두 번째 — reject
    expect(
      env.modelStore.getState().addEdge({
        from: b.id,
        to: cond.id,
        shape: { kind: 'none', params: {} },
        slotIndex: 0,
      }),
    ).toBeNull();

    assertStructuralInvariants(env.modelStore);
  });

  it('Condition operator/threshold patch — 체인 구조 보존', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 15 });
    const cond = env.modelStore
      .getState()
      .addConditionNode({ label: 'c', operator: '>', threshold: 10 });
    if (!a || !cond) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: cond.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });

    env.modelStore
      .getState()
      .updateNode(cond.id, { operator: '<=', threshold: 20 });

    // edge 그대로 + cond 갱신
    expect(env.modelStore.getState().model.edgeOrder.length).toBe(1);
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode Cond — A→Cond / Cond→B 두 edge 자동 정리', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 15 });
    const cond = env.modelStore.getState().addConditionNode({ label: 'c' });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !cond || !b) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: cond.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });
    env.modelStore.getState().addEdge({
      from: cond.id,
      to: b.id,
      shape: { kind: 'none', params: {} },
    });

    env.modelStore.getState().removeNode(cond.id);

    const state = env.modelStore.getState();
    expect(state.model.nodes[cond.id]).toBeUndefined();
    expect(state.model.edgeOrder.length).toBe(0);
    // A 와 B 는 각자 단독 — A valid, B 권위 회복
    expect(state.executionState.validOutputs.has(outputKey(a.id, 0))).toBe(true);
    expect(state.executionState.validOutputs.has(outputKey(b.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });
});
