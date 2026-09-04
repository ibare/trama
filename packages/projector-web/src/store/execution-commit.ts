import type { ExecutionState } from '@trama-chain/core';

/**
 * ExecutionState 부분 갱신을 단일 머지로 캡슐화 — model-store 안에서 store.setState
 * 가 `executionState: { ...s.executionState, ...partial }` 패턴을 11 곳에서 직접
 * 쓰던 것을 한 자리로 모은다.
 *
 * 효과:
 *  1. ExecutionState 에 새 필드가 추가되어도 모든 호출자가 자동 보존 — 호출자가
 *     명시하지 않은 필드는 prev 의 값을 그대로 이어받는다. 호출자별로 한 필드를
 *     빠뜨려 누적 상태가 리셋되는 사고가 컴파일 시점이 아닌 런타임에 드러나던
 *     패턴 (감사 §6.2 (e)) 의 표면 제거.
 *  2. invariant 가 한 자리에 모인다 — valid ↔ pending 상호 배타를 여기서 강제한다
 *     ([[normalizeOutputExclusion]]).
 *
 * zustand `setState` 의 callback 형태와 object 형태 양쪽에서 사용 가능 — 호출자가
 * setState 호출의 spread shape 을 짤 때 `executionState: commitExecutionState(s.executionState, { ... })`
 * 한 줄로 통일.
 */
export function commitExecutionState(
  prev: ExecutionState,
  partial: Partial<ExecutionState>,
): ExecutionState {
  const next = { ...prev, ...partial };
  if (partial.validOutputs === undefined && partial.pendingOutputs === undefined) {
    return next;
  }
  return normalizeOutputExclusion(prev, next);
}

/**
 * validOutputs ↔ pendingOutputs 상호 배타 강제.
 *
 * core 의 ExecutionState 규약: pending 은 "토폴로지 정상, 첫 신호 미도착" 이라
 * 값이 있는 슬롯이 거기 남아 있을 수 없다. 한 슬롯이 두 집합에 동시에 들어가면
 * 다운스트림이 같은 슬롯을 "값 있음" 과 "대기 중" 으로 동시에 읽는다.
 *
 * 겹침이 생겼을 때 **이번 partial 에서 새로 들어온 쪽이 이긴다**:
 *  - prev 의 pending 에 없던 키 → 이번에 pending 이 붙은 것 → valid 를 뺀다
 *    (슬롯이 "첫 신호 미도착" 으로 되돌아간 경우 — 구조 변경·리셋)
 *  - 그 외 → valid 가 새로 붙었거나 이미 어긋나 있던 것 → pending 을 뺀다
 *    (첫 신호 도착·사용자 박제로 값이 생긴 경우)
 *
 * 정리와 별개로 경고를 남긴다 — 겹침은 호출자가 두 집합 중 하나만 갱신했다는
 * 신호이고, 조용히 고치기만 하면 그 실수가 영영 드러나지 않는다.
 *
 * 비용: partial 이 두 집합 중 하나라도 건드릴 때만 validOutputs 를 한 번 순회한다.
 * 겹침이 없으면 (정상 경로) 새 Set 을 만들지 않고 next 를 그대로 돌려준다.
 */
function normalizeOutputExclusion(
  prev: ExecutionState,
  next: ExecutionState,
): ExecutionState {
  let overlap: string[] | null = null;
  for (const key of next.validOutputs) {
    if (next.pendingOutputs.has(key)) (overlap ??= []).push(key);
  }
  if (overlap === null) return next;

  const validOutputs = new Set(next.validOutputs);
  const pendingOutputs = new Set(next.pendingOutputs);
  for (const key of overlap) {
    if (prev.pendingOutputs.has(key)) {
      pendingOutputs.delete(key);
    } else {
      validOutputs.delete(key);
    }
  }
  console.warn(
    `[trama] 출력 슬롯이 valid 와 pending 에 동시에 있었습니다 — 새로 들어온 쪽으로 정리했습니다: ${overlap.join(', ')}`,
  );
  return { ...next, validOutputs, pendingOutputs };
}
