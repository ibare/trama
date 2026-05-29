import { afterEach, describe, expect, it } from 'vitest';
import { isConditionNode, numericValue, outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — ConditionNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - 단일 입력 슬롯. value op threshold 가 참이면 입력값을 *단위 보존한 채* 통과,
 *     거짓이면 invalid (다음 노드에 도달 안 함). boolean 을 만들지 *않는다*.
 *   - 6 operator: '>', '<', '>=', '<=', '==', '!='.
 *   - threshold 는 number — 입력 단위 도메인의 raw 수치로 해석.
 *   - addEdge 의 slotIndex 는 0 또는 1 만 허용 (Expression/Condition 의 다입력 슬롯
 *     라우팅 정합). slot 2 이상은 reject.
 */
describe('L1 ConditionNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('추가 — operator/threshold 기본값', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addConditionNode({ label: '조건' });
    if (!node || !isConditionNode(node)) throw new Error('add 실패');

    expect(node.operator).toBe('>');
    expect(node.threshold).toBe(0);
    expect(node.kind).toBe('condition');

    // 입력 0개 단독 상태 — descriptor.initialValidSlots = [] 라 valid/pending
    // 둘 다 미포함 (입력 노드 자체가 없어 평가할 수가 없는 "토폴로지 미완" 상태).
    const exec = env.modelStore.getState().executionState;
    expect(exec.pendingOutputs.has(outputKey(node.id, 0))).toBe(false);
    expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  for (const op of ['>', '<', '>=', '<=', '==', '!='] as const) {
    it(`추가 — operator '${op}', threshold 명시`, () => {
      env = createTestModelStore({ paused: true });
      const node = env.modelStore
        .getState()
        .addConditionNode({ label: '조건', operator: op, threshold: 10 });
      if (!node || !isConditionNode(node)) throw new Error('add 실패');
      expect(node.operator).toBe(op);
      expect(node.threshold).toBe(10);

      assertStructuralInvariants(env.modelStore);
    });
  }

  it('operator patch — 6 op 순환', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addConditionNode({ label: 'c', operator: '>' });
    if (!node) throw new Error('add 실패');

    for (const op of ['<', '>=', '<=', '==', '!='] as const) {
      env.modelStore.getState().updateNode(node.id, { operator: op });
      const after = env.modelStore.getState().model.nodes[node.id];
      if (!after || !isConditionNode(after)) throw new Error('update 후');
      expect(after.operator).toBe(op);
    }
    assertStructuralInvariants(env.modelStore);
  });

  it('threshold patch', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConditionNode({ label: 'c', threshold: 5 });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { threshold: -3.14 });
    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isConditionNode(after)) throw new Error('update 후');
    expect(after.threshold).toBe(-3.14);

    assertStructuralInvariants(env.modelStore);
  });

  it('addEdge slot=0 정상 등록 (ConditionNode 입력)', () => {
    env = createTestModelStore({ paused: true });
    const src = env.modelStore
      .getState()
      .addNode({ label: 'src', unitId: 'count', initialNumber: 5 });
    const cond = env.modelStore
      .getState()
      .addConditionNode({ label: 'c', operator: '>', threshold: 3 });
    if (!src || !cond) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: src.id,
      to: cond.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });
    expect(edge).not.toBeNull();
    expect(edge!.slotIndex).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('addEdge slot=2 — reject (ConditionNode 는 slot 0/1 만)', () => {
    env = createTestModelStore({ paused: true });
    const src = env.modelStore
      .getState()
      .addNode({ label: 'src', unitId: 'count', initialNumber: 5 });
    const cond = env.modelStore.getState().addConditionNode({ label: 'c' });
    if (!src || !cond) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: src.id,
      to: cond.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 2,
    });
    expect(edge).toBeNull();
    expect(env.modelStore.getState().model.edgeOrder.length).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('label / isFocal / description patch — 의미 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConditionNode({ label: 'c', operator: '>', threshold: 10 });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, {
      label: '신',
      isFocal: true,
      description: '설명',
    });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isConditionNode(after)) throw new Error('update 후');
    expect(after.label).toBe('신');
    expect(after.isFocal).toBe(true);
    expect(after.description).toBe('설명');
    expect(after.operator).toBe('>');
    expect(after.threshold).toBe(10);

    assertStructuralInvariants(env.modelStore);
  });

  it('▶/⏸/reset — 입력 없는 단독 ConditionNode 는 영향 없음', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addConditionNode({ label: 'c' });
    if (!node) throw new Error('add 실패');

    env.timeSettingsStore.getState().setPaused(false);
    env.timeSettingsStore.getState().setPaused(true);
    env.modelStore.getState().resetSimulation();

    // 입력 없는 단독 상태는 valid/pending 둘 다 미포함 (변화 없음).
    expect(
      env.modelStore
        .getState()
        .executionState.pendingOutputs.has(outputKey(node.id, 0)),
    ).toBe(false);
    expect(
      env.modelStore
        .getState()
        .executionState.validOutputs.has(outputKey(node.id, 0)),
    ).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('재생 중 addConditionNode — null 반환', () => {
    env = createTestModelStore({ paused: false });
    const node = env.modelStore.getState().addConditionNode({ label: 'c' });
    expect(node).toBeNull();
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — 모두 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addConditionNode({ label: 'c' });
    if (!node) throw new Error('add 실패');
    const id = node.id;

    env.modelStore.getState().removeNode(id);
    const state = env.modelStore.getState();
    expect(state.model.nodes[id]).toBeUndefined();
    expect(state.executionState.pendingOutputs.has(outputKey(id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });
});
