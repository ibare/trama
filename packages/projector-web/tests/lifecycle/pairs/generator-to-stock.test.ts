import { afterEach, describe, expect, it } from 'vitest';
import { outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Generator → Stock 페어 (inflow / outflow / capacity).
 *
 * contract:
 *   - Stock 입력 슬롯: 0 inflow (가산), 1 outflow (감산).
 *   - Stock 출력 슬롯: 0 level (initialLevel 권위, initialValidSlots=[0]), 1 overflow,
 *     2 rate (둘 다 펄스 누적 후에만 valid 가능).
 *   - 정적 시점에는 펄스 누적이 없으므로 Stock level = initialLevel 그대로.
 *   - capacity { min, max } 는 모델에 영속. clamp 적용은 펄스 도착 시점 (handlePulseArrival).
 *   - 누적은 펄스 도착 시점에만 — paused / scrub / addNode 어떤 것도 누적 안 일으킴.
 */
describe('L2 Generator → Stock 페어', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('Stock 추가 — level slot 0 valid, overflow/rate slot 1·2 미포함', () => {
    env = createTestModelStore({ paused: true });
    const stock = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10 });
    if (!stock) throw new Error('add 실패');

    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(stock.id, 0))).toBe(true);
    expect(exec.validOutputs.has(outputKey(stock.id, 1))).toBe(false);
    expect(exec.validOutputs.has(outputKey(stock.id, 2))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('Generator → Stock slot 0 (inflow) — edge 등록 OK, Stock level 권위 유지', () => {
    env = createTestModelStore({ paused: true });
    const gen = env.modelStore.getState().addGeneratorNode({
      label: '강수',
      params: { kind: 'pulse', periodMs: 1000, value: 5 },
    });
    const stock = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10 });
    if (!gen || !stock) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: gen.id,
      to: stock.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });
    expect(edge).not.toBeNull();
    expect(edge!.slotIndex).toBe(0);

    // 정적 시점 — 펄스 누적 없음. Stock level 그대로.
    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(stock.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('Generator → Stock slot 1 (outflow) — edge 등록 OK', () => {
    env = createTestModelStore({ paused: true });
    const gen = env.modelStore.getState().addGeneratorNode({
      label: '사용',
      params: { kind: 'pulse', periodMs: 500, value: 1 },
    });
    const stock = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10 });
    if (!gen || !stock) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: gen.id,
      to: stock.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 1,
    });
    expect(edge).not.toBeNull();
    expect(edge!.slotIndex).toBe(1);

    assertStructuralInvariants(env.modelStore);
  });

  it('두 Generator — slot 0 + slot 1 동시 (inflow + outflow)', () => {
    env = createTestModelStore({ paused: true });
    const inflow = env.modelStore.getState().addGeneratorNode({
      label: '강수',
      params: { kind: 'pulse', periodMs: 1000, value: 5 },
    });
    const outflow = env.modelStore.getState().addGeneratorNode({
      label: '사용',
      params: { kind: 'pulse', periodMs: 500, value: 1 },
    });
    const stock = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10, capacity: { min: 0, max: 100 } });
    if (!inflow || !outflow || !stock) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: inflow.id,
        to: stock.id,
        shape: { kind: 'none', params: {} },
        slotIndex: 0,
      }),
    ).not.toBeNull();
    expect(
      env.modelStore.getState().addEdge({
        from: outflow.id,
        to: stock.id,
        shape: { kind: 'none', params: {} },
        slotIndex: 1,
      }),
    ).not.toBeNull();

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(2);
    assertStructuralInvariants(env.modelStore);
  });

  it('Stock 추가 후 capacity patch — 모델 갱신, level 권위 유지', () => {
    env = createTestModelStore({ paused: true });
    const stock = env.modelStore.getState().addStockNode({
      label: '탱크',
      initialLevel: 10,
      capacity: { min: 0, max: 100 },
    });
    if (!stock) throw new Error('add 실패');

    env.modelStore
      .getState()
      .updateNode(stock.id, { capacity: { min: -10, max: 200 } });

    // capacity patch — level 권위 변경 없음 (펄스 누적 없으니).
    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(stock.id, 0)),
    ).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('removeEdge inflow — Stock level 권위 변동 없음 (initialLevel 그대로)', () => {
    env = createTestModelStore({ paused: true });
    const gen = env.modelStore.getState().addGeneratorNode({
      label: '강수',
      params: { kind: 'pulse', periodMs: 1000, value: 5 },
    });
    const stock = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10 });
    if (!gen || !stock) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: gen.id,
      to: stock.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });
    if (!edge) throw new Error('addEdge 실패');

    env.modelStore.getState().removeEdge(edge.id);

    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(stock.id, 0)),
    ).toBe(true);
    expect(env.modelStore.getState().model.edgeOrder.length).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode Stock — outgoing edge / generator 무관 (orphan 정리)', () => {
    env = createTestModelStore({ paused: true });
    const gen = env.modelStore.getState().addGeneratorNode({
      label: '강수',
      params: { kind: 'pulse', periodMs: 1000, value: 5 },
    });
    const stock = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10 });
    if (!gen || !stock) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: gen.id,
      to: stock.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });

    env.modelStore.getState().removeNode(stock.id);

    const state = env.modelStore.getState();
    expect(state.model.nodes[stock.id]).toBeUndefined();
    expect(state.model.edgeOrder.length).toBe(0); // edge 자동 정리
    expect(state.executionState.stockRuntime[stock.id]).toBeUndefined();
    // Generator 는 생존
    expect(state.model.nodes[gen.id]).toBeDefined();

    assertStructuralInvariants(env.modelStore);
  });
});
