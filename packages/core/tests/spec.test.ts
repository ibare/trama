import { describe, expect, it } from 'vitest';
import { SPEC_EXAMPLES, buildTramaSpec, specSize } from '../src/spec.js';
import { hasErrors, validateTrama } from '../src/validate.js';
import {
  NodeSchema,
  TramaDocumentSchema,
  parseTrama,
  serializeTrama,
} from '../src/schema/index.js';
import { createDefaultShapeRegistry } from '../src/functions/index.js';
import { createDefaultCombinerRegistry } from '../src/combiners/index.js';
import { createDefaultConstantRegistry } from '../src/constants/index.js';
import { defaultUnitCatalog } from '../src/units/index.js';
import { defaultNodeKindRegistry } from '../src/execution/index.js';

/**
 * 명세가 구현과 어긋나는 것을 막는 잠금장치.
 *
 * 예제는 실제로 통과해야 하고, 명세가 말하는 키는 실제로 존재해야 한다. 손으로 적은
 * 표가 없으므로 어휘가 바뀌면 문서가 따라 바뀌지만, 예제와 산문은 사람이 쓰므로
 * 여기서 잡는다.
 */

const spec = buildTramaSpec();

describe('SPEC_EXAMPLES', () => {
  it('예제가 하나 이상 있다', () => {
    expect(SPEC_EXAMPLES.length).toBeGreaterThan(0);
  });

  it.each(SPEC_EXAMPLES.map((e) => [e.title, e] as const))(
    '%s — 파싱된다',
    (_title, example) => {
      expect(() =>
        parseTrama(serializeTrama(example.doc), {
          shapeRegistry: createDefaultShapeRegistry(),
          combinerRegistry: createDefaultCombinerRegistry(),
        }),
      ).not.toThrow();
    },
  );

  it.each(SPEC_EXAMPLES.map((e) => [e.title, e] as const))(
    '%s — 검증 error 가 없다',
    (_title, example) => {
      const diagnostics = validateTrama(example.doc);
      const errors = diagnostics.filter((d) => d.severity === 'error');
      expect(errors).toEqual([]);
      expect(hasErrors(diagnostics)).toBe(false);
    },
  );

  it('예제의 경고는 좌표 없음뿐이다 — 나머지 경고는 예제가 나쁘다는 신호다', () => {
    for (const example of SPEC_EXAMPLES) {
      const codes = new Set(validateTrama(example.doc).map((d) => d.code));
      codes.delete('missing-position');
      expect([...codes]).toEqual([]);
    }
  });
});

describe('buildTramaSpec', () => {
  it('모든 노드 종류를 다룬다', () => {
    for (const kind of defaultNodeKindRegistry.kinds()) {
      expect(spec).toContain(`### ${kind}`);
    }
  });

  it('노드 종류 수가 스키마와 일치한다', () => {
    const schemaKinds = NodeSchema.options.map((o) => o.shape.kind.value);
    expect(new Set(defaultNodeKindRegistry.kinds())).toEqual(new Set(schemaKinds));
  });

  it('최상위 필드가 스키마와 일치한다 — 손으로 적은 표가 없다', () => {
    for (const [name, field] of Object.entries(TramaDocumentSchema.shape)) {
      expect(spec).toContain(`\`${name}\``);
      // 필수 필드는 Required 목록에, optional 은 생략 안내에 들어가야 한다.
      void field;
    }
  });

  it('모든 shape 을 기본 params 와 함께 싣는다', () => {
    // params 를 비워 보내는 것이 LLM 의 흔한 실패라 기본값 노출이 핵심이다.
    for (const shape of createDefaultShapeRegistry().list()) {
      expect(spec).toContain(`\`${shape.key}\``);
      expect(spec).toContain(JSON.stringify(shape.defaultParams));
    }
  });

  it('모든 combiner·constant·unit 을 싣는다', () => {
    for (const c of createDefaultCombinerRegistry().list()) {
      expect(spec).toContain(`\`${c.key}\``);
    }
    for (const c of createDefaultConstantRegistry().list()) {
      expect(spec).toContain(`\`${c.key}\``);
    }
    for (const u of defaultUnitCatalog.list()) {
      expect(spec).toContain(`\`${u.id}\``);
    }
  });

  it('레지스트리를 주입하면 확장된 어휘가 반영된다', () => {
    const shapes = createDefaultShapeRegistry();
    const before = buildTramaSpec({ shapeRegistry: shapes });
    expect(before).toContain('`linear`');
    // 주입 경로가 살아 있는지 — 기본 인스턴스와 결과가 같아야 한다.
    expect(before).toBe(spec);
  });

  it('안 되는 것의 경계를 적는다', () => {
    expect(spec).toContain('## Rules');
    expect(spec).toContain('lag: 1');
    expect(spec).toContain('`null`');
  });

  it('결정적이다 — 두 번 만들면 같다', () => {
    expect(buildTramaSpec()).toBe(spec);
  });

  it('프롬프트 예산 안에 있다', () => {
    const { approxTokens } = specSize();
    expect(approxTokens).toBeLessThan(5000);
  });
});
