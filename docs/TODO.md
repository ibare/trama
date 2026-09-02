# TODO — trama-chain 백로그

LLM 파이프라인 작업(0.1.2) 중 발견했으나 그 작업의 범위 밖이라 미뤄둔 항목. **착수 전
현황을 다시 확인할 것** — 코드가 그새 바뀌었을 수 있다.

기록일: 2026-09-02 · 기준 버전: 0.1.2

---

## A. `serialize.ts`의 `orderNode`가 조용히 폴백한다

**현황** `orderNode`는 if-체인 끝에서 `return orderObject(n, EXPRESSION_NODE_KEY_ORDER)`로
떨어진다. 새 노드 종류를 추가하면 컴파일 에러 없이 expression의 키 순서로 직렬화된다.

**영향** 직렬화 자체는 결정적이고 값도 보존된다(`orderObject`의 extras 경로). 깨지는 것은
키 위치뿐이라 즉시 드러나지 않는다. 다음에 노드 종류를 추가하는 작업에서 밟을 자리다.

**방향** 다른 sum type 라우팅과 같은 형태로 바꾼다 — 마지막 갈래를 `never` 체크로 두어
빠진 종류에서 컴파일이 막히게 한다. 키 순서 자체를 디스크립터로 옮기는 선택지도 있으나,
직렬화는 실행 관심사가 아니므로 과할 수 있다.

**확인** `KEY_ORDER` 상수 9개가 각 Zod 스키마의 전체 키를 덮는지도 함께 본다. 0.1.2에서
value·constant·logic-gate·generator 4종의 `displayMode` 누락(및 value의 `skin`)을 메웠다.

---

## B. `passthroughSourceSpec`의 재귀에 깊이 제한이 없다

**현황** `internals.ts`의 `passthroughSourceSpec`은 source가 Observe면 `getOutputSlots`로
재귀한다. observe → observe로 `lag: 0` 사이클을 만들면 스택이 무너진다.

**영향** `parseTrama`는 사이클을 먼저 throw해서 도달하지 않는다. `validateTrama`는
도달하므로 0.1.2에서 사이클 검사를 앞으로 당기고 model 의존 쿼리를 건너뛰는 방식으로
막았다(`graphSafe`). **다른 호출자는 보호되지 않는다** — 편집기가 사이클을 만들 수 없게
막고 있는지 별도로 확인해야 한다.

**방향** 근본 해법은 `passthroughSourceSpec`에 방문 집합을 두는 것이다. 호출자마다
가드를 반복하는 대신 재귀 자체를 안전하게 만든다.

---

## C. 자동 배치가 Expression 노드의 크기를 과소평가한다

**현황** `getNodeLayout`의 `expressionSize`는 fizzex 측정값이라 서버에는 없다. 미지정
폴백(`STANDARD_PANEL.w - 60` × 60)으로 크기를 잡으므로, 실제 렌더 폭이 그보다 넓으면
자동 배치 결과에서 겹칠 수 있다.

**영향** Expression 노드가 있는 LLM 생성 문서에 한정된다. `variables`가 많거나 식이 긴
경우일수록 오차가 커진다.

**방향** 폴백 크기를 식 길이·변수 수로 추정하거나, 배치 결과를 편집기에서 한 번 열었을
때 실측으로 재배치하는 경로를 둔다. 후자가 정확하지만 서버 산출물의 완결성이 떨어진다.

---

## D. 아직 발행하지 않았다

**현황** 0.1.2로 lockstep 정렬은 끝났고 `pnpm release:patch|minor|major`가 준비돼 있다.
`@trama-chain/tiptap`·`@trama-chain/static-projector`는 npm에 0.1.2가 올라가 있고,
`core`·`layout`·`tokens`는 아직 미발행이다.

**주의** `publishConfig`의 `main`/`exports`/`typesVersions` 승격은 **pnpm publish만**
수행한다. `npm publish`로 올리면 발행물이 `src/*.ts`를 가리켜 소비자가 깨진다.
`scripts/release.mjs`가 pnpm을 쓰지만 수동 발행 시 주의할 것.

---

## E. `projector-static`의 좌표 폴백

**현황** 정적 뷰어의 노드 렌더러들은 `node.position ?? { x: 0, y: 0 }`으로 좌표 없는
노드를 전부 원점에 겹쳐 놓는다.

**영향** 자동 배치를 거친 문서에서는 발생하지 않는다. 좌표 없는 문서를 직접 정적 뷰어에
넣는 경로에만 남는다.

**방향** 뷰어가 렌더 직전에 `withAutoLayout`을 적용하거나, 좌표 없는 문서를 명시적으로
거부한다. 조용히 겹쳐 그리는 것보다는 낫다.
