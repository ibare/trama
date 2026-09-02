# @trama-chain/tokens

Trama의 디자인 토큰.

CSS 커스텀 프로퍼티는 `[data-trama-root]` 스코프 안에서만 정의된다 — 호스트 문서의
전역 스타일을 건드리지 않는다.

## 설치

```bash
pnpm add @trama-chain/tokens
```

## 사용

```ts
import { tokens } from '@trama-chain/tokens';

tokens.spacing.socketSize;  // '10px'
```

```ts
import '@trama-chain/tokens/css';   // [data-trama-root] 스코프 CSS
```

원본 JSON이 필요하면 `@trama-chain/tokens/raw`.

## 라이선스

MIT
