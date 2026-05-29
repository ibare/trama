import { afterEach, describe, expect, it } from 'vitest';
import { isExpressionNode, outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — ExpressionNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - LaTeX 원본 + variables 배열. 슬롯 인덱스 = 배열 인덱스.
 *   - latex patch 시 model-store 가 fizzex analyze 를 호출해 variables 자동 갱신.
 *     호출자가 variables 를 따로 보낼 필요 없음 (드물게 명시 가능).
 *   - 자유변수 + 수학 상수 모두 variables 에 포함 — 자동 바인딩 없음 (ConstantNode 엣지 필요).
 *   - preset 은 시스템이 포장 추가한 식 식별 키. 사용자가 latex 편집 시 자유식으로 전환.
 */
describe('L1 ExpressionNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('추가 — 단순 LaTeX, variables 자동 추출', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addExpressionNode({
      label: 'expr',
      latex: 'a + b',
    });
    if (!node || !isExpressionNode(node)) throw new Error('add 실패');

    expect(node.latex).toBe('a + b');
    // addExpressionNode 의 본문은 input.variables ?? [] — fizzex analyze 호출은
    // model-store 의 updateNode 경로에서만 발생. add 시점은 명시 또는 빈 배열.
    expect(node.variables).toEqual([]);

    assertStructuralInvariants(env.modelStore);
  });

  it('추가 — variables 명시', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addExpressionNode({
      label: 'expr',
      latex: 'x + y',
      variables: ['x', 'y'],
    });
    if (!node || !isExpressionNode(node)) throw new Error('add 실패');
    expect(node.variables).toEqual(['x', 'y']);

    assertStructuralInvariants(env.modelStore);
  });

  it('latex patch — fizzex analyze 가 variables 자동 갱신', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addExpressionNode({
      label: 'expr',
      latex: 'a + b',
      variables: ['a', 'b'],
    });
    if (!node) throw new Error('add 실패');

    // latex 만 patch — store 가 analyze 호출해 variables 재계산.
    env.modelStore.getState().updateNode(node.id, { latex: 'x * y + z' });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isExpressionNode(after)) throw new Error('update 후');
    expect(after.latex).toBe('x * y + z');
    // variables 는 fizzex analysis 결과 — 정확한 출처는 fizzex evaluator.
    // 여기서는 *재계산이 일어났음* 만 확인 (이전 a,b 가 아닌 새 식의 변수로 갱신).
    expect(after.variables).not.toEqual(['a', 'b']);
    expect(after.variables.length).toBeGreaterThan(0);

    assertStructuralInvariants(env.modelStore);
  });

  it('preset 메타 — addNode 시 preset 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addExpressionNode({
      label: '×',
      latex: 'a \\cdot b',
      variables: ['a', 'b'],
      preset: { key: 'multiply' },
    });
    if (!node || !isExpressionNode(node)) throw new Error('add 실패');
    expect(node.preset).toEqual({ key: 'multiply' });

    assertStructuralInvariants(env.modelStore);
  });

  it('label patch — latex / variables 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addExpressionNode({
      label: 'expr',
      latex: 'a + b',
      variables: ['a', 'b'],
    });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { label: '신' });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isExpressionNode(after)) throw new Error('update 후');
    expect(after.label).toBe('신');
    expect(after.latex).toBe('a + b');
    expect(after.variables).toEqual(['a', 'b']);

    assertStructuralInvariants(env.modelStore);
  });

  it('입력 없는 단독 ExpressionNode — valid/pending 미포함 (입력 슬롯이 variables 수)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addExpressionNode({
      label: 'expr',
      latex: 'a + b',
      variables: ['a', 'b'],
    });
    if (!node) throw new Error('add 실패');

    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('재생 중 add — null', () => {
    env = createTestModelStore({ paused: false });
    const node = env.modelStore.getState().addExpressionNode({
      label: 'expr',
      latex: 'a + b',
    });
    expect(node).toBeNull();
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addExpressionNode({
      label: 'expr',
      latex: 'a + b',
    });
    if (!node) throw new Error('add 실패');
    env.modelStore.getState().removeNode(node.id);
    expect(env.modelStore.getState().model.nodes[node.id]).toBeUndefined();
    assertStructuralInvariants(env.modelStore);
  });
});
