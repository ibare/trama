import { expect } from 'vitest';
import {
  TramaDocumentSchema,
  modelToDocument,
  documentToModel,
  serializeTrama,
  type Model,
} from '@trama-chain/core';
import type { ModelStoreInstance } from '../../src/store/model-store.js';

/**
 * L1 라이프사이클 테스트의 모든 액션 후 호출하는 *구조적 invariant 묶음*.
 *
 * "store 가 무효 상태로 빠지지 않았다" 의 보편 정의 — 어떤 시나리오에서도 깨지면
 * 안 되는 자명 조건들. 시나리오별 의미 검증은 호출 측의 별도 assertion 으로.
 *
 * 묶어 둔 이유: L1 시나리오가 매번 같은 8 조건을 inline 작성하면 가독성도 떨어지고
 * invariant 추가/수정 시 모든 시나리오를 일일이 손봐야 한다. 한 자리에 모아 두면
 * 새 invariant 도 한 줄 추가로 모든 시나리오에 즉시 적용.
 */
export function assertStructuralInvariants(modelStore: ModelStoreInstance): void {
  const { model, executionState } = modelStore.getState();

  // (1) nodeOrder / edgeOrder 의 id 가 nodes / edges 에 모두 존재 (orphan 0)
  for (const id of model.nodeOrder) {
    expect(model.nodes[id], `nodeOrder 의 id '${id}' 가 nodes 에 없음`).toBeDefined();
  }
  for (const id of model.edgeOrder) {
    expect(model.edges[id], `edgeOrder 의 id '${id}' 가 edges 에 없음`).toBeDefined();
  }

  // (2) nodes / edges 의 record 키와 order 배열이 정합 (역방향 검증)
  expect(Object.keys(model.nodes).sort()).toEqual([...model.nodeOrder].sort());
  expect(Object.keys(model.edges).sort()).toEqual([...model.edgeOrder].sort());

  // (3) 모든 edge.from / edge.to 가 nodes 의 키
  for (const eid of model.edgeOrder) {
    const edge = model.edges[eid]!;
    expect(model.nodes[edge.from], `edge ${eid}: from='${edge.from}' 노드 없음`).toBeDefined();
    expect(model.nodes[edge.to], `edge ${eid}: to='${edge.to}' 노드 없음`).toBeDefined();
  }

  // (4) validOutputs ∩ pendingOutputs === ∅ (한 슬롯이 동시에 두 상태일 수 없음)
  for (const key of executionState.validOutputs) {
    expect(
      executionState.pendingOutputs.has(key),
      `outputKey '${key}' 가 valid 와 pending 둘 다에 있음`,
    ).toBe(false);
  }

  // (5) validOutputs / pendingOutputs 의 nodeId 가 nodes 에 존재
  //     (removeNode 후 정리 누락 회귀 보호)
  for (const key of [...executionState.validOutputs, ...executionState.pendingOutputs]) {
    const nodeId = key.split(':')[0]!;
    expect(model.nodes[nodeId], `outputKey '${key}' 의 노드 '${nodeId}' 없음`).toBeDefined();
  }

  // (6) generatorRuntime / stockRuntime / observeBuffers 의 nodeId 가 nodes 에 존재
  for (const nodeId of Object.keys(executionState.generatorRuntime)) {
    expect(
      model.nodes[nodeId],
      `generatorRuntime 의 nodeId '${nodeId}' 없음`,
    ).toBeDefined();
  }
  for (const nodeId of Object.keys(executionState.stockRuntime)) {
    expect(model.nodes[nodeId], `stockRuntime 의 nodeId '${nodeId}' 없음`).toBeDefined();
  }
  for (const nodeId of Object.keys(executionState.observeBuffers)) {
    expect(
      model.nodes[nodeId],
      `observeBuffers 의 nodeId '${nodeId}' 없음`,
    ).toBeDefined();
  }

  // (7) simulationTimeMs ≥ 0
  expect(executionState.simulationTimeMs).toBeGreaterThanOrEqual(0);

  // (8) round-trip — model → document → schema 통과 → document → model 동일.
  //     mutation 이 schema 외 형태를 만들면 여기서 잡힘.
  const doc = modelToDocument(model);
  const parsed = TramaDocumentSchema.safeParse(doc);
  expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
  // serializeTrama 도 같은 round-trip 의 결정성 — JSON 문자열까지 동일해야 한다.
  const json1 = serializeTrama(doc);
  const json2 = serializeTrama(modelToDocument(documentToModel(doc)));
  expect(json2).toBe(json1);
}

/**
 * 두 모델이 *시각 결정 외 모든 면에서* 같은지 비교. mutation 의 *무영향* 검증용.
 *
 * 비교 제외: updatedAt (mutation 마다 갱신), description (cosmetic).
 * 비교 포함: nodes (value/params/initialValue 등), edges, execution, viewport 없음 (제거됨).
 */
export function expectSemanticEquivalent(a: Model, b: Model): void {
  const stripCosmetic = (m: Model) => {
    const { updatedAt: _u, ...rest } = m;
    return {
      ...rest,
      nodes: Object.fromEntries(
        Object.entries(m.nodes).map(([id, n]) => {
          const { description: _d, ...nodeRest } = n;
          return [id, nodeRest];
        }),
      ),
    };
  };
  expect(stripCosmetic(a)).toEqual(stripCosmetic(b));
}
