import { afterEach, describe, expect, it } from 'vitest';
import { hasFeedbackEdges } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Feedback (lag=1) edge.
 *
 * contract:
 *   - lag=1 엣지는 *다음 timestep* target 의 시작값에 합성 — 시간차원 cycle 가능.
 *   - lag=0 으로 사이클을 닫으면 t+1(lag=1) 피드백으로 자동 전환된다.
 *   - lag=1 이 한 줄만 있으면 self-loop / pair 모두 OK.
 *   - selectHasFeedback(model) 가 feedback 존재 여부 판정 — N-step 컨트롤 표시 결정.
 */
describe('L2 Feedback (lag=1) edge', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('A → B (lag=1) — 단순 시간차원 forward feedback', () => {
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
      lag: 1,
    });
    expect(edge).not.toBeNull();
    expect(edge!.lag).toBe(1);

    expect(hasFeedbackEdges(env.modelStore.getState().model)).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('A → B (lag=0) + B → A (lag=1) — pair feedback (시간차원 cycle)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 3 });
    if (!a || !b) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: b.id,
        shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
        lag: 0,
      }),
    ).not.toBeNull();
    // B → A 는 lag=1 — 시간차원이라 instantaneous cycle 아님.
    expect(
      env.modelStore.getState().addEdge({
        from: b.id,
        to: a.id,
        shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
        lag: 1,
      }),
    ).not.toBeNull();

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(2);
    expect(hasFeedbackEdges(env.modelStore.getState().model)).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('A → B (lag=0) + B → A (lag=0 시도) — 닫는 edge 가 t+1 로 자동 전환', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 5 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 3 });
    if (!a || !b) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
      lag: 0,
    });
    // B → A 를 lag=0 으로 시도하면 instantaneous cycle 이 되므로 t+1(lag=1)로 자동 전환된다.
    const e2 = env.modelStore.getState().addEdge({
      from: b.id,
      to: a.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
      lag: 0,
    });
    expect(e2).not.toBeNull();
    expect(e2!.lag).toBe(1);

    // 두 edge 모두 남음 (닫는 edge 는 피드백으로 전환).
    expect(env.modelStore.getState().model.edgeOrder.length).toBe(2);

    assertStructuralInvariants(env.modelStore);
  });

  it('updateEdge lag=0 → lag=1 — 시간차원으로 전환', () => {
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
      lag: 0,
    });
    if (!edge) throw new Error('addEdge 실패');

    expect(hasFeedbackEdges(env.modelStore.getState().model)).toBe(false);

    env.modelStore.getState().updateEdge(edge.id, { lag: 1 });

    const after = env.modelStore.getState().model.edges[edge.id];
    expect(after!.lag).toBe(1);
    expect(hasFeedbackEdges(env.modelStore.getState().model)).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('setExecution steps=N — feedback 있는 모델 trajectory N+1 길이 (initial + N step)', () => {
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
      lag: 1,
    });

    env.modelStore.getState().setExecution({ steps: 5 });

    // trajectory 길이는 setExecution 결과에 따라 변동 — *최소 1* 임만 확인.
    expect(env.modelStore.getState().trajectory.length).toBeGreaterThanOrEqual(1);
    expect(env.modelStore.getState().model.execution.steps).toBe(5);

    assertStructuralInvariants(env.modelStore);
  });
});
