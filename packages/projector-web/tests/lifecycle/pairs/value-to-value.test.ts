import { afterEach, describe, expect, it } from 'vitest';
import { outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Value → Value 페어 (linear shape).
 *
 * contract:
 *   - 단독 ValueNode: initialValue 가 권위 → validOutputs 즉시 포함.
 *   - ValueNode 에 incoming edge 가 생기면 *권위 이양* — pendingOutputs 로 강등.
 *     executionState.values 는 initialValue 로 비치지만 validOutputs 에는 미포함.
 *   - edge 제거 시 권위 회복 — pending → valid 복귀.
 *   - linear shape 의 params (slope, offset) 는 model.edges 에 그대로 보존.
 *   - paused 상태에서는 펄스 도착이 없어 target executionState 가 source 의 변경에
 *     즉시 반영되지 않는다 — 펄스 도착 시점 시맨틱.
 */
describe('L2 Value → Value 페어 (linear shape)', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('단독 ValueNode 둘 — 각자 valid', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !b) throw new Error('add 실패');

    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(a.id, 0))).toBe(true);
    expect(exec.validOutputs.has(outputKey(b.id, 0))).toBe(true);
    expect(exec.pendingOutputs.size).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('A→B edge 추가 — B 권위 이양 (valid → pending)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !b) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });

    const exec = env.modelStore.getState().executionState;
    // A 는 권위 유지
    expect(exec.validOutputs.has(outputKey(a.id, 0))).toBe(true);
    // B 는 pending 으로 강등 — 첫 신호 미도착
    expect(exec.pendingOutputs.has(outputKey(b.id, 0))).toBe(true);
    expect(exec.validOutputs.has(outputKey(b.id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('addEdge — linear shape params 보존', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !b) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 2, offset: 3 } },
    });
    if (!edge) throw new Error('addEdge 실패');

    expect(edge.shape).toEqual({ kind: 'linear', params: { slope: 2, offset: 3 } });
    expect(edge.lag).toBe(0); // 기본 lag=0

    assertStructuralInvariants(env.modelStore);
  });

  it('removeEdge — B 권위 회복 (pending → valid)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !b) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });
    if (!edge) throw new Error('addEdge 실패');

    // B 가 pending 임을 확인
    expect(
      env.modelStore.getState().executionState.pendingOutputs.has(outputKey(b.id, 0)),
    ).toBe(true);

    env.modelStore.getState().removeEdge(edge.id);

    // B 권위 회복
    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(b.id, 0))).toBe(true);
    expect(exec.pendingOutputs.has(outputKey(b.id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode source — orphan edge 도 정리', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !b) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });

    env.modelStore.getState().removeNode(a.id);

    const state = env.modelStore.getState();
    expect(state.model.nodes[a.id]).toBeUndefined();
    // A 를 from 으로 하는 edge 가 자동 정리
    const remaining = state.model.edgeOrder
      .map((eid) => state.model.edges[eid]!)
      .filter((e) => e.from === a.id || e.to === a.id);
    expect(remaining.length).toBe(0);
    // B 권위 회복 — A 소실로 incoming edge 0
    expect(state.executionState.validOutputs.has(outputKey(b.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('paused source scrub — target executionState 변하지 않음 (펄스 없음)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !b) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });

    const bBefore = env.modelStore.getState().executionState.values[b.id];
    env.modelStore.getState().scrubInitialValue(a.id, 99);
    // paused 중이라 펄스 cascade 없음 — B 의 executionState.values 그대로.
    expect(env.modelStore.getState().executionState.values[b.id]).toEqual(bBefore);

    assertStructuralInvariants(env.modelStore);
  });

  it('addEdge slope=0 (zero shape) — 정상 등록', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    if (!a || !b) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 0, offset: 0 } },
    });
    expect(edge).not.toBeNull();

    assertStructuralInvariants(env.modelStore);
  });

  it('A→B + A→C — A 가 두 노드의 source (다출력 fan-out)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 0 });
    const c = env.modelStore
      .getState()
      .addNode({ label: 'C', unitId: 'count', initialNumber: 0 });
    if (!a || !b || !c) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: b.id,
        shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
      }),
    ).not.toBeNull();
    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: c.id,
        shape: { kind: 'linear', params: { slope: 2, offset: 1 } },
      }),
    ).not.toBeNull();

    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(a.id, 0))).toBe(true);
    expect(exec.pendingOutputs.has(outputKey(b.id, 0))).toBe(true);
    expect(exec.pendingOutputs.has(outputKey(c.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });
});
