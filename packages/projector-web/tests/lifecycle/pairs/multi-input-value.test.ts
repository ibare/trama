import { afterEach, describe, expect, it } from 'vitest';
import { outputKey, isValueNode } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Multi-input ValueNode (combiner).
 *
 * contract:
 *   - 여러 source → 한 ValueNode 의 입력. 결합 규칙은 ValueNode.combiner.
 *   - sum / product / min / max — combinerRegistry 에 등록된 키.
 *   - 정적 시점에는 incoming 있으니 pending. 펄스 도착 후 combiner 적용 → valid.
 *   - 일부 incoming edge 만 제거 — 여전히 incoming 있으니 pending 유지.
 *     모든 incoming 제거 시에야 권위 회복.
 */
describe('L2 Multi-input ValueNode (combiner)', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  for (const combiner of ['sum', 'product', 'min', 'max'] as const) {
    it(`combiner '${combiner}' — multi-input edge 등록`, () => {
      env = createTestModelStore({ paused: true });
      const a = env.modelStore
        .getState()
        .addNode({ label: 'A', unitId: 'count', initialNumber: 3 });
      const b = env.modelStore
        .getState()
        .addNode({ label: 'B', unitId: 'count', initialNumber: 7 });
      const c = env.modelStore
        .getState()
        .addNode({ label: 'C', unitId: 'count', initialNumber: 0, combiner });
      if (!a || !b || !c) throw new Error('add 실패');

      expect(
        env.modelStore.getState().addEdge({
          from: a.id,
          to: c.id,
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

      const after = env.modelStore.getState().model.nodes[c.id];
      if (!after || !isValueNode(after)) throw new Error('after');
      expect(after.combiner).toBe(combiner);

      // C 가 pending (incoming 두 개).
      const exec = env.modelStore.getState().executionState;
      expect(exec.pendingOutputs.has(outputKey(c.id, 0))).toBe(true);
      expect(exec.validOutputs.has(outputKey(c.id, 0))).toBe(false);

      assertStructuralInvariants(env.modelStore);
    });
  }

  it('3-input combiner — 세 source 결합 가능', () => {
    env = createTestModelStore({ paused: true });
    const sources = ['a', 'b', 'c'].map((label, i) =>
      env!.modelStore
        .getState()
        .addNode({ label, unitId: 'count', initialNumber: i + 1 }),
    );
    const sink = env.modelStore.getState().addNode({
      label: 'sink',
      unitId: 'count',
      initialNumber: 0,
      combiner: 'sum',
    });
    if (sources.some((s) => !s) || !sink) throw new Error('add 실패');

    sources.forEach((s) => {
      expect(
        env!.modelStore.getState().addEdge({
          from: s!.id,
          to: sink.id,
          shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
        }),
      ).not.toBeNull();
    });

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(3);
    assertStructuralInvariants(env.modelStore);
  });

  it('combiner patch — sum → product 전환, model 갱신', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 2 });
    const c = env.modelStore.getState().addNode({
      label: 'C',
      unitId: 'count',
      initialNumber: 0,
      combiner: 'sum',
    });
    if (!a || !c) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: c.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });

    env.modelStore.getState().updateNode(c.id, { combiner: 'product' });
    const after = env.modelStore.getState().model.nodes[c.id];
    if (!after || !isValueNode(after)) throw new Error('after');
    expect(after.combiner).toBe('product');

    assertStructuralInvariants(env.modelStore);
  });

  it('일부 incoming 제거 — 남은 incoming 있으면 여전히 pending', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 3 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'B', unitId: 'count', initialNumber: 7 });
    const c = env.modelStore
      .getState()
      .addNode({ label: 'C', unitId: 'count', initialNumber: 0, combiner: 'sum' });
    if (!a || !b || !c) throw new Error('add 실패');

    const e1 = env.modelStore.getState().addEdge({
      from: a.id,
      to: c.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });
    env.modelStore.getState().addEdge({
      from: b.id,
      to: c.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });
    if (!e1) throw new Error('e1 실패');

    // A→C 제거 — B→C 남음.
    env.modelStore.getState().removeEdge(e1.id);

    const exec = env.modelStore.getState().executionState;
    // C 는 여전히 pending (B→C 남음)
    expect(exec.pendingOutputs.has(outputKey(c.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('모든 incoming 제거 — C 권위 회복', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'A', unitId: 'count', initialNumber: 3 });
    const c = env.modelStore
      .getState()
      .addNode({ label: 'C', unitId: 'count', initialNumber: 0, combiner: 'sum' });
    if (!a || !c) throw new Error('add 실패');

    const e = env.modelStore.getState().addEdge({
      from: a.id,
      to: c.id,
      shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
    });
    if (!e) throw new Error('addEdge 실패');

    expect(
      env.modelStore.getState().executionState.pendingOutputs.has(outputKey(c.id, 0)),
    ).toBe(true);

    env.modelStore.getState().removeEdge(e.id);

    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(c.id, 0)),
    ).toBe(true);
    expect(
      env.modelStore.getState().executionState.pendingOutputs.has(outputKey(c.id, 0)),
    ).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });
});
