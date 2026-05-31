import { afterEach, describe, expect, it } from 'vitest';
import { outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Edge 가드: instantaneous cycle 거부, updateEdge 의 lag/from/to 변경 가드.
 *
 * contract:
 *   - addEdge: lag=0 으로 cycle(back-edge, self-loop 포함) 형성 시 t+1 피드백(lag=1)으로
 *     자동 전환해 추가 (instantaneous DAG 유지). 거부하지 않는다.
 *   - updateEdge: lag/from/to 변경 후 cycle 형성 시 reject. 변경 전 모델은 보존.
 *   - removeEdge: incoming edge 모두 사라진 target 은 권위 회복 (pending → valid).
 *   - source-target 페어로 여러 edge 가능 (다른 shape 같은 페어).
 */
describe('L2 Edge 가드 (cycle / update / remove)', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('lag=0 multi-hop cycle — A→B→C→A 의 마지막 edge 가 t+1 로 자동 전환', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 1 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 2 });
    const c = env.modelStore
      .getState()
      .addNode({ label: 'C', unitId: 'count', initialNumber: 3 });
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
        from: b.id,
        to: c.id,
        shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
      }),
    ).not.toBeNull();
    // C → A 는 cycle 닫힘 — lag 미지정(0)으로 시도하면 t+1(lag=1)로 자동 전환되어 추가된다.
    const back = env.modelStore.getState().addEdge({
      from: c.id,
      to: a.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });
    expect(back).not.toBeNull();
    expect(back!.lag).toBe(1);

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(3);
    assertStructuralInvariants(env.modelStore);
  });

  it('lag=1 multi-hop — cycle OK (시간차원)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 1 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 2 });
    const c = env.modelStore
      .getState()
      .addNode({ label: 'C', unitId: 'count', initialNumber: 3 });
    if (!a || !b || !c) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: b.id,
        shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
        lag: 0,
      }),
    ).not.toBeNull();
    expect(
      env.modelStore.getState().addEdge({
        from: b.id,
        to: c.id,
        shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
        lag: 0,
      }),
    ).not.toBeNull();
    // C → A 가 lag=1 — instantaneous cycle 아님.
    expect(
      env.modelStore.getState().addEdge({
        from: c.id,
        to: a.id,
        shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
        lag: 1,
      }),
    ).not.toBeNull();

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(3);
    assertStructuralInvariants(env.modelStore);
  });

  it('updateEdge lag=1 → lag=0 — cycle 형성 시 reject (변경 안 됨)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 1 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 2 });
    if (!a || !b) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
      lag: 0,
    });
    const back = env.modelStore.getState().addEdge({
      from: b.id,
      to: a.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
      lag: 1,
    });
    if (!back) throw new Error('back edge 실패');

    // back edge 를 lag=1 → lag=0 으로 변경 시도 → instantaneous cycle → reject.
    env.modelStore.getState().updateEdge(back.id, { lag: 0 });

    // lag 은 1 유지 (변경 reject 됨).
    const after = env.modelStore.getState().model.edges[back.id];
    expect(after!.lag).toBe(1);

    assertStructuralInvariants(env.modelStore);
  });

  it('updateEdge to 변경 — 새 target 으로 라우팅', () => {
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

    const edge = env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });
    if (!edge) throw new Error('addEdge 실패');

    // B 가 pending, C 가 valid.
    expect(
      env.modelStore.getState().executionState.pendingOutputs.has(outputKey(b.id, 0)),
    ).toBe(true);
    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(c.id, 0)),
    ).toBe(true);

    // edge 의 to 를 C 로 변경.
    env.modelStore.getState().updateEdge(edge.id, { to: c.id });

    const after = env.modelStore.getState().model.edges[edge.id];
    expect(after!.to).toBe(c.id);
    // B 권위 회복, C 가 pending.
    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(b.id, 0)),
    ).toBe(true);
    expect(
      env.modelStore.getState().executionState.pendingOutputs.has(outputKey(c.id, 0)),
    ).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('shape patch — edge.shape 갱신, 권위 영향 없음', () => {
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

    env.modelStore.getState().updateEdge(edge.id, {
      shape: { kind: 'linear', params: { slope: 3, offset: 2 } },
    });

    const after = env.modelStore.getState().model.edges[edge.id];
    expect(after!.shape).toEqual({ kind: 'linear', params: { slope: 3, offset: 2 } });

    // B 는 여전히 pending (incoming 그대로).
    expect(
      env.modelStore.getState().executionState.pendingOutputs.has(outputKey(b.id, 0)),
    ).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode source — 다운스트림 chain 도 권위 회복 자동 전파', () => {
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

    env.modelStore.getState().addEdge({
      from: a.id,
      to: b.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });
    env.modelStore.getState().addEdge({
      from: b.id,
      to: c.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });

    // A 제거 — A→B 만 정리. B→C 는 그대로 남으므로 B 권위 회복 후 C 는 여전히
    // pending (B 가 source 인 edge 가 살아있어서).
    env.modelStore.getState().removeNode(a.id);

    const state = env.modelStore.getState();
    expect(state.model.edgeOrder.length).toBe(1); // B→C 만 남음
    expect(state.executionState.validOutputs.has(outputKey(b.id, 0))).toBe(true);
    expect(state.executionState.pendingOutputs.has(outputKey(c.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });
});
