# LLM 생성 파이프라인

호스트가 LLM에게 Trama 문서를 생성시키고 검증하는 경로. 브라우저가 아닌 환경
(서버 워커·CLI)에서 동작한다.

기준 버전: 0.1.2

## 무엇이 필요한가

```bash
pnpm add @trama-chain/core @trama-chain/layout
```

`core`는 `zod` 하나에만 의존하고 `layout`은 `core`·`tokens`에만 의존한다. React도 DOM도
필요하지 않다. 렌더링은 이 경로의 일이 아니다 — 문서를 만들어 저장하는 데까지다.

## 흐름

```
명세 주입 → 생성 → 파싱 → 검증 → (실패 시 재시도) → 자동 배치 → 저장
```

### 1. 명세 주입

```ts
import { buildTramaSpec } from '@trama-chain/core/spec';

const spec = buildTramaSpec();   // 영문 마크다운, 약 2.9k 토큰
```

시스템 프롬프트에 그대로 넣는다. 표는 스키마와 레지스트리에서 파생되므로 어휘가 늘면
명세가 따라 늘고, 손으로 갱신할 것이 없다.

레지스트리를 확장했다면 주입한다 — 확장된 어휘가 명세에 반영된다.

```ts
buildTramaSpec({ shapeRegistry: myShapes });
```

`SPEC_EXAMPLES`는 few-shot으로 쓸 수 있고, `specSize()`로 프롬프트 예산을 잰다.

### 2. 파싱

```ts
import { parseTrama, extractAndParseTramaFromMarkdown } from '@trama-chain/core/schema';

const doc = parseTrama(raw);
```

LLM이 코드 펜스로 감싸 보내면 `extractAndParseTramaFromMarkdown`이 첫 ` ```trama ` 펜스를
꺼낸다. 실패는 `TramaParseError`로 throw된다 — JSON이 깨졌거나 스키마를 벗어난 경우다.

### 3. 검증

파싱을 통과해도 그래프로서 성립하지 않는 문서가 있다. 없는 노드를 가리키는 엣지,
슬롯 범위를 벗어난 연결, 종류가 맞지 않는 포트 같은 것들이다.

```ts
import { validateTrama, hasErrors, formatDiagnostics } from '@trama-chain/core/validate';

const diagnostics = validateTrama(doc);
if (hasErrors(diagnostics)) {
  // 재시도 프롬프트에 그대로 붙인다
  const feedback = formatDiagnostics(diagnostics);
}
```

진단은 `{ severity, code, path, message }`이고 메시지는 영문이다. `severity: 'warning'`은
문서를 되돌릴 이유가 아니다 — 좌표 없음(`missing-position`)은 다음 단계에서 채워지고,
focal 부재나 고립 노드는 모델의 품질 신호이지 오류가 아니다.

렌더러 어휘까지 검사하려면 허용 목록을 넘긴다. 넘기지 않으면 `skin`·`visualization`은
검사하지 않는다 — core는 그 어휘를 소유하지 않는다.

```ts
validateTrama(doc, {
  allowedSkinKinds: ['cell-array', 'thermometer-mercury'],
  allowedVisualizations: ['last-value', 'sparkline'],
});
```

### 4. 재시도

`formatDiagnostics` 결과를 원본 문서와 함께 다시 넣는다. 진단이 `path`를 들고 있어
어느 자리를 고쳐야 하는지 지시할 수 있다.

재시도 횟수에 상한을 둔다. 같은 `code`가 반복되면 명세가 그 경계를 충분히 말하지
않는다는 신호이므로, 재시도를 늘리기보다 `CONSTRAINTS`에 한 줄을 더하는 편이 낫다.

### 5. 자동 배치

명세는 `position`을 `null`로 두라고 지시한다. 좌표는 여기서 채운다.

```ts
import { withAutoLayout } from '@trama-chain/layout';

const laid = withAutoLayout(doc);
```

결정적이다 — 같은 문서면 같은 좌표가 나오고 `updatedAt`도 건드리지 않는다. 이미 좌표가
있는 노드는 그대로 두며, 전부 다시 놓으려면 `{ mode: 'all' }`.

### 6. 저장

```ts
import { serializeTrama, serializeTramaMarkdown } from '@trama-chain/core/schema';

const json = serializeTrama(laid);          // 키 순서가 결정적인 JSON
const fenced = serializeTramaMarkdown(laid); // ```trama 펜스로 감싼 형태
```

키 순서가 고정되므로 같은 문서는 같은 바이트가 된다 — diff가 의미를 갖는다.

## 선택: 스냅샷 동봉

정적 뷰어(`@trama-chain/static-projector`)는 시뮬레이션 없이 그린다. 서버에서 미리
실행해 스냅샷을 넣어두면 렌더 시점에 계산이 필요 없다.

```ts
import { documentToModel } from '@trama-chain/core/schema';
import { executeModel, captureSnapshot } from '@trama-chain/core/execution';
import { createDefaultShapeRegistry } from '@trama-chain/core/functions';
import { createDefaultCombinerRegistry } from '@trama-chain/core/combiners';

const trajectory = executeModel(documentToModel(laid), {
  shapeRegistry: createDefaultShapeRegistry(),
  combinerRegistry: createDefaultCombinerRegistry(),
});
```

LaTeX 식 노드를 쓰는 모델은 `expressionEvaluator`를 함께 넘겨야 식이 평가된다.

## 자주 걸리는 것

**shape params를 비워 보낸다.** `{ kind: 'accelerating', params: {} }`는 거부된다.
`none`을 제외한 모든 shape이 파라미터를 요구하며, 명세의 Shapes 표에 기본값이 실려 있다.

**되먹임을 `lag: 0`으로 만든다.** 값이 자기 자신에 의존하려면 `lag: 1`이어야 한다.
`lag: 0`끼리 순환하면 `instantaneous-cycle`로 거부된다.

**Expression에 상수를 자동 바인딩할 것으로 기대한다.** `variables`에 적은 이름은 자유
변수든 수학 상수든 전부 각자의 입력 엣지가 필요하다.

**Stock의 outflow를 음수로 적는다.** 슬롯이 부호를 정한다. 유입도 유출도 양수로 적는다.

**단위를 자유 문자열로 쓴다.** `unitId`는 카탈로그 id다. 자연스러운 단위가 없으면 `free`.

## 타입 해석

호스트 tsconfig의 `moduleResolution`이 `node`(node10)여도 서브경로 타입이 잡히도록
`typesVersions` 폴백을 제공한다. 가능하면 `bundler`나 `node16`을 쓰는 편이 낫다.
