import { afterEach, describe, expect, it } from 'vitest';
import {
  booleanValue,
  numericValue,
  outputKey,
  isConstantNode,
} from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — ConstantNode 단독 라이프사이클.
 *
 * ConstantNode 의 의미적 contract:
 *   - 입력 0개 / 출력 1개. value 가 모든 시점에 동일하게 출력.
 *   - 시간 진행·paused 토글·reset 어느 것에도 value 가 변하지 않는다.
 *   - numeric / boolean 두 ValueKind 모두 지원. numeric 은 unitId 보존.
 *   - constantKey 는 카탈로그 참조용 메타데이터 — propagate 결과에는 영향 없음.
 *
 * 모든 시나리오 마지막에 `assertStructuralInvariants` 로 store 가 무효 상태로
 * 빠지지 않았는지 확인. mutation 후 schema 통과·orphan 0·valid∩pending=∅ 등
 * 보편 조건은 한 자리에서 검증.
 */
describe('L1 ConstantNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  // ───────────────────────────────────────────────────────────────
  // 추가 — ValueKind / 단위 / constantKey 의 모든 사례
  // ───────────────────────────────────────────────────────────────

  it('numeric raw — number 인자는 free 단위 NumericValue 로 wrap 된다', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addConstantNode({ label: 'π', value: 3.14 });

    expect(node).not.toBeNull();
    expect(node!.kind).toBe('constant');
    expect(isConstantNode(node!)).toBe(true);
    if (!isConstantNode(node!)) throw new Error('unreachable');
    expect(node!.value).toEqual(numericValue(3.14, 'free'));

    const exec = env.modelStore.getState().executionState;
    expect(exec.values[node!.id]).toEqual(numericValue(3.14, 'free'));
    expect(exec.validOutputs.has(outputKey(node!.id, 0))).toBe(true);
    expect(exec.pendingOutputs.has(outputKey(node!.id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('numeric specific unit — unitId 가 그대로 보존된다', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: '중력', value: numericValue(9.81, 'mass-kg') });

    if (!node || !isConstantNode(node)) throw new Error('add 실패');
    expect(node.value).toEqual(numericValue(9.81, 'mass-kg'));

    const exec = env.modelStore.getState().executionState;
    expect(exec.values[node.id]).toEqual(numericValue(9.81, 'mass-kg'));

    assertStructuralInvariants(env.modelStore);
  });

  it('boolean — booleanValue 그대로 출력', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: '참', value: booleanValue(true) });

    if (!node || !isConstantNode(node)) throw new Error('add 실패');
    expect(node.value).toEqual(booleanValue(true));

    const exec = env.modelStore.getState().executionState;
    expect(exec.values[node.id]).toEqual(booleanValue(true));
    expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('constantKey 지정 — 카탈로그 참조 메타가 모델에 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addConstantNode({
      label: 'π',
      value: numericValue(Math.PI, 'free'),
      constantKey: 'pi',
    });

    if (!node || !isConstantNode(node)) throw new Error('add 실패');
    expect(node.constantKey).toBe('pi');
    expect(node.value).toEqual(numericValue(Math.PI, 'free'));

    // executionState 출력 값은 constantKey 와 무관 — value 그대로.
    const exec = env.modelStore.getState().executionState;
    expect(exec.values[node.id]).toEqual(numericValue(Math.PI, 'free'));

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // patch — 시각/라벨/값 변경의 의미 분리
  // ───────────────────────────────────────────────────────────────

  it('label 만 변경 — value 와 executionState 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: '구', value: numericValue(7, 'free') });
    if (!node) throw new Error('add 실패');

    const valuesBefore = env.modelStore.getState().executionState.values[node.id];

    env.modelStore.getState().updateNode(node.id, { label: '신' });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isConstantNode(after)) throw new Error('update 후 노드 없음');
    expect(after.label).toBe('신');
    expect(after.value).toEqual(numericValue(7, 'free'));
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(valuesBefore);

    assertStructuralInvariants(env.modelStore);
  });

  it('value 변경 — executionState.values 가 즉시 갱신', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: 'k', value: numericValue(1, 'free') });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { value: numericValue(42, 'free') });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isConstantNode(after)) throw new Error('update 후 노드 없음');
    expect(after.value).toEqual(numericValue(42, 'free'));
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(42, 'free'),
    );

    assertStructuralInvariants(env.modelStore);
  });

  it('isFocal 토글 — value 와 executionState 무영향', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: 'k', value: numericValue(5, 'free') });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { isFocal: true });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isConstantNode(after)) throw new Error('update 후 노드 없음');
    expect(after.isFocal).toBe(true);
    expect(after.value).toEqual(numericValue(5, 'free'));

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // 라이프사이클 — 시간 / paused 토글 / reset 영향 없음
  // ───────────────────────────────────────────────────────────────

  it('▶/⏸ 토글 반복 — value 와 executionState 그대로', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: 'k', value: numericValue(3, 'free') });
    if (!node) throw new Error('add 실패');

    env.timeSettingsStore.getState().setPaused(false); // ▶
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(3, 'free'),
    );

    env.timeSettingsStore.getState().setPaused(true); // ⏸
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(3, 'free'),
    );

    env.timeSettingsStore.getState().setPaused(false); // ▶ 재진입
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(3, 'free'),
    );

    assertStructuralInvariants(env.modelStore);
  });

  it('resetSimulation — ConstantNode 값은 reset 영향 없음 (입력 0개라 권위 보존)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: 'k', value: numericValue(8, 'free') });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().resetSimulation();

    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(8, 'free'),
    );
    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(node.id, 0)),
    ).toBe(true);
    expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // 잠금 — paused 외에는 mutation 차단 (assertEditable 가드)
  // ───────────────────────────────────────────────────────────────

  it('재생 중 addConstantNode — null 반환, 모델 무변경', () => {
    env = createTestModelStore({ paused: false }); // ▶ 상태로 시작
    const nodeCountBefore = env.modelStore.getState().model.nodeOrder.length;

    const node = env.modelStore
      .getState()
      .addConstantNode({ label: 'k', value: numericValue(1, 'free') });

    expect(node).toBeNull();
    expect(env.modelStore.getState().model.nodeOrder.length).toBe(nodeCountBefore);

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // 삭제 — orphan 정리
  // ───────────────────────────────────────────────────────────────

  it('removeNode — nodes/order/executionState 에서 깨끗이 사라짐', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addConstantNode({ label: 'k', value: numericValue(5, 'free') });
    if (!node) throw new Error('add 실패');
    const id = node.id;

    env.modelStore.getState().removeNode(id);

    const state = env.modelStore.getState();
    expect(state.model.nodes[id]).toBeUndefined();
    expect(state.model.nodeOrder).not.toContain(id);
    expect(state.executionState.values[id]).toBeUndefined();
    expect(state.executionState.validOutputs.has(outputKey(id, 0))).toBe(false);
    expect(state.executionState.pendingOutputs.has(outputKey(id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // 독립성 — 여러 ConstantNode 가 서로 간섭 없음
  // ───────────────────────────────────────────────────────────────

  it('여러 ConstantNode — 각자의 value 가 독립 유지', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addConstantNode({ label: 'a', value: numericValue(1, 'free') });
    const b = env.modelStore
      .getState()
      .addConstantNode({ label: 'b', value: numericValue(2, 'free') });
    const c = env.modelStore
      .getState()
      .addConstantNode({ label: 'c', value: booleanValue(true) });
    if (!a || !b || !c) throw new Error('add 실패');

    // 하나만 변경
    env.modelStore.getState().updateNode(b.id, { value: numericValue(99, 'free') });

    const exec = env.modelStore.getState().executionState;
    expect(exec.values[a.id]).toEqual(numericValue(1, 'free')); // 그대로
    expect(exec.values[b.id]).toEqual(numericValue(99, 'free')); // 갱신
    expect(exec.values[c.id]).toEqual(booleanValue(true)); // 그대로

    assertStructuralInvariants(env.modelStore);
  });
});
