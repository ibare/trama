#!/usr/bin/env node
// Trama 릴리스 오케스트레이터 — 발행 3패키지를 lockstep(동일 버전)으로 범프·발행한다.
//
// 사용: node scripts/release.mjs <patch|minor|major>
//   (직접 호출하지 말고 루트 `pnpm release:patch|minor|major` 로 — typecheck/test 게이트 포함)
//
// 동작: 3패키지 버전 동시 bump(개별 태그 없이) → 커밋 → 태그 vX.Y.Z → 의존 순서로
// pnpm publish → push. 각 패키지의 prepublishOnly 가 빌드를 수행한다.
//
// core 는 publishConfig 로 main/module/types/exports/typesVersions 를 dist 로 덮어쓴다.
// workspace 안에서는 최상위 exports(= src/*.ts) 가 그대로 쓰여 소스 직참조·HMR 이 유지된다.
// 이 승격은 pnpm publish 만 수행하므로 npm publish 로 발행하지 말 것.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const bump = process.argv[2];
if (!['patch', 'minor', 'major'].includes(bump)) {
  console.error('usage: node scripts/release.mjs <patch|minor|major>');
  process.exit(1);
}

// 발행 순서 = 의존 순서. layout 이 core·tokens 를 쓰고, 두 번들은 셋을 인라인한다.
const PKGS = [
  'tokens',
  'core',
  'layout',
  'host-tiptap-bundle',
  'projector-static-bundle',
];
const run = (cmd, cwd) => execSync(cmd, { stdio: 'inherit', cwd });

// 1. 버전 동시 bump (개별 커밋/태그 없이)
for (const p of PKGS) run(`npm version ${bump} --no-git-tag-version`, `packages/${p}`);

// 새 버전 (전부 동일하므로 첫 패키지 기준)
const v = JSON.parse(readFileSync(`packages/${PKGS[0]}/package.json`, 'utf8')).version;

// 2. 커밋 + 단일 태그
run(`git commit -aqm "chore: v${v} 릴리스"`);
run(`git tag v${v}`);

// 3. 의존 순서로 발행
for (const p of PKGS) run('pnpm publish --no-git-checks', `packages/${p}`);

// 4. 커밋 + 태그 push
run('git push --follow-tags');
console.log(`\n✓ v${v} 발행 — @trama-chain/{tokens,core,layout,tiptap,static-projector}`);
