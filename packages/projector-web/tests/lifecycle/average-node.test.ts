import { afterEach, describe, expect, it } from 'vitest';
import { isAverageNode, outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — AverageNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - 입력 1개 (sequence<numeric>). 본체에 매개변수 없음 — 평균은 결정론적.
 *   - 출력 raw('free'). 다운스트림이 source ObserveNode 본체 단위를 흡수.
 *   - 빈 sequence → 출력 invalid (평균 정의 불가).
 *   - displayMode 인스턴스 오버라이드만 patch 의미.
 */
describe('L1 AverageNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('추가 — 기본 필드', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addAverageNode({ label: '평균' });
    if (!node || !isAverageNode(node)) throw new Error('add 실패');

    expect(node.label).toBe('평균');
    expect(node.isFocal).toBe(false);

    // 입력 없는 단독 상태 — valid/pending 미포함.
    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(false);
    expect(exec.pendingOutputs.has(outputKey(node.id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('isFocal 토글 / label patch — 의미 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addAverageNode({ label: '평' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { label: '신평', isFocal: true });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isAverageNode(after)) throw new Error('update 후');
    expect(after.label).toBe('신평');
    expect(after.isFocal).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('displayMode patch — standard/compact', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addAverageNode({ label: 'a' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { displayMode: 'compact' });
    let after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isAverageNode(after)) throw new Error('update 후');
    expect(after.displayMode).toBe('compact');

    env.modelStore.getState().updateNode(node.id, { displayMode: 'standard' });
    after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isAverageNode(after)) throw new Error('update 후');
    expect(after.displayMode).toBe('standard');

    assertStructuralInvariants(env.modelStore);
  });

  it('재생 중 add — null', () => {
    env = createTestModelStore({ paused: false });
    const node = env.modelStore.getState().addAverageNode({ label: 'a' });
    expect(node).toBeNull();
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addAverageNode({ label: 'a' });
    if (!node) throw new Error('add 실패');
    env.modelStore.getState().removeNode(node.id);
    expect(env.modelStore.getState().model.nodes[node.id]).toBeUndefined();
    assertStructuralInvariants(env.modelStore);
  });

  it('▶/⏸/reset — 입력 없는 단독 상태 영향 없음', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addAverageNode({ label: 'a' });
    if (!node) throw new Error('add 실패');

    env.timeSettingsStore.getState().setPaused(false);
    env.timeSettingsStore.getState().setPaused(true);
    env.modelStore.getState().resetSimulation();

    expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);
    expect(env.modelStore.getState().model.nodes[node.id]).toBeDefined();

    assertStructuralInvariants(env.modelStore);
  });
});
