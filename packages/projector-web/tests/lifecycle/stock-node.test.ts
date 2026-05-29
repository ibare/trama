import { afterEach, describe, expect, it } from 'vitest';
import { isStockNode, outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — StockNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - 입력 슬롯 2개: slot 0 inflow (가산), slot 1 outflow (감산).
 *   - 출력 슬롯: level (현재 누적, unitId 보존), overflow (clamp 초과분 raw), rate.
 *   - capacity { min, max } — null 이면 그 방향 무한대 (clamp 없음).
 *   - 누적은 *펄스 도착 시점*에만 — RAF tick / paused / scrub 영향 없음.
 *   - stockRuntime — 1초 슬라이딩 윈도우 (rate 계산). resetSimulation 시 재초기화.
 */
describe('L1 StockNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('추가 — 기본값 (initialLevel=0, capacity=무한대, unitId=free)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addStockNode({ label: '탱크' });
    if (!node || !isStockNode(node)) throw new Error('add 실패');

    expect(node.initialLevel).toBe(0);
    expect(node.capacity).toEqual({ min: null, max: null });
    expect(node.unitId).toBe('free');

    assertStructuralInvariants(env.modelStore);
  });

  it('추가 — initialLevel + capacity 명시', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addStockNode({
      label: '탱크',
      initialLevel: 10,
      capacity: { min: 0, max: 100 },
      unitId: 'volume-l',
    });
    if (!node || !isStockNode(node)) throw new Error('add 실패');

    expect(node.initialLevel).toBe(10);
    expect(node.capacity).toEqual({ min: 0, max: 100 });
    expect(node.unitId).toBe('volume-l');

    assertStructuralInvariants(env.modelStore);
  });

  it('추가 — unitOverride (min/max/step)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addStockNode({
      label: '탱크',
      unitId: 'volume-l',
      unitOverride: { min: 0, max: 200, step: 0.5 },
    });
    if (!node || !isStockNode(node)) throw new Error('add 실패');
    expect(node.unitOverride).toEqual({ min: 0, max: 200, step: 0.5 });

    assertStructuralInvariants(env.modelStore);
  });

  it('addEdge slot=0 (inflow) — OK', () => {
    env = createTestModelStore({ paused: true });
    const src = env.modelStore
      .getState()
      .addGeneratorNode({ label: '강수', params: { kind: 'pulse', periodMs: 1000, value: 1 } });
    const tank = env.modelStore.getState().addStockNode({ label: '탱크' });
    if (!src || !tank) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: src.id,
      to: tank.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 0,
    });
    expect(edge).not.toBeNull();
    expect(edge!.slotIndex).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('addEdge slot=1 (outflow) — OK', () => {
    env = createTestModelStore({ paused: true });
    const src = env.modelStore
      .getState()
      .addGeneratorNode({ label: '사용', params: { kind: 'pulse', periodMs: 1000, value: 1 } });
    const tank = env.modelStore.getState().addStockNode({ label: '탱크' });
    if (!src || !tank) throw new Error('add 실패');

    const edge = env.modelStore.getState().addEdge({
      from: src.id,
      to: tank.id,
      shape: { kind: 'none', params: {} },
      slotIndex: 1,
    });
    expect(edge).not.toBeNull();
    expect(edge!.slotIndex).toBe(1);

    assertStructuralInvariants(env.modelStore);
  });

  it('initialLevel patch — model 갱신', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 10 });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { initialLevel: 50 });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isStockNode(after)) throw new Error('update 후');
    expect(after.initialLevel).toBe(50);

    assertStructuralInvariants(env.modelStore);
  });

  it('capacity patch — min/max 변경', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', capacity: { min: 0, max: 100 } });
    if (!node) throw new Error('add 실패');

    env.modelStore
      .getState()
      .updateNode(node.id, { capacity: { min: -10, max: 200 } });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isStockNode(after)) throw new Error('update 후');
    expect(after.capacity).toEqual({ min: -10, max: 200 });

    assertStructuralInvariants(env.modelStore);
  });

  it('capacity 일부만 null — 한쪽 무한대', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addStockNode({
      label: '탱크',
      capacity: { min: 0, max: null }, // 하한만, 상한 무제한
    });
    if (!node || !isStockNode(node)) throw new Error('add 실패');
    expect(node.capacity).toEqual({ min: 0, max: null });

    assertStructuralInvariants(env.modelStore);
  });

  it('초기 level — executionState 의 level 출력 슬롯에 박힘', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 25, unitId: 'volume-l' });
    if (!node) throw new Error('add 실패');

    // stockRuntime 이 등록돼 있어야 함.
    const runtime = env.modelStore.getState().executionState.stockRuntime[node.id];
    expect(runtime).toBeDefined();

    // level 출력 슬롯 0 이 valid (initialLevel 권위).
    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('resetSimulation — stockRuntime 재초기화, level 복원', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addStockNode({ label: '탱크', initialLevel: 20 });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().resetSimulation();

    const runtime = env.modelStore.getState().executionState.stockRuntime[node.id];
    expect(runtime).toBeDefined();
    expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('label / isFocal patch — capacity/initialLevel 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addStockNode({
      label: '탱크',
      initialLevel: 10,
      capacity: { min: 0, max: 50 },
    });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { label: '신', isFocal: true });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isStockNode(after)) throw new Error('update 후');
    expect(after.label).toBe('신');
    expect(after.isFocal).toBe(true);
    expect(after.initialLevel).toBe(10);
    expect(after.capacity).toEqual({ min: 0, max: 50 });

    assertStructuralInvariants(env.modelStore);
  });

  it('재생 중 add — null', () => {
    env = createTestModelStore({ paused: false });
    const node = env.modelStore.getState().addStockNode({ label: '탱크' });
    expect(node).toBeNull();
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — stockRuntime 도 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addStockNode({ label: '탱크' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().removeNode(node.id);
    const state = env.modelStore.getState();
    expect(state.model.nodes[node.id]).toBeUndefined();
    expect(state.executionState.stockRuntime[node.id]).toBeUndefined();

    assertStructuralInvariants(env.modelStore);
  });
});
