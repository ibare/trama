import { afterEach, describe, expect, it } from 'vitest';
import { outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Generator/Stock → Observe → Average 결합.
 *
 * contract:
 *   - ObserveNode 입력 numeric → 본체 passthrough + 누적 추출 채널 (sequence).
 *   - AverageNode 입력 sequence → 출력 단일 numeric (raw 'free' — 다운스트림이 단위 흡수).
 *   - 정적 시점 — buffer 비어있어 sequence 채널 invalid. 펄스 누적이 와야 의미 시작.
 *   - extraction 정책 (realtime/throttle) 은 펄스 도착 시점에서만 차이 — 정적은 동일.
 */
describe('L2 Observe / Average 체인', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('Generator → Observe — edge 등록, observeBuffer 등록', () => {
    env = createTestModelStore({ paused: true });
    const gen = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    const obs = env.modelStore.getState().addObserveNode({ label: 'o' });
    if (!gen || !obs) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: gen.id,
      to: obs.id,
      shape: { kind: 'none', params: {} },
    });
    expect(edge).not.toBeNull();

    // observeBuffer 는 첫 펄스 도착 시점에 lazy 등록 — 정적 시점에는 없을 수
    // 있다. 있으면 samples 비어 있어야 한다.
    const buffer = env.modelStore.getState().executionState.observeBuffers[obs.id];
    if (buffer) {
      expect(buffer.samples).toEqual([]);
    }

    assertStructuralInvariants(env.modelStore);
  });

  it('Stock → Observe — Stock level passthrough', () => {
    env = createTestModelStore({ paused: true });
    const stock = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10 });
    const obs = env.modelStore.getState().addObserveNode({ label: '수위' });
    if (!stock || !obs) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: stock.id,
        to: obs.id,
        shape: { kind: 'none', params: {} },
        sourceSlotIndex: 0, // Stock level slot
      }),
    ).not.toBeNull();

    assertStructuralInvariants(env.modelStore);
  });

  it('Observe → Average — sequence 채널 체인', () => {
    env = createTestModelStore({ paused: true });
    const gen = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    const obs = env.modelStore.getState().addObserveNode({ label: 'o' });
    const avg = env.modelStore.getState().addAverageNode({ label: 'avg' });
    if (!gen || !obs || !avg) throw new Error('add 실패');

    // Gen → Obs
    expect(
      env.modelStore.getState().addEdge({
        from: gen.id,
        to: obs.id,
        shape: { kind: 'none', params: {} },
      }),
    ).not.toBeNull();
    // Obs → Avg (sequence 슬롯은 slot 1)
    expect(
      env.modelStore.getState().addEdge({
        from: obs.id,
        to: avg.id,
        shape: { kind: 'none', params: {} },
        sourceSlotIndex: 1,
      }),
    ).not.toBeNull();

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(2);
    // Average — 입력 sequence 가 아직 비어 있어 valid 아님.
    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(avg.id, 0)),
    ).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('Observe capacity windowed vs unbounded — 모두 edge 받음', () => {
    for (const capacity of [
      { kind: 'windowed' as const, windowMs: 5_000 },
      { kind: 'unbounded' as const },
    ]) {
      env = createTestModelStore({ paused: true });
      const gen = env.modelStore.getState().addGeneratorNode({
        label: 'g',
        params: { kind: 'counter', start: 0, step: 1 },
      });
      const obs = env.modelStore.getState().addObserveNode({ label: 'o', capacity });
      if (!gen || !obs) throw new Error('add 실패');

      expect(
        env.modelStore.getState().addEdge({
          from: gen.id,
          to: obs.id,
          shape: { kind: 'none', params: {} },
        }),
      ).not.toBeNull();

      assertStructuralInvariants(env.modelStore);
      env.dispose();
      env = null;
    }
  });

  it('removeNode Observe — observeBuffer 정리, Generator 생존', () => {
    env = createTestModelStore({ paused: true });
    const gen = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    const obs = env.modelStore.getState().addObserveNode({ label: 'o' });
    if (!gen || !obs) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: gen.id,
      to: obs.id,
      shape: { kind: 'none', params: {} },
    });

    env.modelStore.getState().removeNode(obs.id);

    const state = env.modelStore.getState();
    expect(state.model.nodes[obs.id]).toBeUndefined();
    expect(state.executionState.observeBuffers[obs.id]).toBeUndefined();
    expect(state.model.edgeOrder.length).toBe(0);
    expect(state.model.nodes[gen.id]).toBeDefined();

    assertStructuralInvariants(env.modelStore);
  });
});
