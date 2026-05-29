import { afterEach, describe, expect, it } from 'vitest';
import { isObserveNode } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — ObserveNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - 입력 1개 (numeric) → 본체 passthrough + 누적 추출 슬롯.
 *   - capacity: windowed (windowMs 시간 윈도우) / unbounded (무제한).
 *     "샘플 개수" 가 아닌 *simulation time 윈도우* — tick rate 와 무관.
 *   - extraction: realtime (도착 즉시 emit) / throttle (intervalMs 마다 emit).
 *   - visualization: paradigm key — registry 가 컴포넌트 라우팅.
 *   - 입력 없는 단독 상태 — observeBuffer 비어 있고 valid 미포함.
 */
describe('L1 ObserveNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('추가 — 기본 capacity/extraction/visualization', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({ label: '관찰' });
    if (!node || !isObserveNode(node)) throw new Error('add 실패');

    expect(node.capacity).toEqual({ kind: 'windowed', windowMs: 60_000 });
    expect(node.extraction).toEqual({ kind: 'realtime' });
    expect(node.visualization).toBe('last-value');

    // 단독 상태 — observeBuffer 가 비어 있음 (또는 empty buffer struct).
    const buffer = env.modelStore.getState().executionState.observeBuffers[node.id];
    if (buffer) {
      expect(buffer.samples).toEqual([]);
    }

    assertStructuralInvariants(env.modelStore);
  });

  it('추가 — windowed capacity (windowMs 5초)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({
      label: 'o',
      capacity: { kind: 'windowed', windowMs: 5_000 },
    });
    if (!node || !isObserveNode(node)) throw new Error('add 실패');
    expect(node.capacity).toEqual({ kind: 'windowed', windowMs: 5_000 });

    assertStructuralInvariants(env.modelStore);
  });

  it('추가 — unbounded capacity', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({
      label: 'o',
      capacity: { kind: 'unbounded' },
    });
    if (!node || !isObserveNode(node)) throw new Error('add 실패');
    expect(node.capacity).toEqual({ kind: 'unbounded' });

    assertStructuralInvariants(env.modelStore);
  });

  it('추가 — throttle extraction (1초 간격)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({
      label: 'o',
      extraction: { kind: 'throttle', intervalMs: 1_000 },
    });
    if (!node || !isObserveNode(node)) throw new Error('add 실패');
    expect(node.extraction).toEqual({ kind: 'throttle', intervalMs: 1_000 });

    assertStructuralInvariants(env.modelStore);
  });

  it('추가 — visualization paradigm 명시', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({
      label: 'o',
      visualization: 'sparkline',
    });
    if (!node || !isObserveNode(node)) throw new Error('add 실패');
    expect(node.visualization).toBe('sparkline');

    assertStructuralInvariants(env.modelStore);
  });

  it('capacity patch — windowed → unbounded', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({ label: 'o' });
    if (!node) throw new Error('add 실패');

    env.modelStore
      .getState()
      .updateNode(node.id, { capacity: { kind: 'unbounded' } });
    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isObserveNode(after)) throw new Error('update 후');
    expect(after.capacity).toEqual({ kind: 'unbounded' });

    assertStructuralInvariants(env.modelStore);
  });

  it('extraction patch — realtime → throttle', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({ label: 'o' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, {
      extraction: { kind: 'throttle', intervalMs: 500 },
    });
    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isObserveNode(after)) throw new Error('update 후');
    expect(after.extraction).toEqual({ kind: 'throttle', intervalMs: 500 });

    assertStructuralInvariants(env.modelStore);
  });

  it('visualization patch', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addObserveNode({ label: 'o', visualization: 'last-value' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { visualization: 'sparkline' });
    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isObserveNode(after)) throw new Error('update 후');
    expect(after.visualization).toBe('sparkline');

    assertStructuralInvariants(env.modelStore);
  });

  it('재생 중 add — null', () => {
    env = createTestModelStore({ paused: false });
    const node = env.modelStore.getState().addObserveNode({ label: 'o' });
    expect(node).toBeNull();
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — observeBuffers 도 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({ label: 'o' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().removeNode(node.id);
    const state = env.modelStore.getState();
    expect(state.model.nodes[node.id]).toBeUndefined();
    expect(state.executionState.observeBuffers[node.id]).toBeUndefined();

    assertStructuralInvariants(env.modelStore);
  });

  it('resetSimulation — observeBuffer 비워짐', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addObserveNode({ label: 'o' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().resetSimulation();

    const buffer = env.modelStore.getState().executionState.observeBuffers[node.id];
    // reset 후 buffer 는 비어있거나 (undefined) 또는 samples 0개.
    if (buffer) {
      expect(buffer.samples).toEqual([]);
    }
    expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });
});
