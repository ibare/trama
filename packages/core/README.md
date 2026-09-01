# @trama-chain/core

Trama 모델의 도메인 계층 — 문서 스키마 · 파싱 · 결정론적 실행.

React·DOM·zustand에 의존하지 않는다. 브라우저 편집기(`projector-web`)와 정적 뷰어
(`projector-static`)가 이 패키지 위에 얹히고, Node 환경(서버 워커·CLI·LLM 파이프라인)은
이 패키지만 단독으로 쓸 수 있다.

## 설치

```bash
pnpm add @trama-chain/core
```

런타임 의존은 `zod` 하나다.

## 진입점

배럴(`.`)은 실행·생성기·단위 카탈로그까지 전부 끌어온다. 문서를 읽고 검증만 하는
호스트는 좁은 진입점을 쓰는 편이 낫다.

| 진입점 | 내용 |
|---|---|
| `@trama-chain/core` | 전체 배럴 — 모델·실행·스키마·레지스트리 |
| `@trama-chain/core/schema` | 문서 스키마 · 파싱 · 직렬화 · Model↔Document 변환. 런타임 의존은 zod 뿐 |
| `@trama-chain/core/model` | 모델 타입과 조작 연산 |
| `@trama-chain/core/execution` | 시뮬레이션 실행·전파·스냅샷 캡처 |
| `@trama-chain/core/functions` · `/combiners` | shape · combiner 레지스트리 |
| `@trama-chain/core/units` · `/history` | 단위 카탈로그 · 편집 이력 |

## 문서 읽기

```ts
import { parseTrama, documentToModel } from '@trama-chain/core/schema';

const doc = parseTrama(jsonString);   // 실패 시 TramaParseError
const model = documentToModel(doc);
```

`parseTrama`는 zod 스키마 검증과 lag=0 즉시 사이클 검사를 수행한다. shape·combiner 키까지
확인하려면 레지스트리를 넘긴다:

```ts
import { createDefaultShapeRegistry, createDefaultCombinerRegistry } from '@trama-chain/core';

parseTrama(jsonString, {
  shapeRegistry: createDefaultShapeRegistry(),
  combinerRegistry: createDefaultCombinerRegistry(),
});
```

마크다운 본문에 임베드된 문서는 첫 ` ```trama ` 펜스에서 꺼낸다:

```ts
import { extractAndParseTramaFromMarkdown } from '@trama-chain/core/schema';
```

## 실행

```ts
import { executeModel } from '@trama-chain/core/execution';
import { createDefaultShapeRegistry } from '@trama-chain/core/functions';
import { createDefaultCombinerRegistry } from '@trama-chain/core/combiners';

const trajectory = executeModel(model, {
  shapeRegistry: createDefaultShapeRegistry(),
  combinerRegistry: createDefaultCombinerRegistry(),
});
```

스텝 수는 `model.execution.steps`를 따르고, 반환값은 초기 상태를 포함한 상태 배열이다.
LaTeX 식 노드를 쓰는 모델은 `expressionEvaluator`를 함께 넘겨야 식이 평가된다.

같은 모델·같은 seed면 항상 같은 결과가 나온다. 생성기의 난수는 모델에 영속되는 seed로
재현된다.

## 타입 해석

서브경로 타입은 `exports` 맵의 `types` 조건으로 노출되며, `moduleResolution`이 `node`
(node10)인 소비자를 위해 `typesVersions` 폴백을 함께 제공한다. 가능하면 호스트 tsconfig를
`bundler` 또는 `node16`으로 두는 편이 낫다.

## 라이선스

MIT
