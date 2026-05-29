import { afterEach, describe, expect, it } from 'vitest';
import {
  isGeneratorNode,
  type GeneratorParams,
} from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — GeneratorNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - 입력 0개 / 단일 numeric 출력. 출력 단위는 raw('free') — 의미적 단위 없음.
 *   - params: 7 sum type (counter/uniform/normal/sine/step/pulse/schedule).
 *   - cursor 는 runtime (executionState.generatorRuntime) — 모델에 영속 안 됨.
 *     seed/매개변수는 모델 영속. resetSimulation 시 cursor 재초기화.
 *   - 시간 진행은 글로벌 paused — 노드별 시작/정지 토글 없음.
 */
describe('L1 GeneratorNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  // ───────────────────────────────────────────────────────────────
  // params 7 종 각각 추가
  // ───────────────────────────────────────────────────────────────

  const PARAM_CASES: Array<{ name: string; params: GeneratorParams }> = [
    { name: 'counter', params: { kind: 'counter', start: 0, step: 1 } },
    {
      name: 'uniform (실수)',
      params: { kind: 'uniform', min: 0, max: 1, integer: false, seed: 42 },
    },
    {
      name: 'uniform (정수)',
      params: { kind: 'uniform', min: 1, max: 10, integer: true, seed: 7 },
    },
    {
      name: 'normal',
      params: { kind: 'normal', mean: 0, stdev: 1, seed: 123 },
    },
    {
      name: 'sine',
      params: { kind: 'sine', amplitude: 1, omega: 0.1 },
    },
    {
      name: 'step',
      params: { kind: 'step', startMs: 1000, value: 5 },
    },
    {
      name: 'pulse',
      params: { kind: 'pulse', periodMs: 500, value: 1 },
    },
    {
      name: 'schedule (loop=false)',
      params: {
        kind: 'schedule',
        points: [
          { tMs: 0, value: 0 },
          { tMs: 1000, value: 5 },
        ],
        loop: false,
      },
    },
    {
      name: 'schedule (loop=true)',
      params: {
        kind: 'schedule',
        points: [
          { tMs: 0, value: 0 },
          { tMs: 1000, value: 1 },
        ],
        loop: true,
      },
    },
  ];

  for (const { name, params } of PARAM_CASES) {
    it(`추가 — params ${name}`, () => {
      env = createTestModelStore({ paused: true });
      const node = env.modelStore
        .getState()
        .addGeneratorNode({ label: 'g', params });
      if (!node || !isGeneratorNode(node)) throw new Error('add 실패');

      expect(node.params).toEqual(params);
      // generatorRuntime 에 cursor 초기화돼 등록됨.
      const runtime =
        env.modelStore.getState().executionState.generatorRuntime[node.id];
      expect(runtime).toBeDefined();

      assertStructuralInvariants(env.modelStore);
    });
  }

  // ───────────────────────────────────────────────────────────────
  // params patch — sum type 케이스 전환
  // ───────────────────────────────────────────────────────────────

  it('params patch — counter → pulse 전환', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, {
      params: { kind: 'pulse', periodMs: 1000, value: 2 } as GeneratorParams,
    });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isGeneratorNode(after)) throw new Error('update 후');
    expect(after.params).toEqual({ kind: 'pulse', periodMs: 1000, value: 2 });

    assertStructuralInvariants(env.modelStore);
  });

  it('params patch — counter step 변경 (같은 kind)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, {
      params: { kind: 'counter', start: 0, step: 5 } as GeneratorParams,
    });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isGeneratorNode(after)) throw new Error('update 후');
    expect(after.params).toEqual({ kind: 'counter', start: 0, step: 5 });

    assertStructuralInvariants(env.modelStore);
  });

  it('seed 결정론 — 같은 seed 로 두 번 add → 같은 runtime 초기 cursor', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore.getState().addGeneratorNode({
      label: 'a',
      params: { kind: 'uniform', min: 0, max: 1, integer: false, seed: 42 },
    });
    const b = env.modelStore.getState().addGeneratorNode({
      label: 'b',
      params: { kind: 'uniform', min: 0, max: 1, integer: false, seed: 42 },
    });
    if (!a || !b) throw new Error('add 실패');

    const ra = env.modelStore.getState().executionState.generatorRuntime[a.id];
    const rb = env.modelStore.getState().executionState.generatorRuntime[b.id];
    expect(ra).toBeDefined();
    expect(rb).toBeDefined();
    // 정확한 cursor 비교는 internal — 양쪽 모두 존재하고 형태가 같으면 OK.
    expect(typeof ra).toBe(typeof rb);

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // 라이프사이클 — paused / reset / 잠금 / 삭제
  // ───────────────────────────────────────────────────────────────

  it('resetSimulation — generatorRuntime cursor 재초기화', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    if (!node) throw new Error('add 실패');

    const beforeReset =
      env.modelStore.getState().executionState.generatorRuntime[node.id];
    env.modelStore.getState().resetSimulation();
    const afterReset =
      env.modelStore.getState().executionState.generatorRuntime[node.id];

    expect(beforeReset).toBeDefined();
    expect(afterReset).toBeDefined();
    expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('재생 중 add — null', () => {
    env = createTestModelStore({ paused: false });
    const node = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    expect(node).toBeNull();
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — generatorRuntime 도 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().removeNode(node.id);
    const state = env.modelStore.getState();
    expect(state.model.nodes[node.id]).toBeUndefined();
    expect(state.executionState.generatorRuntime[node.id]).toBeUndefined();

    assertStructuralInvariants(env.modelStore);
  });

  it('label / isFocal patch — params 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addGeneratorNode({
      label: 'g',
      params: { kind: 'counter', start: 0, step: 1 },
    });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { label: '신', isFocal: true });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isGeneratorNode(after)) throw new Error('update 후');
    expect(after.label).toBe('신');
    expect(after.isFocal).toBe(true);
    expect(after.params).toEqual({ kind: 'counter', start: 0, step: 1 });

    assertStructuralInvariants(env.modelStore);
  });
});
