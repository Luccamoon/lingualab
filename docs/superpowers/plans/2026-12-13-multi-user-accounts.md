# 多用户账号与数据隔离 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 LinguaLab 加注册登录、每用户数据隔离和 AI 每日额度，让它可以安全地对外提供访问。

**Architecture:** 自建认证（`node:crypto` 的 scrypt + HttpOnly cookie + `AuthSession` 表），不引入任何依赖；`Card` 拆成全局词条 + 每用户 `UserCard` 进度；`Session`/`Lecture` 加 `userId`，`Setting` 换成 `UserSetting`；API 继续返回原来的 `Card` 形状，合并在服务端完成。

**Tech Stack:** Next.js 14.2.5（App Router）、React 18.3.1、TypeScript 5.5、Prisma 6.16 + SQLite、vitest 2、Node ≥ 18.18。

## Global Constraints

- 代码与注释用英文；界面文案走现有双语机制（`src/lib/i18n.tsx` 的 `ZH` 表）。
- 不新增 npm 依赖，密码哈希只用 `node:crypto`。
- 不改 `README.md`，不动 Tailwind 的 `zinc-500/600` 覆盖。
- 现有 1227 张卡的内容与进度必须完整迁移；加词只增不删。
- 任何写数据库的验证都在数据库副本上做，测完不污染 `prisma/dev.db`。
- `npx vitest run` 必须全过（Task 1 之后的基线是 12 个文件 92 个用例）。`npx tsc --noEmit` 从 Task 9 结束起必须 0 错误；Task 2–8 期间允许类型错误，但只允许出现在下面「类型错误归属」列出的文件里，每个任务必须把自己负责的文件清零，清单不得变长，也不得出现新的文件。
- 类型错误归属（Task 2 结束时实测 26 处 / 10 个文件）：`src/lib/server/seed.ts` → Task 3；`src/app/api/settings/route.ts` → Task 5；`src/app/api/backup/route.ts` → Task 6；`src/app/api/cards/route.ts`、`src/app/api/cards/grade/route.ts`、`src/app/api/cards/missed/route.ts`、`src/app/api/wordbook/import/route.ts` → Task 7；`src/app/api/sessions/route.ts`、`src/app/api/review/today/route.ts` → Task 8；`src/app/api/transcribe/route.ts` → Task 9。
- 服务由 pm2 托管（进程名 `lingualab`）。改动生效要 `npm run build` 后 `pm2 restart lingualab`。
- 项目当前不是 git 仓库。Task 0 会初始化 git；如果用户拒绝，把所有 Commit 步骤当作检查点跳过。
- 迁移期间应用不可用，必须先 `pm2 stop lingualab`。
- 与设计文档的一处细化：设计里写的是给 `Setting` 加 `userId`，实现改为新建 `UserSetting` 表并删除 `Setting`。原因是 `Setting` 以 `key` 为主键，改主键会触发 SQLite 重建并要求新列有默认值，容易丢数据；换新表可以零风险迁移。
- 与设计文档的第二处细化：设计写「计数在请求开始时加」，实现改为「先做便宜的输入校验与 provider 配置检查，再计数，再调用付费接口」。目的相同（失败的付费请求不能免费重试），差别是缺参数、未知 action 这类 400 与 provider 未配置的 503 都不扣额度。

## File Structure

| 文件 | 职责 | 动作 |
| --- | --- | --- |
| `prisma/schema.prisma` | 数据模型 | 修改（两阶段） |
| `scripts/migrate-multiuser.mjs` | 迁移：快照、应用、核对 | 新建 |
| `scripts/reset-password.mjs` | 命令行重置密码 | 新建 |
| `scripts/verify-isolation.mjs` | 双账号隔离校验 | 新建 |
| `src/lib/server/password.ts` | 哈希、校验、用户名与密码规则、令牌 | 新建 |
| `src/lib/server/auth.ts` | 会话、cookie、`requireUser` | 新建 |
| `src/lib/server/ratelimit.ts` | 内存限流 | 新建 |
| `src/lib/server/claim.ts` | 认领遗留数据 | 新建 |
| `src/lib/server/quota.ts` | AI 额度常量与判断 | 新建 |
| `src/lib/server/cards.ts` | 合并 Card 与 UserCard、读写进度 | 新建 |
| `src/lib/server/mappers.ts` | 增加 UserCard / UserSetting 映射 | 修改 |
| `src/lib/server/seed.ts` | 全局种子，去掉 `seeded-v1` | 修改 |
| `src/app/api/auth/{register,login,logout,me}/route.ts` | 认证接口 | 新建 |
| `src/app/api/cards`、`cards/grade`、`cards/missed`、`wordbook/import` | 卡片隔离 | 修改 |
| `src/app/api/sessions`、`sessions/end`、`attempts`、`review/today` | 会话隔离 | 修改 |
| `src/app/api/lectures`、`audio/[name]`、`settings` | 讲座、音频、设置隔离 | 修改 |
| `src/app/api/backup/route.ts` | 备份 v2 | 修改 |
| `src/app/api/ai/route.ts`、`transcribe/route.ts` | 额度 | 修改 |
| `src/modules/{reading,speaking,writing,dictation}/*Page.tsx` | 计量请求带本地日期头 | 修改 |
| `src/components/AuthGate.tsx`、`AuthForm.tsx` | 登录门与表单 | 新建 |
| `src/components/Layout.tsx`、`Shell.tsx` | 用户名、退出、包裹登录门 | 修改 |
| `src/db/client.ts` | 401 处理与 auth 封装 | 修改 |
| `src/db/backup.ts`、`src/components/BackupPanel.tsx` | v2 格式 | 修改 |
| `public/sw.js` | v3、清缓存、不缓存 auth | 修改 |
| `tests/auth.test.ts`、`tests/quota.test.ts`、`tests/cards-merge.test.ts` | 单元测试 | 新建 |

---

### Task 0: 版本控制准备

**Files:**
- 无代码改动

**Interfaces:**
- Consumes: 无
- Produces: 一个包含迁移前全部源码的 git 提交，后续每个 Task 的 Commit 步骤都依赖它

- [ ] **Step 1: 确认当前不是 git 仓库**

Run: `git status`
Expected: `fatal: not a git repository`

- [ ] **Step 2: 初始化仓库并提交当前状态**

如果用户明确不要 git，跳过本任务，并把这个计划里所有 Commit 步骤当作「跑完测试后停一下」检查点。

~~~bash
git init
git add -A
git commit -m "chore: snapshot before multi-user work"
~~~

Expected: 提交成功。`.gitignore` 已经排除 `node_modules`、`.next`、`.env`、`prisma/dev.db`、`data/uploads`。

- [ ] **Step 3: 确认工作区干净**

Run: `git status --short`
Expected: 输出为空

---

### Task 1: 密码、令牌与输入规则

**Files:**
- Create: `src/lib/server/password.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `hashPassword(password: string): Promise<string>`
  - `verifyPassword(password: string, stored: string): Promise<boolean>`
  - `validateUsername(raw: string): string | null`（返回错误信息或 null）
  - `validatePassword(raw: string): string | null`
  - `normalizeUsername(raw: string): string`
  - `newSessionToken(): string`
  - `hashToken(token: string): string`

- [ ] **Step 1: 写失败的测试**

~~~ts
// tests/auth.test.ts
import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  hashToken,
  newSessionToken,
  normalizeUsername,
  validatePassword,
  validateUsername,
  verifyPassword,
} from '../src/lib/server/password';

describe('password hashing', () => {
  it('round-trips a correct password', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword('wrong password', hash)).toBe(false);
  });

  it('salts, so the same password hashes differently twice', async () => {
    expect(await hashPassword('same password')).not.toBe(await hashPassword('same password'));
  });

  it('never verifies the disabled-account marker', async () => {
    expect(await verifyPassword('anything', '!disabled')).toBe(false);
  });
});

describe('input rules', () => {
  it('normalizes usernames to lowercase and trims', () => {
    expect(normalizeUsername('  Alice_01 ')).toBe('alice_01');
  });

  it('accepts 3-20 chars of a-z, 0-9, underscore', () => {
    expect(validateUsername('alice_01')).toBeNull();
    expect(validateUsername('ab')).not.toBeNull();
    expect(validateUsername('has space')).not.toBeNull();
    expect(validateUsername('a'.repeat(21))).not.toBeNull();
  });

  it('requires at least 8 password characters', () => {
    expect(validatePassword('12345678')).toBeNull();
    expect(validatePassword('1234567')).not.toBeNull();
  });
});

describe('session tokens', () => {
  it('hashes deterministically and never equals the raw token', () => {
    const token = newSessionToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(token);
    expect(token.length).toBeGreaterThanOrEqual(40);
  });
});
~~~

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/auth.test.ts`
Expected: FAIL，错误是找不到 `../src/lib/server/password`

- [ ] **Step 3: 实现**

~~~ts
// src/lib/server/password.ts
// Password hashing, session tokens and input rules. Server-only; node:crypto only.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const KEY_LEN = 64;

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
export const MIN_PASSWORD_LEN = 8;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Returns an error message, or null when the username is acceptable. */
export function validateUsername(raw: string): string | null {
  return USERNAME_RE.test(normalizeUsername(raw))
    ? null
    : 'Username must be 3-20 characters: a-z, 0-9, underscore.';
}

/** Returns an error message, or null when the password is acceptable. */
export function validatePassword(raw: string): string | null {
  return typeof raw === 'string' && raw.length >= MIN_PASSWORD_LEN
    ? null
    : `Password must be at least ${MIN_PASSWORD_LEN} characters.`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = (await scrypt(password, salt, KEY_LEN)) as Buffer;
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = (await scrypt(password, Buffer.from(saltHex, 'hex'), KEY_LEN)) as Buffer;
  const expected = Buffer.from(keyHex, 'hex');
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** 32 random bytes, URL-safe. Only its SHA-256 is ever stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
~~~

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/auth.test.ts`
Expected: PASS，8 个用例全过

- [ ] **Step 5: 全量回归**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: tsc 0 错误；vitest 12 个文件全过（原有 84 个 + 新增 8 个，共 92 个）

- [ ] **Step 6: 提交**

~~~bash
git add src/lib/server/password.ts tests/auth.test.ts
git commit -m "feat(auth): password hashing, session tokens and input rules"
~~~

---

### Task 2: 数据库迁移到多用户结构

**Files:**
- Create: `scripts/migrate-multiuser.mjs`
- Modify: `prisma/schema.prisma`
- Create（脚本生成，不提交）: `prisma/migration-snapshot.json`、`prisma/dev.db.pre-multiuser.bak`

**Interfaces:**
- Consumes: Task 1 不涉及（本任务不依赖 password.ts）
- Produces:
  - 表 `User`、`AuthSession`、`AiUsage`、`UserCard`、`UserSetting`
  - `Card` 只保留内容列 + 可空 `ownerId`
  - `Session`、`Lecture` 带必填 `userId`
  - 占位用户 `legacy-owner`（`username` 为 `Legacy Owner`，`passwordHash` 为 `!disabled`），所有历史数据挂在它名下
  - `Setting` 表被删除

- [ ] **Step 1: 停服务并备份**

~~~powershell
pm2 stop lingualab
Copy-Item -LiteralPath 'prisma/dev.db' -Destination 'prisma/dev.db.pre-multiuser.bak' -Force
~~~

Expected: `pm2 status` 显示 `stopped`；备份文件存在

- [ ] **Step 2: 写迁移脚本**

~~~js
// scripts/migrate-multiuser.mjs
// Three-phase migration to the multi-user schema.
//   --snapshot  read the OLD schema and dump every row we must re-home
//   --apply     (after the phase-A db push) create the legacy owner and re-home rows
//   --verify    print row counts so the result can be checked
// Never run --snapshot after schema.prisma has been changed.
import { PrismaClient } from '@prisma/client';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const prisma = new PrismaClient();
const SNAPSHOT = path.join('prisma', 'migration-snapshot.json');
const LEGACY_ID = 'legacy-owner';
const SEED_SOURCES = new Set(['awl', 'cs-term', 'ielts']);

const mode = ['--snapshot', '--apply', '--verify'].find((m) => process.argv.includes(m));
if (!mode) {
  console.error('Usage: node scripts/migrate-multiuser.mjs --snapshot | --apply | --verify');
  process.exit(1);
}

if (mode === '--snapshot') {
  const [cards, sessions, attempts, lectures, settings] = await Promise.all([
    prisma.card.findMany(),
    prisma.session.findMany(),
    prisma.attempt.findMany(),
    prisma.lecture.findMany({ include: { segments: true } }),
    prisma.setting.findMany(),
  ]);
  await writeFile(SNAPSHOT, JSON.stringify({ cards, sessions, attempts, lectures, settings }, null, 2));
  console.log(
    `snapshot: cards=${cards.length} sessions=${sessions.length} attempts=${attempts.length} lectures=${lectures.length} settings=${settings.length}`,
  );
}

if (mode === '--apply') {
  const snap = JSON.parse(await readFile(SNAPSHOT, 'utf8'));
  await prisma.$transaction(async (tx) => {
    await tx.user.upsert({
      where: { id: LEGACY_ID },
      update: {},
      create: { id: LEGACY_ID, username: 'Legacy Owner', passwordHash: '!disabled' },
    });

    for (const c of snap.cards) {
      await tx.userCard.upsert({
        where: { userId_cardId: { userId: LEGACY_ID, cardId: c.id } },
        update: {},
        create: {
          userId: LEGACY_ID,
          cardId: c.id,
          due: new Date(c.due),
          interval: c.interval,
          ease: c.ease,
          reps: c.reps,
          lapses: c.lapses,
          lastReview: c.lastReview ? new Date(c.lastReview) : null,
          firstReview: c.firstReview ? new Date(c.firstReview) : null,
        },
      });
      if (!SEED_SOURCES.has(c.source)) {
        await tx.card.update({ where: { id: c.id }, data: { ownerId: LEGACY_ID } });
      }
    }

    for (const s of snap.sessions) {
      await tx.session.update({ where: { id: s.id }, data: { userId: LEGACY_ID } });
    }
    for (const l of snap.lectures) {
      await tx.lecture.update({ where: { id: l.id }, data: { userId: LEGACY_ID } });
    }
    for (const s of snap.settings) {
      if (s.key === 'seeded-v1') continue;
      await tx.userSetting.upsert({
        where: { userId_key: { userId: LEGACY_ID, key: s.key } },
        update: { value: s.value },
        create: { id: `set-${LEGACY_ID}-${s.key}`, userId: LEGACY_ID, key: s.key, value: s.value },
      });
    }
  });
  console.log('apply: done');
}

if (mode === '--verify') {
  const [cards, global, owned, progress, sessions, attempts, lectures, settings] = await Promise.all([
    prisma.card.count(),
    prisma.card.count({ where: { ownerId: null } }),
    prisma.card.count({ where: { ownerId: LEGACY_ID } }),
    prisma.userCard.count({ where: { userId: LEGACY_ID } }),
    prisma.session.count({ where: { userId: LEGACY_ID } }),
    prisma.attempt.count(),
    prisma.lecture.count({ where: { userId: LEGACY_ID } }),
    prisma.userSetting.count({ where: { userId: LEGACY_ID } }),
  ]);
  console.log(
    `verify: cards=${cards} global=${global} owned=${owned} progress=${progress} sessions=${sessions} attempts=${attempts} lectures=${lectures} settings=${settings}`,
  );
}

await prisma.$disconnect();
~~~

- [ ] **Step 3: 导出快照（必须在改 schema 之前）**

Run: `node scripts/migrate-multiuser.mjs --snapshot`
Expected: 打印 `snapshot: cards=1227 ...`，且 `prisma/migration-snapshot.json` 存在。记下 sessions 与 attempts 的数量，后面核对要用。

- [ ] **Step 4: 把 schema 改成阶段 A（userId 暂时可空）**

把 `prisma/schema.prisma` 全文替换为：

~~~prisma
generator client {
  provider        = "prisma-client-js"
  previewFeatures = ["driverAdapters"]
}

datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}

model User {
  id           String   @id
  username     String   @unique
  passwordHash String
  createdAt    DateTime @default(now())

  authSessions AuthSession[]
  progress     UserCard[]
  cards        Card[]
  sessions     Session[]
  lectures     Lecture[]
  settings     UserSetting[]
  aiUsage      AiUsage[]
}

model AuthSession {
  id        String   @id
  userId    String
  expiresAt DateTime
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
}

model AiUsage {
  userId String
  day    String
  kind   String
  count  Int    @default(0)
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, day, kind])
}

model Card {
  id          String  @id
  surface     String
  translation String?
  phonetic    String?
  audioUrl    String?
  context     String?
  source      String
  ownerId     String?
  owner       User?     @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  progress    UserCard[]

  @@index([source])
  @@index([ownerId])
}

model UserCard {
  userId      String
  cardId      String
  due         DateTime
  interval    Int
  ease        Float
  reps        Int
  lapses      Int
  lastReview  DateTime?
  firstReview DateTime?
  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  card Card @relation(fields: [cardId], references: [id], onDelete: Cascade)

  @@id([userId, cardId])
  @@index([userId, due])
}

model Session {
  id        String    @id
  userId    String?
  type      String
  startedAt DateTime
  endedAt   DateTime?
  wpm       Int?
  accuracy  Int?
  seen      Int
  correct   Int
  user      User?     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([startedAt])
  @@index([type])
  @@index([userId])
}

model Attempt {
  id           String   @id
  sessionId    String
  cardId       String
  surface      String
  typed        String
  correct      Boolean
  revealed     Boolean
  skipped      Boolean
  charAccuracy Float
  targetLen    Int
  elapsedMs    Int
  at           DateTime

  @@index([sessionId])
}

model Lecture {
  id        String    @id
  userId    String?
  title     String
  audioUrl  String?
  createdAt DateTime
  segments  Segment[]
  user      User?     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, createdAt])
}

model Segment {
  id        String  @id
  lectureId String
  order     Int
  start     Float
  end       Float
  text      String
  lecture   Lecture @relation(fields: [lectureId], references: [id], onDelete: Cascade)

  @@index([lectureId])
}

model Setting {
  key   String @id
  value String
}

model UserSetting {
  id     String @id
  userId String
  key    String
  value  String
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, key])
  @@index([userId])
}
~~~

- [ ] **Step 5: 应用阶段 A**

Run: `npx prisma db push && npx prisma generate`
Expected: `Your database is now in sync with your Prisma schema.`；此时 `Card` 的进度列已被删除（数据在快照和备份里）。

- [ ] **Step 6: 应用迁移**

Run: `node scripts/migrate-multiuser.mjs --apply`
Expected: 打印 `apply: done`

- [ ] **Step 7: 把 schema 改成阶段 B（userId 必填、删除 Setting）**

对 `prisma/schema.prisma` 做三处修改：

1. `Session` 里把 `userId String?` 改成 `userId String`，把 `user User? @relation(...)` 改成 `user User @relation(fields: [userId], references: [id], onDelete: Cascade)`，并把索引换成 `@@index([userId, startedAt])` 与 `@@index([userId, type])`。
2. `Lecture` 里把 `userId String?` 改成 `userId String`，把 `user User? @relation(...)` 改成 `user User @relation(fields: [userId], references: [id], onDelete: Cascade)`。
3. 整段删除 `model Setting { key String @id  value String }`。

- [ ] **Step 8: 应用阶段 B**

Run: `npx prisma db push && npx prisma generate`
Expected: 同步成功，`Setting` 表被删除。因为所有行在 Step 6 已经填好 `userId`，重建表不会失败。

- [ ] **Step 9: 核对行数**

Run: `node scripts/migrate-multiuser.mjs --verify`
Expected: `cards=1227 global=1227 owned=0 progress=1227`，`sessions` 与 `attempts` 与 Step 3 记下的快照数量一致，`settings=1`（脚本按设计跳过 `seeded-v1`，其余设置行全部保留）。

如果数字对不上，执行 `Copy-Item -LiteralPath 'prisma/dev.db.pre-multiuser.bak' -Destination 'prisma/dev.db' -Force` 回滚，然后排查，不要继续往下做。

- [ ] **Step 10: 把迁移产物加入忽略并提交**

在 `.gitignore` 末尾追加：

~~~
# multi-user migration artefacts
prisma/migration-snapshot.json
prisma/*.bak
~~~

~~~bash
git add prisma/schema.prisma scripts/migrate-multiuser.mjs .gitignore
git commit -m "feat(db): multi-user schema with legacy-owner migration"
~~~

---

### Task 3: 会话、守卫、限流与认领

**Files:**
- Create: `src/lib/server/auth.ts`
- Create: `src/lib/server/http.ts`
- Create: `src/lib/server/claim.ts`
- Create: `src/lib/server/ratelimit.ts`
- Test: `tests/auth-session.test.ts`
- Test: `tests/ratelimit.test.ts`
- Test: `tests/claim.test.ts`（评审后追加，见 Step 11）
- Modify: `.env.example`（新增 `TRUST_PROXY` 说明，见 Step 11）
- Modify: `src/lib/server/seed.ts`（删除已不存在的 `Setting` 写入）

**Interfaces:**
- Consumes: Task 1 的 `hashToken`、`newSessionToken`；Task 2 的 `User`/`AuthSession` 表
- Produces:
  - `requireUser(token: string | null): Promise<AuthUser>`，失败抛 `UnauthorizedError`
  - `userFromToken(token: string): Promise<AuthUser | null>`
  - `createSession(userId: string): Promise<{ token: string; expiresAt: Date }>`
  - `destroySession(token: string): Promise<void>`
  - `pruneExpiredSessions(): Promise<void>`
  - `SESSION_COOKIE = 'lingualab_session'`
  - `authOr401(req: NextRequest): Promise<AuthUser | NextResponse>`
  - `setSessionCookie(req, res, token, expiresAt): void`、`clearSessionCookie(res): void`
  - `allow(key, limit, windowMs, now?): boolean`、`clientIp(req): string`
  - `claimLegacyData(userId: string): Promise<void>`、`claimLegacyDataInTx(tx: Prisma.TransactionClient, userId: string): Promise<void>`（可重复调用，供注册路由在建用户事务里使用，见 Step 11）、`legacyOwnerExists(): Promise<boolean>`、`LEGACY_OWNER_ID`
  - `clientIp(req)`：只有在 `TRUST_PROXY` 打开时才返回 `x-forwarded-for` 第一段，否则返回直连地址（见 Step 11）

- [ ] **Step 1: 写失败的测试**

~~~ts
// tests/auth-session.test.ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.fn();
const remove = vi.fn();

vi.mock('../src/lib/server/prisma', () => ({
  prisma: {
    authSession: {
      findUnique: (...args: unknown[]) => findUnique(...args),
      delete: (...args: unknown[]) => remove(...args),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

import { UnauthorizedError, requireUser, userFromToken } from '../src/lib/server/auth';
import { hashToken, newSessionToken } from '../src/lib/server/password';

const future = new Date(Date.now() + 60_000);
const past = new Date(Date.now() - 60_000);

beforeEach(() => {
  findUnique.mockReset();
  remove.mockReset();
});

describe('userFromToken', () => {
  it('returns the user for a live session', async () => {
    const token = newSessionToken();
    findUnique.mockResolvedValue({
      id: hashToken(token),
      userId: 'u1',
      expiresAt: future,
      user: { id: 'u1', username: 'alice' },
    });
    expect(await userFromToken(token)).toEqual({ id: 'u1', username: 'alice' });
  });

  it('returns null and deletes an expired session', async () => {
    const token = newSessionToken();
    findUnique.mockResolvedValue({
      id: hashToken(token),
      userId: 'u1',
      expiresAt: past,
      user: { id: 'u1', username: 'alice' },
    });
    expect(await userFromToken(token)).toBeNull();
    expect(remove).toHaveBeenCalledOnce();
  });

  it('returns null for an unknown token', async () => {
    findUnique.mockResolvedValue(null);
    expect(await userFromToken(newSessionToken())).toBeNull();
  });
});

describe('requireUser', () => {
  it('throws when there is no cookie', async () => {
    await expect(requireUser(null)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('throws when the session is unknown', async () => {
    findUnique.mockResolvedValue(null);
    await expect(requireUser(newSessionToken())).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
~~~

~~~ts
// tests/ratelimit.test.ts
import { describe, expect, it } from 'vitest';
import { allow } from '../src/lib/server/ratelimit';

describe('rate limiter', () => {
  it('allows up to the limit inside one window', () => {
    const now = 1_000;
    expect(allow('win-a', 2, 60_000, now)).toBe(true);
    expect(allow('win-a', 2, 60_000, now + 1)).toBe(true);
    expect(allow('win-a', 2, 60_000, now + 2)).toBe(false);
  });

  it('resets after the window passes', () => {
    allow('win-b', 1, 60_000, 1_000);
    expect(allow('win-b', 1, 60_000, 61_001)).toBe(true);
  });

  it('keeps keys independent', () => {
    allow('win-c', 1, 60_000, 1_000);
    expect(allow('win-d', 1, 60_000, 1_000)).toBe(true);
  });
});
~~~

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/auth-session.test.ts tests/ratelimit.test.ts`
Expected: FAIL，找不到 `../src/lib/server/auth` 与 `../src/lib/server/ratelimit`

- [ ] **Step 3: 实现 auth.ts（不引入 next/server，方便单测）**

~~~ts
// src/lib/server/auth.ts
// Session lifecycle and the guard every data route uses. Server-only.
// Deliberately free of next/server imports so it can be unit-tested with a mocked Prisma.
import { prisma } from './prisma';
import { hashToken, newSessionToken } from './password';

export const SESSION_COOKIE = 'lingualab_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: string;
  username: string;
}

export class UnauthorizedError extends Error {}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.authSession.create({ data: { id: hashToken(token), userId, expiresAt } });
  return { token, expiresAt };
}

export async function destroySession(token: string): Promise<void> {
  await prisma.authSession.deleteMany({ where: { id: hashToken(token) } });
}

export async function userFromToken(token: string): Promise<AuthUser | null> {
  const row = await prisma.authSession.findUnique({
    where: { id: hashToken(token) },
    include: { user: true },
  });
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) {
    await prisma.authSession.delete({ where: { id: row.id } }).catch(() => {});
    return null;
  }
  return { id: row.user.id, username: row.user.username };
}

/** Throws UnauthorizedError when the token is missing, unknown or expired. */
export async function requireUser(token: string | null): Promise<AuthUser> {
  if (!token) throw new UnauthorizedError('Not signed in.');
  const user = await userFromToken(token);
  if (!user) throw new UnauthorizedError('Session expired.');
  return user;
}

export async function pruneExpiredSessions(): Promise<void> {
  await prisma.authSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
~~~

- [ ] **Step 4: 实现 http.ts**

~~~ts
// src/lib/server/http.ts
// Next-specific glue: turn the auth guard into a 401 response, and manage the session cookie.
import { NextRequest, NextResponse } from 'next/server';
import { requireUser, SESSION_COOKIE, UnauthorizedError, type AuthUser } from './auth';

/** Returns the signed-in user, or a ready-to-return 401 response. */
export async function authOr401(req: NextRequest): Promise<AuthUser | NextResponse> {
  try {
    return await requireUser(req.cookies.get(SESSION_COOKIE)?.value ?? null);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
    }
    throw err;
  }
}

/** Secure only over HTTPS, so plain-http localhost sign-in still works. */
export function setSessionCookie(
  req: NextRequest,
  res: NextResponse,
  token: string,
  expiresAt: Date,
): void {
  const https = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
    secure: https,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
}
~~~

- [ ] **Step 5: 实现 ratelimit.ts**（本步骤的代码已被 Step 11 取代，以 Step 11 为准）

~~~ts
// src/lib/server/ratelimit.ts
// Fixed-window limiter held in memory. One process only; counters reset on restart.
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function allow(key: string, limit: number, windowMs: number, now: number = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

export function clientIp(req: { headers: Headers }): string {
  const forwarded = req.headers.get('x-forwarded-for');
  return forwarded?.split(',')[0]?.trim() || 'unknown';
}
~~~

- [ ] **Step 6: 实现 claim.ts**（本步骤的代码已被 Step 11 取代，以 Step 11 为准）

~~~ts
// src/lib/server/claim.ts
// One-time hand-over of the pre-multi-user data to the first real account.
import { prisma } from './prisma';

export const LEGACY_OWNER_ID = 'legacy-owner';

/** True while the placeholder owner still holds the pre-migration rows. */
export async function legacyOwnerExists(): Promise<boolean> {
  const row = await prisma.user.findUnique({
    where: { id: LEGACY_OWNER_ID },
    select: { id: true },
  });
  return row !== null;
}

/** Re-home every legacy row onto userId, then drop the placeholder. */
export async function claimLegacyData(userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.userCard.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.card.updateMany({ where: { ownerId: LEGACY_OWNER_ID }, data: { ownerId: userId } });
    await tx.session.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.lecture.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.userSetting.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.aiUsage.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
    await tx.authSession.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });

    // Every relation is ON DELETE CASCADE: a missed table would silently delete real data.
    const leftovers = await Promise.all([
      tx.userCard.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.card.count({ where: { ownerId: LEGACY_OWNER_ID } }),
      tx.session.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.lecture.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.userSetting.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.aiUsage.count({ where: { userId: LEGACY_OWNER_ID } }),
      tx.authSession.count({ where: { userId: LEGACY_OWNER_ID } }),
    ]);
    if (leftovers.some((n) => n > 0)) {
      throw new Error(
        `Refusing to drop ${LEGACY_OWNER_ID}: rows still reference it (${leftovers.join('/')}).`,
      );
    }
    await tx.user.delete({ where: { id: LEGACY_OWNER_ID } });
  });
}
~~~

- [ ] **Step 7: 修掉 seed.ts 里对已删除 Setting 表的写入**

把 `src/lib/server/seed.ts` 末尾这段删掉：

~~~ts
  await prisma.setting.upsert({
    where: { key: 'seeded-v1' },
    update: {},
    create: { key: 'seeded-v1', value: 'true' },
  });
~~~

- [ ] **Step 8: 运行测试确认通过**

Run: `npx vitest run tests/auth-session.test.ts tests/ratelimit.test.ts`
Expected: PASS，8 个用例全过

- [ ] **Step 9: 全量回归并核对编译错误清单**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 14 个文件全过；tsc 错误只允许出现在这些文件里：`src/app/api/settings/route.ts`、`src/app/api/backup/route.ts`、`src/app/api/cards/route.ts`、`src/app/api/cards/grade/route.ts`、`src/app/api/cards/missed/route.ts`、`src/app/api/wordbook/import/route.ts`、`src/app/api/sessions/route.ts`、`src/app/api/review/today/route.ts`、`src/app/api/transcribe/route.ts`（本任务已把 `src/lib/server/seed.ts` 清零）。清单不得变长，也不得出现新的文件；如果本任务没碰过的文件开始报错，说明本任务写错了，先修再继续。

- [ ] **Step 10: 提交**

~~~bash
git add src/lib/server/auth.ts src/lib/server/http.ts src/lib/server/claim.ts src/lib/server/ratelimit.ts src/lib/server/seed.ts tests/auth-session.test.ts tests/ratelimit.test.ts
git commit -m "feat(auth): sessions, route guard, rate limit and legacy claim"
~~~

- [ ] **Step 11: 评审修复（人工裁定后追加，取代 Step 5 与 Step 6 的代码）**

评审发现两处计划缺陷，人工裁定按下面修。

**11a. `clientIp` 只有在配置了可信代理时才信 `x-forwarded-for`。**

~~~ts
// src/lib/server/ratelimit.ts
// Fixed-window limiter held in memory. One process only; counters reset on restart.
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export function allow(key: string, limit: number, windowMs: number, now: number = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

/**
 * True only when this process is known to sit behind a proxy that overwrites
 * x-forwarded-for (TRUST_PROXY=1). Without that the header is client-controlled,
 * and a spoofed value would give every request a fresh bucket.
 */
function trustProxy(): boolean {
  const v = process.env.TRUST_PROXY?.trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

/** The caller's address, used as a rate-limit key. */
export function clientIp(req: { headers: Headers; ip?: string }): string {
  if (trustProxy()) {
    const first = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (first) return first;
  }
  // Direct connection: use whatever address the runtime exposes.
  return req.ip?.trim() || 'unknown';
}
~~~

在 `.env.example` 里加一行：

~~~bash
# Set to 1 only when a proxy or tunnel in front of the app overwrites x-forwarded-for.
TRUST_PROXY=
~~~

实现时必须先确认这个 Next 版本（14.2）在自托管 Node 下是否真的填充 `req.ip`；如果拿不到直连地址，就让 `clientIp` 返回 `'unknown'` 并在报告里写明——此时登录限流靠用户名维度的桶兜底（Task 4 已按此写）。

`tests/ratelimit.test.ts` 增加 `clientIp` 用例（用 `vi.stubEnv` 控制 `TRUST_PROXY`）：未配置时忽略伪造的 `x-forwarded-for` 并返回 `req.ip`；配置后返回第一段；两者都拿不到时返回 `'unknown'`。

**11b. `claimLegacyData` 必须可重复调用，并提供事务内版本。**

~~~ts
// src/lib/server/claim.ts
// One-time hand-over of the pre-multi-user data to the first real account.
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export const LEGACY_OWNER_ID = 'legacy-owner';

/** True while the placeholder owner still holds the pre-migration rows. */
export async function legacyOwnerExists(): Promise<boolean> {
  const row = await prisma.user.findUnique({
    where: { id: LEGACY_OWNER_ID },
    select: { id: true },
  });
  return row !== null;
}

/**
 * Re-home every legacy row onto userId and drop the placeholder, inside the caller's
 * transaction. Safe to call again once the placeholder is gone: it returns without
 * throwing, so a retried or concurrent registration cannot orphan the legacy rows.
 */
export async function claimLegacyDataInTx(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  const owner = await tx.user.findUnique({
    where: { id: LEGACY_OWNER_ID },
    select: { id: true },
  });
  if (!owner) return;

  await tx.userCard.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
  await tx.card.updateMany({ where: { ownerId: LEGACY_OWNER_ID }, data: { ownerId: userId } });
  await tx.session.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
  await tx.lecture.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
  await tx.userSetting.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
  await tx.aiUsage.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });
  await tx.authSession.updateMany({ where: { userId: LEGACY_OWNER_ID }, data: { userId } });

  // Every relation is ON DELETE CASCADE: rows that failed to move must block the drop.
  const leftovers = await Promise.all([
    tx.userCard.count({ where: { userId: LEGACY_OWNER_ID } }),
    tx.card.count({ where: { ownerId: LEGACY_OWNER_ID } }),
    tx.session.count({ where: { userId: LEGACY_OWNER_ID } }),
    tx.lecture.count({ where: { userId: LEGACY_OWNER_ID } }),
    tx.userSetting.count({ where: { userId: LEGACY_OWNER_ID } }),
    tx.aiUsage.count({ where: { userId: LEGACY_OWNER_ID } }),
    tx.authSession.count({ where: { userId: LEGACY_OWNER_ID } }),
  ]);
  if (leftovers.some((n) => n > 0)) {
    throw new Error(
      `Refusing to drop ${LEGACY_OWNER_ID}: rows still reference it (${leftovers.join('/')}).`,
    );
  }
  await tx.user.deleteMany({ where: { id: LEGACY_OWNER_ID } });
}

/** Standalone entry point for callers that are not already inside a transaction. */
export async function claimLegacyData(userId: string): Promise<void> {
  await prisma.$transaction((tx) => claimLegacyDataInTx(tx, userId));
}
~~~

新增 `tests/claim.test.ts`（mock `../src/lib/server/prisma`，与 `tests/auth-session.test.ts` 同一写法），至少覆盖三点：

1. 占位用户存在时，七张表都被重新挂到新用户上，占位用户被删除。
2. 还有残留引用时抛错，且不删除占位用户。
3. 占位用户已经不存在时，调用直接返回、不抛错。

**11c. 提交**

~~~bash
git add src/lib/server/claim.ts src/lib/server/ratelimit.ts tests/claim.test.ts tests/ratelimit.test.ts .env.example
git commit -m "fix(auth): trust forwarded IP only behind a proxy and make the legacy claim repeatable"
~~~

---

### Task 4: 注册、登录、登出与重置密码脚本

**Files:**
- Create: `src/app/api/auth/register/route.ts`
- Create: `src/app/api/auth/login/route.ts`
- Create: `src/app/api/auth/logout/route.ts`
- Create: `src/app/api/auth/me/route.ts`
- Create: `scripts/reset-password.mjs`
- Create: `src/lib/server/password-hash.mjs`（评审后追加，见 Step 7）
- Modify: `src/lib/server/password.ts`（改为复用共享哈希模块，见 Step 7）
- Modify: `src/lib/server/ratelimit.ts`（导出 `UNKNOWN_IP`，见 Step 7）

**Interfaces:**
- Consumes: Task 1 的哈希与校验；Task 3 的 `createSession`、`destroySession`、`requireUser`、`setSessionCookie`、`clearSessionCookie`、`authOr401`、`allow`、`clientIp`、`claimLegacyDataInTx`、`LEGACY_OWNER_ID`
- Produces: 四个认证接口。成功时响应体是 `{ id, username }`，并写入 `lingualab_session` cookie
- `src/lib/server/password-hash.mjs` 导出 `hashPassword`、`verifyPassword`、`MIN_PASSWORD_LEN`、`PASSWORD_SCHEME`、`SALT_BYTES`、`KEY_LEN`；`password.ts` 原样再导出前三项，调用方与测试不需要改

- [ ] **Step 1: 写注册接口**

~~~ts
// src/app/api/auth/register/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { newId } from '@/lib/id';
import { hashPassword, normalizeUsername, validatePassword, validateUsername } from '@/lib/server/password';
import { createSession, pruneExpiredSessions } from '@/lib/server/auth';
import { setSessionCookie } from '@/lib/server/http';
import { Prisma } from '@prisma/client';
import { LEGACY_OWNER_ID, claimLegacyDataInTx } from '@/lib/server/claim';
import { UNKNOWN_IP, allow, clientIp } from '@/lib/server/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  // The address bucket only applies when a real client address is available. With a
  // shared 'unknown' key it would cap registrations for everyone at once.
  const ip = clientIp(req);
  if (ip !== UNKNOWN_IP && !allow(`register:${ip}`, 5, 60 * 60 * 1000)) {
    return NextResponse.json({ error: 'Too many registrations from this address.' }, { status: 429 });
  }

  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const usernameError = validateUsername(body.username ?? '');
  if (usernameError) return NextResponse.json({ error: usernameError }, { status: 400 });
  const passwordError = validatePassword(body.password ?? '');
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });

  const username = normalizeUsername(body.username!);
  const taken = await prisma.user.findUnique({ where: { username }, select: { id: true } });
  if (taken) return NextResponse.json({ error: 'That username is taken.' }, { status: 409 });

  const passwordHash = await hashPassword(body.password!);

  // Create the account and claim the legacy data in ONE transaction: if the claim
  // fails, the registration rolls back too, so the next attempt still sees a single
  // real user and retries the claim instead of orphaning the pre-migration rows.
  let user: { id: string; username: string };
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { id: newId('user-'), username, passwordHash },
      });
      // The first real account inherits everything that existed before multi-user.
      const realUsers = await tx.user.count({ where: { id: { not: LEGACY_OWNER_ID } } });
      if (realUsers === 1) await claimLegacyDataInTx(tx, created.id);
      return created;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ error: 'That username is taken.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Could not create the account. Try again.' }, { status: 500 });
  }

  await pruneExpiredSessions();
  const { token, expiresAt } = await createSession(user.id);
  const res = NextResponse.json({ id: user.id, username: user.username });
  setSessionCookie(req, res, token, expiresAt);
  return res;
}
~~~

- [ ] **Step 2: 写登录接口**

~~~ts
// src/app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { hashPassword, normalizeUsername, verifyPassword } from '@/lib/server/password';
import { createSession } from '@/lib/server/auth';
import { setSessionCookie } from '@/lib/server/http';
import { UNKNOWN_IP, allow, clientIp } from '@/lib/server/ratelimit';

// A well-formed hash of a password nobody can sign in with. Verifying against it
// costs the same as verifying a real account, so a username that does not exist
// does not answer faster than a wrong password. It never authenticates anything:
// the `!user` check below still rejects the request.
let decoyHashPromise: Promise<string> | null = null;
function decoyHash(): Promise<string> {
  if (!decoyHashPromise) decoyHashPromise = hashPassword('lingualab-decoy-password');
  return decoyHashPromise;
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const username = normalizeUsername(body.username ?? '');
  const password = body.password ?? '';

  // Two buckets: one per address, one per username. A spoofed or unavailable
  // address must not hand an attacker unlimited attempts against one account.
  // The address bucket is skipped when no real address is available: a shared
  // 'unknown' key would let one client lock every account out of signing in.
  const ip = clientIp(req);
  const ipAllowed = ip === UNKNOWN_IP || allow(`login:ip:${ip}`, 10, 15 * 60 * 1000);
  const userAllowed = allow(`login:user:${username}`, 10, 15 * 60 * 1000);
  if (!ipAllowed || !userAllowed) {
    return NextResponse.json({ error: 'Too many sign-in attempts. Try again later.' }, { status: 429 });
  }

  const user = username ? await prisma.user.findUnique({ where: { username } }) : null;
  // Always spend the same password-verification work, so the response time cannot
  // be used to enumerate accounts either.
  const ok = await verifyPassword(password, user?.passwordHash ?? (await decoyHash()));
  // One message for both cases so the endpoint cannot be used to enumerate accounts.
  if (!user || !ok) {
    return NextResponse.json({ error: 'Incorrect username or password.' }, { status: 401 });
  }

  const { token, expiresAt } = await createSession(user.id);
  const res = NextResponse.json({ id: user.id, username: user.username });
  setSessionCookie(req, res, token, expiresAt);
  return res;
}
~~~

> 人工裁决（Task 3 评审遗留）：登录接口对不存在的用户名也执行一次等时的哈希校验（`decoyHash()`），响应耗时不再泄漏账号是否存在。`!user` 仍然拒绝请求，所以这个替身哈希不可能用来登录。

- [ ] **Step 3: 写登出与当前用户接口**

~~~ts
// src/app/api/auth/logout/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { destroySession, SESSION_COOKIE } from '@/lib/server/auth';
import { clearSessionCookie } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) await destroySession(token);
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
~~~

~~~ts
// src/app/api/auth/me/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { requireUser, SESSION_COOKIE, UnauthorizedError } from '@/lib/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await requireUser(req.cookies.get(SESSION_COOKIE)?.value ?? null);
    return NextResponse.json(user);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
    }
    throw err;
  }
}
~~~

- [ ] **Step 4: 写重置密码脚本**

~~~js
// scripts/reset-password.mjs
// Usage: node scripts/reset-password.mjs <username> <new-password>
import { PrismaClient } from '@prisma/client';
import { MIN_PASSWORD_LEN, hashPassword } from '../src/lib/server/password-hash.mjs';

const prisma = new PrismaClient();

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < MIN_PASSWORD_LEN) {
  console.error(
    `Usage: node scripts/reset-password.mjs <username> <new-password> (${MIN_PASSWORD_LEN}+ characters)`,
  );
  process.exit(1);
}

const passwordHash = await hashPassword(password);

const user = await prisma.user.update({
  where: { username: username.trim().toLowerCase() },
  data: { passwordHash },
});
await prisma.authSession.deleteMany({ where: { userId: user.id } });
console.log(`Password updated for ${user.username}; existing sessions revoked.`);
await prisma.$disconnect();
~~~

- [ ] **Step 5: 核对编译与测试**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 全过；tsc 错误清单与 Task 3 结束时完全相同（本任务不改任何报错文件），清单没有变长。

- [ ] **Step 6: 提交**

~~~bash
git add src/app/api/auth scripts/reset-password.mjs
git commit -m "feat(auth): register, login, logout, me and password reset script"
~~~

---

- [ ] **Step 7: 按评审裁决修订（限流退化与哈希契约重复）**

> 人工裁决（Task 4 评审）：(1) `clientIp` 拿不到真实地址时返回 `'unknown'`，此时登录与注册**不启用地址桶**——共享的 `'unknown'` 键会让任一客户端把所有人锁在门外；地址已知时仍按地址限流，登录的用户名桶始终生效。代价是默认（无代理）部署下注册不设地址上限，部署在代理后面时把 `TRUST_PROXY=1` 打开即可恢复按地址限流。(2) 哈希契约从 `scripts/reset-password.mjs` 抽到 `src/lib/server/password-hash.mjs`，应用与脚本共用同一份实现。Step 1、Step 2 的限流片段与 Step 4 的脚本已按这两条裁决改写；本 Step 负责它们依赖的新文件，三处一起提交。

**7a. 共享哈希模块**

~~~js
// src/lib/server/password-hash.mjs
// Password hashing primitives shared by the app (src/lib/server/password.ts) and the
// operator scripts (scripts/reset-password.mjs). Plain ESM and node:crypto only, so the
// two sides cannot drift: change a parameter here and both follow.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);

export const PASSWORD_SCHEME = 'scrypt';
export const SALT_BYTES = 16;
export const KEY_LEN = 64;
export const MIN_PASSWORD_LEN = 8;

/** Stored format: `scrypt$<salt hex>$<key hex>`. */
export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(password, salt, KEY_LEN);
  return `${PASSWORD_SCHEME}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== PASSWORD_SCHEME || !saltHex || !keyHex) return false;
  const key = await scrypt(password, Buffer.from(saltHex, 'hex'), KEY_LEN);
  const expected = Buffer.from(keyHex, 'hex');
  return key.length === expected.length && timingSafeEqual(key, expected);
}
~~~

**7b. `password.ts` 改为复用它**

`src/lib/server/password.ts` 里的哈希与校验整体换成再导出；用户名规则、令牌函数与全部现有导出保持不变，`tests/auth.test.ts` 不需要改：

~~~ts
// Password hashing, session tokens and input rules. Server-only; node:crypto only.
// The hashing primitives live in password-hash.mjs so the app and scripts/reset-password.mjs
// cannot drift apart.
import { createHash, randomBytes } from 'node:crypto';
import { MIN_PASSWORD_LEN, hashPassword, verifyPassword } from './password-hash.mjs';

export { MIN_PASSWORD_LEN, hashPassword, verifyPassword };

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Returns an error message, or null when the username is acceptable. */
export function validateUsername(raw: string): string | null {
  return USERNAME_RE.test(normalizeUsername(raw))
    ? null
    : 'Username must be 3-20 characters: a-z, 0-9, underscore.';
}

/** Returns an error message, or null when the password is acceptable. */
export function validatePassword(raw: string): string | null {
  return typeof raw === 'string' && raw.length >= MIN_PASSWORD_LEN
    ? null
    : `Password must be at least ${MIN_PASSWORD_LEN} characters.`;
}

/** 32 random bytes, URL-safe. Only its SHA-256 is ever stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
~~~

**7c. `ratelimit.ts` 导出哨兵常量**

`src/lib/server/ratelimit.ts` 新增导出，`clientIp` 的最后一行改为返回它（其余不变）：

~~~ts
/** Returned by clientIp when no real client address is available. */
export const UNKNOWN_IP = 'unknown';
~~~

~~~ts
  return req.ip?.trim() || UNKNOWN_IP;
~~~

**7d. 核对与提交**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 15 个文件 110 个用例全过（`tests/auth.test.ts` 不改）；tsc 清单与本任务开始时完全相同（25 处 / 9 个文件），`src/lib/server/password.ts`、`src/lib/server/ratelimit.ts` 与新增的 `password-hash.mjs` 都是 0 错误。

~~~bash
git add src/app/api/auth scripts/reset-password.mjs src/lib/server/password.ts src/lib/server/password-hash.mjs src/lib/server/ratelimit.ts
git commit -m "fix(auth): skip the address bucket without a client address and share the password hash"
~~~

---

### Task 5: 设置接口迁移到 UserSetting

**Files:**
- Modify: `src/app/api/settings/route.ts`

**Interfaces:**
- Consumes: Task 3 的 `authOr401`；Task 2 的 `UserSetting` 表；`src/lib/server/mappers.ts` 的 `toSetting`
- Produces: 按用户读写的 `GET/PUT /api/settings`，返回形状不变（`SettingRow[]` / `SettingRow`）

- [ ] **Step 1: 重写路由**

~~~ts
// src/app/api/settings/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toSetting } from '@/lib/server/mappers';
import { newId } from '@/lib/id';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.userSetting.findMany({ where: { userId: auth.id } });
  return NextResponse.json(rows.map(toSetting));
}

export async function PUT(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const { key, value } = (await req.json()) as { key: string; value: unknown };
  if (!key) return NextResponse.json({ error: 'key required' }, { status: 400 });
  const serialized = JSON.stringify(value);
  const row = await prisma.userSetting.upsert({
    where: { userId_key: { userId: auth.id, key } },
    update: { value: serialized },
    create: { id: newId('set-'), userId: auth.id, key, value: serialized },
  });
  return NextResponse.json(toSetting(row));
}
~~~

- [ ] **Step 2: 核对编译与测试**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 全过；`src/app/api/settings/route.ts` 已清零，tsc 错误只剩在 Task 3 列出的其余文件里，清单没有变长。

- [ ] **Step 3: 提交**

~~~bash
git add src/app/api/settings/route.ts
git commit -m "feat(settings): per-user settings backed by UserSetting"
~~~

---

### Task 6: 备份接口升到 v2（只导出、只覆盖自己的数据）

**Files:**
- Modify: `src/app/api/backup/route.ts`
- Modify: `src/db/backup.ts`
- Modify: `src/components/BackupPanel.tsx`
- Modify: `tests/backup.test.ts`（实现时发现的计划缺口，见 Step 6）
- Modify: `src/lib/i18n.tsx`（评审后追加，见 Step 7）

**Interfaces:**
- Consumes: Task 3 的 `authOr401`；Task 2 的表结构
- Produces: `Backup` v2 形状——`cards` 只含自己的词条，新增 `progress` 数组（自己的全部进度，含全局词的进度）

- [ ] **Step 1: 改客户端类型与校验**

~~~ts
// src/db/backup.ts
// Backup types + validation (client) and export/import via the Prisma API.
// v2 is per-user: it carries the caller's own cards plus their progress on every card.
import type { Attempt, Card, Lecture, Session, SettingRow, SrsState } from '../types';
import { exportBackupApi, importBackupApi } from './client';

export interface BackupProgress {
  cardId: string;
  srs: SrsState;
  lastReview?: string;
  firstReview?: string;
}

export interface Backup {
  app: 'lingualab';
  version: 2;
  exportedAt: string;
  /** Only the caller's own cards; built-in decks are shared and never exported. */
  cards: Card[];
  /** Progress on every card, including shared deck cards. */
  progress: BackupProgress[];
  sessions: Session[];
  attempts: Attempt[];
  lectures: Lecture[];
  settings: SettingRow[];
}

const CARD_SOURCES = new Set(['awl', 'cs-term', 'ielts', 'lecture', 'paper', 'manual']);

function isSrs(value: unknown): value is SrsState {
  const s = value as SrsState | undefined;
  return (
    typeof s?.due === 'string' &&
    typeof s?.interval === 'number' &&
    typeof s?.ease === 'number' &&
    typeof s?.reps === 'number' &&
    typeof s?.lapses === 'number'
  );
}

export async function exportAll(): Promise<Backup> {
  return exportBackupApi();
}

export function validateBackup(data: unknown): Backup {
  if (typeof data !== 'object' || data === null) throw new Error('Backup must be a JSON object.');
  const b = data as Partial<Backup>;
  if (b.app !== 'lingualab') throw new Error('Not a LinguaLab backup file.');
  if (b.version !== 2) {
    throw new Error(
      `Unsupported backup version: ${String(b.version)}. Version 1 backups predate accounts and cannot be imported.`,
    );
  }
  for (const key of ['cards', 'progress', 'sessions', 'attempts', 'lectures', 'settings'] as const) {
    if (!Array.isArray(b[key])) throw new Error(`Backup is missing the "${key}" table.`);
  }
  for (const c of b.cards!) {
    if (typeof c?.id !== 'string' || typeof c?.surface !== 'string' || !CARD_SOURCES.has(c?.source) || !isSrs(c?.srs)) {
      throw new Error('Backup contains an invalid card entry.');
    }
  }
  for (const p of b.progress!) {
    if (typeof p?.cardId !== 'string' || !isSrs(p?.srs)) {
      throw new Error('Backup contains an invalid progress entry.');
    }
  }
  return b as Backup;
}

export async function importAll(backup: Backup): Promise<void> {
  await importBackupApi(backup);
}
~~~

- [ ] **Step 2: 重写备份路由**

~~~ts
// src/app/api/backup/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toCard, toSession, toAttempt, toLecture, toSetting } from '@/lib/server/mappers';
import { newId } from '@/lib/id';
import type { Backup, BackupProgress } from '@/db/backup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const [ownCards, progress, sessions, lectures, settings] = await Promise.all([
    prisma.card.findMany({ where: { ownerId: auth.id } }),
    prisma.userCard.findMany({ where: { userId: auth.id } }),
    prisma.session.findMany({ where: { userId: auth.id } }),
    prisma.lecture.findMany({ where: { userId: auth.id }, include: { segments: true } }),
    prisma.userSetting.findMany({ where: { userId: auth.id } }),
  ]);
  const sessionIds = sessions.map((s) => s.id);
  const attempts = sessionIds.length
    ? await prisma.attempt.findMany({ where: { sessionId: { in: sessionIds } } })
    : [];

  const byCard = new Map(progress.map((p) => [p.cardId, p]));
  const backup: Backup = {
    app: 'lingualab',
    version: 2,
    exportedAt: new Date().toISOString(),
    cards: ownCards.map((row) => {
      const p = byCard.get(row.id);
      return toCard({
        ...row,
        due: p?.due ?? new Date(),
        interval: p?.interval ?? 0,
        ease: p?.ease ?? 2.5,
        reps: p?.reps ?? 0,
        lapses: p?.lapses ?? 0,
        lastReview: p?.lastReview ?? null,
        firstReview: p?.firstReview ?? null,
      });
    }),
    progress: progress.map((p): BackupProgress => ({
      cardId: p.cardId,
      srs: {
        due: p.due.toISOString(),
        interval: p.interval,
        ease: p.ease,
        reps: p.reps,
        lapses: p.lapses,
      },
      lastReview: p.lastReview?.toISOString(),
      firstReview: p.firstReview?.toISOString(),
    })),
    sessions: sessions.map(toSession),
    attempts: attempts.map(toAttempt),
    lectures: lectures.map(toLecture),
    settings: settings.map(toSetting),
  };
  return NextResponse.json(backup);
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const backup = (await req.json()) as Backup;
  if (backup.app !== 'lingualab' || backup.version !== 2) {
    return NextResponse.json({ error: 'not a valid LinguaLab v2 backup' }, { status: 400 });
  }

  await prisma.$transaction(async (tx) => {
    // Wipe ONLY this user's rows. Shared deck cards and other users are never touched.
    const ownSessions = await tx.session.findMany({ where: { userId: auth.id }, select: { id: true } });
    await tx.attempt.deleteMany({ where: { sessionId: { in: ownSessions.map((s) => s.id) } } });
    await tx.session.deleteMany({ where: { userId: auth.id } });
    await tx.lecture.deleteMany({ where: { userId: auth.id } });
    await tx.userSetting.deleteMany({ where: { userId: auth.id } });
    await tx.userCard.deleteMany({ where: { userId: auth.id } });
    await tx.card.deleteMany({ where: { ownerId: auth.id } });

    for (const c of backup.cards) {
      await tx.card.create({
        data: {
          id: c.id,
          surface: c.surface,
          translation: c.translation ?? null,
          phonetic: c.phonetic ?? null,
          audioUrl: c.audioUrl ?? null,
          context: c.context ?? null,
          source: c.source,
          ownerId: auth.id,
        },
      });
    }

    for (const p of backup.progress) {
      const exists = await tx.card.findUnique({ where: { id: p.cardId }, select: { id: true } });
      if (!exists) continue;
      await tx.userCard.create({
        data: {
          userId: auth.id,
          cardId: p.cardId,
          due: new Date(p.srs.due),
          interval: p.srs.interval,
          ease: p.srs.ease,
          reps: p.srs.reps,
          lapses: p.srs.lapses,
          lastReview: p.lastReview ? new Date(p.lastReview) : null,
          firstReview: p.firstReview ? new Date(p.firstReview) : null,
        },
      });
    }

    for (const s of backup.sessions) {
      await tx.session.create({
        data: {
          id: s.id,
          userId: auth.id,
          type: s.type,
          startedAt: new Date(s.startedAt),
          endedAt: s.endedAt ? new Date(s.endedAt) : null,
          wpm: s.metrics.wpm ?? null,
          accuracy: s.metrics.accuracy ?? null,
          seen: s.metrics.seen,
          correct: s.metrics.correct,
        },
      });
    }

    for (const a of backup.attempts) {
      await tx.attempt.create({
        data: { ...a, at: new Date(a.at) },
      });
    }

    for (const lec of backup.lectures) {
      await tx.lecture.create({
        data: {
          id: lec.id,
          userId: auth.id,
          title: lec.title,
          audioUrl: lec.audioUrl ?? null,
          createdAt: new Date(),
          segments: {
            create: lec.transcript.map((s, i) => ({
              id: newId('seg-'),
              order: i,
              start: s.start,
              end: s.end,
              text: s.text,
            })),
          },
        },
      });
    }

    for (const s of backup.settings) {
      await tx.userSetting.create({
        data: { id: newId('set-'), userId: auth.id, key: s.key, value: JSON.stringify(s.value) },
      });
    }
  });

  return NextResponse.json({ ok: true });
}
~~~

- [ ] **Step 3: 更新备份面板文案**

在 `src/components/BackupPanel.tsx` 里做两处修改：

1. 把导出成功提示改成包含进度条数：

~~~tsx
    setMessage(
      `Exported ${backup.cards.length} own cards, ${backup.progress.length} progress rows, ${backup.sessions.length} sessions, ${backup.attempts.length} attempts.`,
    );
~~~

2. 把确认弹窗最后一行从 `This REPLACES all current local data.` 改成 `This replaces your own data only. Shared decks and other accounts are untouched.`

- [ ] **Step 4: 核对编译与测试**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 全过；`src/app/api/backup/route.ts` 已清零，tsc 错误只剩在 `src/app/api/cards/route.ts`、`src/app/api/cards/grade/route.ts`、`src/app/api/cards/missed/route.ts`、`src/app/api/wordbook/import/route.ts`、`src/app/api/sessions/route.ts`、`src/app/api/review/today/route.ts`、`src/app/api/transcribe/route.ts` 里，清单没有变长。

- [ ] **Step 5: 提交**

~~~bash
git add src/app/api/backup/route.ts src/db/backup.ts src/components/BackupPanel.tsx
git commit -m "feat(backup): per-user v2 export and import"
~~~

---

- [ ] **Step 6: 把 `tests/backup.test.ts` 迁到 v2**

> 计划缺口（Task 6 实现时发现）：仓库里原有的 `tests/backup.test.ts` 用的是 v1 夹具（`version: 1`、没有 `progress`），并且断言「version 2 被拒绝」。Step 1 把 `validateBackup` 改成只接受 v2 之后，这个文件必然变红，vitest 无法全过，tsc 清单也会多出一个文件，两条都与 Global Constraints 冲突。裁决：把这个测试迁到 v2，而不是放宽实现。

~~~ts
// tests/backup.test.ts
import { describe, expect, it } from 'vitest';
import { validateBackup, type Backup } from '../src/db/backup';

function validBackup(): Backup {
  return {
    app: 'lingualab',
    version: 2,
    exportedAt: '2026-12-10T12:00:00.000Z',
    cards: [
      {
        id: 'card-1',
        surface: 'cache',
        source: 'cs-term',
        srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 },
      },
    ],
    progress: [
      {
        cardId: 'card-1',
        srs: { due: '2026-12-11T12:00:00.000Z', interval: 1, ease: 2.5, reps: 1, lapses: 0 },
      },
    ],
    sessions: [],
    attempts: [],
    lectures: [],
    settings: [{ key: 'seeded-v1', value: true }],
  };
}

describe('validateBackup', () => {
  it('accepts a well-formed backup', () => {
    expect(validateBackup(validBackup()).cards).toHaveLength(1);
  });

  it('rejects non-objects and foreign files', () => {
    expect(() => validateBackup(null)).toThrow();
    expect(() => validateBackup({ app: 'other', version: 2 })).toThrow(/LinguaLab/);
  });

  it('rejects unsupported versions', () => {
    expect(() => validateBackup({ ...validBackup(), version: 1 })).toThrow(/version/);
  });

  it('rejects missing tables', () => {
    const b = validBackup() as Partial<Backup>;
    delete b.attempts;
    expect(() => validateBackup(b)).toThrow(/attempts/);
  });

  it('rejects cards with invalid srs fields', () => {
    const b = validBackup();
    b.cards[0].srs.ease = 'high' as unknown as number;
    expect(() => validateBackup(b)).toThrow(/invalid card/);
  });

  it('rejects progress entries with invalid srs fields', () => {
    const b = validBackup();
    b.progress[0].srs.ease = 'high' as unknown as number;
    expect(() => validateBackup(b)).toThrow(/invalid progress/);
  });
});
~~~

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 15 个文件 111 个用例全过；`src/app/api/backup/route.ts` 与 `tests/backup.test.ts` 都是 0 错误，tsc 错误只剩 18 处 / 7 个文件（`cards/grade` 4、`cards/missed` 3、`cards/route` 4、`review/today` 3、`sessions` 1、`transcribe` 2、`wordbook/import` 1），清单没有变长。

~~~bash
git add tests/backup.test.ts
git commit -m "test(backup): move the backup validation test to v2"
~~~

---

- [ ] **Step 7: 按评审裁决修订（跨用户写入、面板文案、批量恢复）**

> 人工裁决（Task 6 评审）：(1) 导入时 attempts 的 `sessionId` 直接取自请求体，而 `Attempt` 表没有外键，构造的备份可以把答题记录写进别人的会话——只接受本次导入创建的会话，其余条目丢弃。(2) 备份面板的说明仍写着「Restoring replaces all local data」，与新的「只覆盖自己的数据」矛盾——同步改这行与它的中文对照。(3) 导入时每条进度行两次查询，1227 条约 2450 次往返，超过 Prisma 交互事务默认 5 秒超时——改成一次查出存在的 cardId 再 `createMany`。(4) 路由不补测试，隔离性留给 Task 12 的校验脚本。本 Step 的代码取代 Step 2 的 progress 循环与 attempts 循环、Step 3 的面板说明。

**7a. 路由：批量进度与 attempts 归属**

`src/app/api/backup/route.ts` 的 POST 里，把 Step 2 的 progress 循环换成：

~~~ts
    // One query for the cards that exist, then a single batched insert: a per-row
    // findUnique + create would be ~2450 round trips for a 1227-row account and blow
    // Prisma's default 5s interactive-transaction timeout.
    const progressRows = backup.progress;
    const existingCards = progressRows.length
      ? await tx.card.findMany({
          where: { id: { in: progressRows.map((p) => p.cardId) } },
          select: { id: true },
        })
      : [];
    const existingIds = new Set(existingCards.map((c) => c.id));
    const rows = progressRows.filter((p) => existingIds.has(p.cardId));
    if (rows.length) {
      await tx.userCard.createMany({
        data: rows.map((p) => ({
          userId: auth.id,
          cardId: p.cardId,
          due: new Date(p.srs.due),
          interval: p.srs.interval,
          ease: p.srs.ease,
          reps: p.srs.reps,
          lapses: p.srs.lapses,
          lastReview: p.lastReview ? new Date(p.lastReview) : null,
          firstReview: p.firstReview ? new Date(p.firstReview) : null,
        })),
      });
    }
~~~

把 Step 2 的 attempts 循环换成：

~~~ts
    // Attempts carry no foreign key to Session, so a crafted backup could otherwise
    // write rows into another user's sessions. Only accept the sessions this import
    // just created; anything else is dropped.
    const importedSessionIds = new Set(backup.sessions.map((s) => s.id));
    for (const a of backup.attempts) {
      if (!importedSessionIds.has(a.sessionId)) continue;
      await tx.attempt.create({
        data: { ...a, at: new Date(a.at) },
      });
    }
~~~

**7b. 面板说明与中文对照**

`src/components/BackupPanel.tsx` 的说明行改成：

~~~tsx
        <Bi en="Full JSON export of your own cards, progress, sessions, attempts, lectures and settings. Restoring replaces your own data only; shared decks and other accounts are untouched." />
~~~

`src/lib/i18n.tsx` 的 `ZH` 表里，把旧的 `Full JSON export of every table …` 条目换成新键（先确认旧英文串在 `src/` 里已无其他引用；若还有，保留旧条目、只加新的）：

~~~ts
  'Full JSON export of your own cards, progress, sessions, attempts, lectures and settings. Restoring replaces your own data only; shared decks and other accounts are untouched.':
    '以 JSON 导出你自己的卡片、进度、会话、尝试、讲座与设置。恢复只替换你自己的数据，共享词库与其他账号不受影响。',
~~~

**7c. 核对与提交**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 15 个文件 111 个用例全过；tsc 仍是 18 处 / 7 个文件，`src/app/api/backup/route.ts`、`src/components/BackupPanel.tsx`、`src/lib/i18n.tsx` 与 `tests/backup.test.ts` 都是 0 错误，清单没有变长。

~~~bash
git add src/app/api/backup/route.ts src/components/BackupPanel.tsx src/lib/i18n.tsx
git commit -m "fix(backup): scope imported attempts, batch the progress restore and correct the panel copy"
~~~

---

### Task 7: 卡片数据按用户隔离

**Files:**
- Create: `src/lib/server/cards.ts`
- Test: `tests/cards-merge.test.ts`
- Modify: `src/app/api/cards/route.ts`
- Modify: `src/app/api/cards/grade/route.ts`
- Modify: `src/app/api/cards/missed/route.ts`
- Modify: `src/app/api/wordbook/import/route.ts`
- Modify: `src/lib/server/seed.ts`（评审后追加，见 Step 11）
- Modify: `tests/seed.test.ts`（评审后追加，见 Step 11）

**Interfaces:**
- Consumes: Task 3 的 `authOr401`；Task 2 的 `Card`/`UserCard`；`src/lib/srs.ts` 的 `freshSrs`、`schedule`、`Rating`；`src/lib/server/mappers.ts` 的 `toCard`、`CardRow`
- Produces:
  - `mergeCards(rows: CardRow[], progress: ProgressRow[], now?: Date): Card[]`
  - `listCards(userId: string, source?: string): Promise<Card[]>`
  - `saveProgress(userId, cardId, card, firstReview?): Promise<UserCardRow>`
  - `gradeUserCard(userId, cardId, rating): Promise<Card | null>`

- [ ] **Step 1: 写失败的测试**

~~~ts
// tests/cards-merge.test.ts
import { describe, expect, it } from 'vitest';
import { mergeCards } from '../src/lib/server/cards';
import type { CardRow } from '../src/lib/server/mappers';

const row: CardRow = {
  id: 'awl-analyse',
  surface: 'analyse',
  translation: '分析',
  phonetic: null,
  audioUrl: null,
  context: null,
  source: 'awl',
  due: new Date('2020-01-01T00:00:00.000Z'),
  interval: 0,
  ease: 2.5,
  reps: 0,
  lapses: 0,
  lastReview: null,
  firstReview: null,
};

describe('mergeCards', () => {
  it('treats a card with no progress row as new and due now', () => {
    const now = new Date('2026-12-13T00:00:00.000Z');
    const [card] = mergeCards([row], [], now);
    expect(card.srs.reps).toBe(0);
    expect(card.srs.lapses).toBe(0);
    expect(card.srs.due).toBe(now.toISOString());
    expect(card.firstReview).toBeUndefined();
  });

  it('uses the caller progress when a row exists', () => {
    const [card] = mergeCards([row], [
      {
        cardId: row.id,
        due: new Date('2026-12-20T00:00:00.000Z'),
        interval: 5,
        ease: 2.6,
        reps: 3,
        lapses: 1,
        lastReview: new Date('2026-12-15T00:00:00.000Z'),
        firstReview: new Date('2026-12-01T00:00:00.000Z'),
      },
    ]);
    expect(card.srs.interval).toBe(5);
    expect(card.srs.reps).toBe(3);
    expect(card.firstReview).toBe('2026-12-01T00:00:00.000Z');
  });

  it('keeps the content fields', () => {
    const [card] = mergeCards([row], []);
    expect(card.surface).toBe('analyse');
    expect(card.translation).toBe('分析');
    expect(card.source).toBe('awl');
  });
});
~~~

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/cards-merge.test.ts`
Expected: FAIL，找不到 `../src/lib/server/cards`

- [ ] **Step 3: 实现 cards.ts**

~~~ts
// src/lib/server/cards.ts
// Card reads and writes scoped to one user: shared deck rows plus the caller's
// own cards, merged with that caller's progress. API shape stays the old Card.
import { prisma } from './prisma';
import { freshSrs, schedule, type Rating } from '../srs';
import { toCard, type CardRow } from './mappers';
import type { Card } from '../../types';

export interface ProgressRow {
  cardId: string;
  due: Date;
  interval: number;
  ease: number;
  reps: number;
  lapses: number;
  lastReview: Date | null;
  firstReview: Date | null;
}

/** Merge content rows with the caller's progress; a card without progress is new. */
export function mergeCards(rows: CardRow[], progress: ProgressRow[], now: Date = new Date()): Card[] {
  const byCard = new Map(progress.map((p) => [p.cardId, p]));
  return rows.map((row) => {
    const p = byCard.get(row.id);
    if (!p) {
      const srs = freshSrs();
      return toCard({
        ...row,
        due: now,
        interval: srs.interval,
        ease: srs.ease,
        reps: srs.reps,
        lapses: srs.lapses,
        lastReview: null,
        firstReview: null,
      });
    }
    return toCard({
      ...row,
      due: p.due,
      interval: p.interval,
      ease: p.ease,
      reps: p.reps,
      lapses: p.lapses,
      lastReview: p.lastReview,
      firstReview: p.firstReview,
    });
  });
}

export async function listCards(userId: string, source?: string): Promise<Card[]> {
  const [rows, progress] = await Promise.all([
    prisma.card.findMany({
      where: {
        AND: [
          { OR: [{ ownerId: null }, { ownerId: userId }] },
          ...(source ? [{ source }] : []),
        ],
      },
    }),
    prisma.userCard.findMany({ where: { userId } }),
  ]);
  return mergeCards(rows, progress).sort((a, b) => a.srs.due.localeCompare(b.srs.due));
}

/** Upsert one user's progress for one card. */
export async function saveProgress(
  userId: string,
  cardId: string,
  card: Card,
  firstReview?: Date | null,
) {
  const srs = {
    due: new Date(card.srs.due),
    interval: card.srs.interval,
    ease: card.srs.ease,
    reps: card.srs.reps,
    lapses: card.srs.lapses,
    lastReview: card.lastReview ? new Date(card.lastReview) : null,
  };
  return prisma.userCard.upsert({
    where: { userId_cardId: { userId, cardId } },
    update: { ...srs, ...(firstReview ? { firstReview } : {}) },
    create: {
      userId,
      cardId,
      ...srs,
      firstReview: firstReview ?? (card.firstReview ? new Date(card.firstReview) : null),
    },
  });
}

/** Grade a card for one user. Returns null when the card is not visible to them. */
export async function gradeUserCard(
  userId: string,
  cardId: string,
  rating: Rating,
): Promise<Card | null> {
  const row = await prisma.card.findFirst({
    where: { id: cardId, OR: [{ ownerId: null }, { ownerId: userId }] },
  });
  if (!row) return null;
  const progress = await prisma.userCard.findUnique({ where: { userId_cardId: { userId, cardId } } });
  const base = mergeCards([row], progress ? [progress] : [])[0];
  const updated = schedule(base, rating);
  // Any first grading marks the card as seen; that is what the daily new-card budget counts.
  const saved = await saveProgress(userId, cardId, updated, progress?.firstReview ?? new Date());
  return mergeCards([row], [saved])[0];
}
~~~

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/cards-merge.test.ts`
Expected: PASS，3 个用例全过

- [ ] **Step 5: 重写 /api/cards**

~~~ts
// src/app/api/cards/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { ensureSeeded } from '@/lib/server/seed';
import { authOr401 } from '@/lib/server/http';
import { listCards, mergeCards, saveProgress } from '@/lib/server/cards';
import type { Card } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  await ensureSeeded();
  const source = req.nextUrl.searchParams.get('source') ?? undefined;
  return NextResponse.json(await listCards(auth.id, source));
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const card = (await req.json()) as Card;
  const row = await prisma.card.create({
    data: {
      id: card.id,
      surface: card.surface,
      translation: card.translation ?? null,
      phonetic: card.phonetic ?? null,
      audioUrl: card.audioUrl ?? null,
      context: card.context ?? null,
      source: card.source,
      ownerId: auth.id,
    },
  });
  const progress = await saveProgress(auth.id, row.id, card);
  return NextResponse.json(mergeCards([row], [progress])[0]);
}

export async function PUT(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const card = (await req.json()) as Card;
  const row = await prisma.card.findUnique({ where: { id: card.id } });
  if (!row) return NextResponse.json({ error: 'card not found' }, { status: 404 });
  if (row.ownerId !== auth.id) {
    return NextResponse.json({ error: 'Built-in deck cards are read-only.' }, { status: 403 });
  }
  const updated = await prisma.card.update({
    where: { id: card.id },
    data: {
      surface: card.surface,
      translation: card.translation ?? null,
      phonetic: card.phonetic ?? null,
      audioUrl: card.audioUrl ?? null,
      context: card.context ?? null,
      source: card.source,
    },
  });
  const progress = await saveProgress(auth.id, card.id, card);
  return NextResponse.json(mergeCards([updated], [progress])[0]);
}

export async function DELETE(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const row = await prisma.card.findUnique({ where: { id } });
  if (!row) return NextResponse.json({ error: 'card not found' }, { status: 404 });
  if (row.ownerId !== auth.id) {
    return NextResponse.json({ error: 'Built-in deck cards cannot be deleted.' }, { status: 403 });
  }
  await prisma.card.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
~~~

- [ ] **Step 6: 重写 /api/cards/grade**

~~~ts
// src/app/api/cards/grade/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { authOr401 } from '@/lib/server/http';
import { gradeUserCard } from '@/lib/server/cards';
import type { Rating } from '@/lib/srs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATINGS = new Set(['again', 'hard', 'good', 'easy']);

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const body = (await req.json()) as { cardId: string; rating?: Rating; correct?: boolean };
  const rating: Rating | undefined =
    body.rating ?? (typeof body.correct === 'boolean' ? (body.correct ? 'good' : 'again') : undefined);
  if (!body.cardId || !rating || !RATINGS.has(rating)) {
    return NextResponse.json({ error: 'cardId and a valid rating required' }, { status: 400 });
  }
  const card = await gradeUserCard(auth.id, body.cardId, rating);
  if (!card) return NextResponse.json({ error: 'card not found' }, { status: 404 });
  return NextResponse.json(card);
}
~~~

- [ ] **Step 7: 重写 /api/cards/missed**

~~~ts
// src/app/api/cards/missed/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { mergeCards, saveProgress } from '@/lib/server/cards';
import { freshSrs, schedule } from '@/lib/srs';
import { newId, nowIso } from '@/lib/id';
import type { Card } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Upsert a missed word into the caller's own wordbook (lapses++ on repeat). */
export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const entry = (await req.json()) as {
    surface: string;
    translation?: string;
    phonetic?: string;
    context?: string;
  };
  if (!entry.surface?.trim()) {
    return NextResponse.json({ error: 'surface required' }, { status: 400 });
  }

  const key = entry.surface.trim().toLowerCase();
  const own = await prisma.card.findMany({ where: { ownerId: auth.id, source: 'manual' } });
  const progress = await prisma.userCard.findMany({
    where: { userId: auth.id, cardId: { in: own.map((c) => c.id) } },
  });
  const merged = mergeCards(own, progress);
  const existing = merged.find((c) => c.surface.toLowerCase() === key);

  if (existing) {
    const updated = schedule(
      {
        ...existing,
        translation: existing.translation ?? entry.translation,
        phonetic: existing.phonetic ?? entry.phonetic,
        context: existing.context ?? entry.context,
      },
      'again',
    );
    const saved = await saveProgress(auth.id, existing.id, updated);
    const row = own.find((c) => c.id === existing.id)!;
    return NextResponse.json(mergeCards([row], [saved])[0]);
  }

  const card: Card = {
    id: newId('card-'),
    surface: entry.surface.trim(),
    translation: entry.translation,
    phonetic: entry.phonetic,
    context: entry.context,
    source: 'manual',
    srs: { ...freshSrs(), lapses: 1 },
    lastReview: nowIso(),
  };
  const row = await prisma.card.create({
    data: {
      id: card.id,
      surface: card.surface,
      translation: card.translation ?? null,
      phonetic: card.phonetic ?? null,
      audioUrl: null,
      context: card.context ?? null,
      source: 'manual',
      ownerId: auth.id,
    },
  });
  const saved = await saveProgress(auth.id, card.id, card);
  return NextResponse.json(mergeCards([row], [saved])[0]);
}
~~~

- [ ] **Step 8: 重写 /api/wordbook/import**

~~~ts
// src/app/api/wordbook/import/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { freshSrs } from '@/lib/srs';
import { newId } from '@/lib/id';
import type { WordbookEntry } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const entries = (await req.json()) as WordbookEntry[];
  if (!Array.isArray(entries)) return NextResponse.json({ error: 'expected an array' }, { status: 400 });

  const own = await prisma.card.findMany({
    where: { ownerId: auth.id, source: 'manual' },
    select: { surface: true },
  });
  const seen = new Set(own.map((c) => c.surface.toLowerCase()));
  let added = 0;

  for (const entry of entries) {
    if (!entry?.surface?.trim()) continue;
    const key = entry.surface.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const id = newId('card-');
    const srs = freshSrs();
    await prisma.card.create({
      data: {
        id,
        surface: entry.surface.trim(),
        translation: entry.translation ?? null,
        phonetic: entry.phonetic ?? null,
        audioUrl: null,
        context: entry.context ?? null,
        source: 'manual',
        ownerId: auth.id,
      },
    });
    await prisma.userCard.create({
      data: {
        userId: auth.id,
        cardId: id,
        due: new Date(srs.due),
        interval: srs.interval,
        ease: srs.ease,
        reps: srs.reps,
        lapses: srs.lapses,
        lastReview: null,
        firstReview: null,
      },
    });
    added += 1;
  }
  return NextResponse.json({ added });
}
~~~

- [ ] **Step 9: 核对编译与测试**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 16 个文件全过；`src/app/api/cards/route.ts`、`src/app/api/cards/grade/route.ts`、`src/app/api/cards/missed/route.ts`、`src/app/api/wordbook/import/route.ts` 已清零，tsc 错误只剩在 `src/app/api/sessions/route.ts`、`src/app/api/review/today/route.ts`、`src/app/api/transcribe/route.ts` 里，清单没有变长。

- [ ] **Step 10: 提交**

~~~bash
git add src/lib/server/cards.ts tests/cards-merge.test.ts src/app/api/cards src/app/api/wordbook
git commit -m "feat(cards): per-user card visibility and progress"
~~~

---

- [ ] **Step 11: 按评审裁决修订（missed 回填与种子插入路径）**

> 人工裁决（Task 7 评审）：(1) `POST /api/cards/missed` 算出了 translation/phonetic/context 的回填却只写进度，用户补的释义被静默丢弃——在 `saveProgress` 旁把三个字段写回调用者自己的卡。(2) `src/lib/server/seed.ts` 仍把已删除的调度列传给 `prisma.card.createMany`，任何缺种子的安装都会让 `GET /api/cards` 返回 500——把 `seed.ts` 纳入本任务，去掉那六列并补一条回归测试。本 Step 取代 Step 7 的 existing 分支与 `seed.ts` 的 `rows()`。

**11a. missed 回填持久化**

`src/app/api/cards/missed/route.ts` 的 existing 分支改成：

~~~ts
  if (existing) {
    const updated = schedule(
      {
        ...existing,
        translation: existing.translation ?? entry.translation,
        phonetic: existing.phonetic ?? entry.phonetic,
        context: existing.context ?? entry.context,
      },
      'again',
    );
    // saveProgress writes progress only; persist the backfilled content fields on the
    // caller's own card, otherwise the translation the user just supplied is lost.
    // `existing` comes from `own`, which is already filtered to ownerId: auth.id.
    await prisma.card.update({
      where: { id: existing.id },
      data: {
        translation: updated.translation ?? null,
        phonetic: updated.phonetic ?? null,
        context: updated.context ?? null,
      },
    });
    const saved = await saveProgress(auth.id, existing.id, updated);
    const row = await prisma.card.findUniqueOrThrow({ where: { id: existing.id } });
    return NextResponse.json(mergeCards([row], [saved])[0]);
  }
~~~

**11b. seed.ts 只插内容列**

`src/lib/server/seed.ts` 删掉 `import { freshSrs } from '../srs';`（改后不再使用，`noUnusedLocals` 会报错），`rows()` 改成：

~~~ts
function rows(entries: SeedEntry[], source: string) {
  // Content columns only: scheduling lives in UserCard now, and passing the dropped
  // columns to createMany throws at runtime on any install that is missing a word.
  return entries.map((e) => ({
    id: seedCardId(source, e.surface),
    surface: e.surface,
    translation: e.translation,
    phonetic: e.phonetic,
    context: e.context,
    source,
  }));
}
~~~

**11c. 种子插入路径的回归测试**

`tests/seed.test.ts` 保留原有 `seedCardId` 用例，把文件顶部的导入换成下面这段（mock 写法与 `tests/auth-session.test.ts` 一致）：

~~~ts
import { describe, expect, it, vi } from 'vitest';
import { seedCardId } from '../src/lib/id';

const findMany = vi.fn();
const createMany = vi.fn();

vi.mock('../src/lib/server/prisma', () => ({
  prisma: {
    card: {
      findMany: (...args: unknown[]) => findMany(...args),
      createMany: (...args: unknown[]) => createMany(...args),
    },
  },
}));

import { ensureSeeded } from '../src/lib/server/seed';
~~~

并在文件末尾追加：

~~~ts
describe('ensureSeeded', () => {
  it('inserts content columns only, never scheduling columns', async () => {
    findMany.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 0 });
    await ensureSeeded();
    expect(createMany).toHaveBeenCalledTimes(1);
    const arg = createMany.mock.calls[0][0] as { data: Record<string, unknown>[] };
    expect(arg.data.length).toBeGreaterThan(0);
    for (const row of arg.data) {
      expect(row).not.toHaveProperty('due');
      expect(row).not.toHaveProperty('interval');
      expect(row).not.toHaveProperty('ease');
      expect(row).not.toHaveProperty('reps');
      expect(row).not.toHaveProperty('lapses');
      expect(row).not.toHaveProperty('lastReview');
    }
  });
});
~~~

**11d. 核对与提交**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 16 个文件 115 个用例全过；tsc 仍是 6 处 / 3 个文件（`review/today` 3、`sessions` 1、`transcribe` 2），`src/lib/server/seed.ts`、`src/app/api/cards/missed/route.ts` 与 `tests/seed.test.ts` 都是 0 错误。

~~~bash
git add src/app/api/cards/missed/route.ts src/lib/server/seed.ts tests/seed.test.ts
git commit -m "fix(cards): persist the missed-word backfill and seed content columns only"
~~~

---

### Task 8: 会话、答题与复习计数隔离

**Files:**
- Modify: `src/app/api/sessions/route.ts`
- Modify: `src/app/api/sessions/end/route.ts`
- Modify: `src/app/api/attempts/route.ts`
- Modify: `src/app/api/review/today/route.ts`
- Modify: `vitest.config.ts`（评审后追加，见 Step 7）
- Test: `tests/auth-routes.test.ts`（评审后追加，见 Step 7）

**Interfaces:**
- Consumes: Task 3 的 `authOr401`；Task 2 的 `Session.userId`、`UserCard.firstReview`
- Produces: 四个路由全部按用户过滤；越权访问返回 404

- [ ] **Step 1: 重写 /api/sessions**

~~~ts
// src/app/api/sessions/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { fromSession, toSession } from '@/lib/server/mappers';
import type { Session } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.session.findMany({
    where: { userId: auth.id },
    orderBy: { startedAt: 'desc' },
  });
  return NextResponse.json(rows.map(toSession));
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const session = (await req.json()) as Session;
  const row = await prisma.session.create({ data: { ...fromSession(session), userId: auth.id } });
  return NextResponse.json(toSession(row));
}
~~~

- [ ] **Step 2: 重写 /api/sessions/end**

~~~ts
// src/app/api/sessions/end/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toAttempt, toSession } from '@/lib/server/mappers';
import { aggregate } from '@/lib/typing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const { sessionId } = (await req.json()) as { sessionId: string };
  const row = await prisma.session.findFirst({ where: { id: sessionId, userId: auth.id } });
  if (!row) return NextResponse.json({ error: 'session not found' }, { status: 404 });
  const attempts = (await prisma.attempt.findMany({ where: { sessionId } })).map(toAttempt);

  // Speaking and writing log turns, not right/wrong answers, so they carry no
  // accuracy or WPM; reporting 100% would inflate the dashboard averages.
  const unscored = row.type === 'speaking' || row.type === 'writing';

  const stats = unscored
    ? { wpm: undefined, accuracy: undefined, seen: attempts.length, correct: attempts.length }
    : row.type === 'review'
      ? {
          wpm: undefined,
          accuracy:
            attempts.length === 0
              ? 100
              : Math.round((attempts.filter((a) => a.correct).length / attempts.length) * 100),
          seen: attempts.length,
          correct: attempts.filter((a) => a.correct).length,
        }
      : aggregate(attempts);

  const saved = await prisma.session.update({
    where: { id: sessionId },
    data: {
      endedAt: new Date(),
      wpm: stats.wpm ?? null,
      accuracy: stats.accuracy ?? null,
      seen: stats.seen,
      correct: stats.correct,
    },
  });
  return NextResponse.json(toSession(saved));
}
~~~

- [ ] **Step 3: 重写 /api/attempts**

~~~ts
// src/app/api/attempts/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { fromAttempt, toAttempt } from '@/lib/server/mappers';
import type { Attempt } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const sessionId = req.nextUrl.searchParams.get('sessionId');

  const ownSessions = await prisma.session.findMany({
    where: { userId: auth.id },
    select: { id: true },
  });
  const ownIds = ownSessions.map((s) => s.id);
  if (sessionId && !ownIds.includes(sessionId)) {
    return NextResponse.json({ error: 'session not found' }, { status: 404 });
  }

  const rows = await prisma.attempt.findMany({
    where: { sessionId: sessionId ?? { in: ownIds } },
    orderBy: { at: 'asc' },
  });
  return NextResponse.json(rows.map(toAttempt));
}

export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const attempt = (await req.json()) as Attempt;
  const session = await prisma.session.findFirst({
    where: { id: attempt.sessionId, userId: auth.id },
    select: { id: true },
  });
  if (!session) return NextResponse.json({ error: 'session not found' }, { status: 404 });
  const row = await prisma.attempt.create({ data: fromAttempt(attempt) });
  return NextResponse.json(toAttempt(row));
}
~~~

- [ ] **Step 4: 重写 /api/review/today**

~~~ts
// src/app/api/review/today/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Review counters since the client's local midnight, for one user:
 * - reviewedToday: ratings in that user's review sessions on cards first seen before today
 * - newToday: that user's cards that received their first grading today, by any activity
 */
export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const sinceParam = req.nextUrl.searchParams.get('since');
  const since = sinceParam ? new Date(sinceParam) : new Date(new Date().setHours(0, 0, 0, 0));
  if (Number.isNaN(since.getTime())) {
    return NextResponse.json({ error: 'invalid since' }, { status: 400 });
  }

  const sessions = await prisma.session.findMany({
    where: { userId: auth.id, type: 'review' },
    select: { id: true },
  });
  const attempts = sessions.length
    ? await prisma.attempt.findMany({
        where: { sessionId: { in: sessions.map((s) => s.id) }, at: { gte: since } },
        select: { cardId: true },
      })
    : [];

  const cardIds = [...new Set(attempts.map((a) => a.cardId))];
  const progress = cardIds.length
    ? await prisma.userCard.findMany({
        where: { userId: auth.id, cardId: { in: cardIds } },
        select: { cardId: true, firstReview: true },
      })
    : [];
  const firstSeen = new Map(progress.map((p) => [p.cardId, p.firstReview]));
  const reviewedToday = attempts.filter((a) => {
    const first = firstSeen.get(a.cardId);
    return !first || first < since;
  }).length;

  const newToday = await prisma.userCard.count({
    where: { userId: auth.id, firstReview: { gte: since } },
  });

  return NextResponse.json({ reviewedToday, newToday });
}
~~~

- [ ] **Step 5: 核对编译与测试**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 全过；`src/app/api/sessions/route.ts`、`src/app/api/attempts/route.ts`、`src/app/api/review/today/route.ts` 已清零，tsc 错误只剩在 `src/app/api/transcribe/route.ts` 里，清单没有变长。

- [ ] **Step 6: 提交**

~~~bash
git add src/app/api/sessions src/app/api/attempts src/app/api/review
git commit -m "feat(sessions): scope sessions, attempts and review counters to the user"
~~~

---

- [ ] **Step 7: 按评审裁决修订（空 sessionId 与路由级测试）**

> 人工裁决（Task 8 评审）：(1) `GET /api/attempts?sessionId=`（空串）时归属校验被跳过、查询变成 `sessionId: ''`，会返回所有 sessionId 为空的答题记录而不分用户——空串必须和缺省一样退回调用者自己的会话。(2) 本任务新加的鉴权逻辑没有任何提交的测试，根因是 `vitest.config.ts` 没有 `@/` 别名，路由处理器根本导入不了——加上别名，并补一个不碰数据库的路由级测试。本 Step 取代 Step 3 的 GET 查询条件，并新增 `vitest.config.ts` 与 `tests/auth-routes.test.ts`。

**7a. 空 sessionId 走归属校验**

`src/app/api/attempts/route.ts` 的 GET 查询改成（其余不变）：

~~~ts
  const rows = await prisma.attempt.findMany({
    // `||`, not `??`: an empty `?sessionId=` must fall back to the caller's own
    // sessions, otherwise the query matches every attempt stored with ''.
    where: { sessionId: sessionId || { in: ownIds } },
    orderBy: { at: 'asc' },
  });
~~~

**7b. vitest 的 `@/` 别名**

`vitest.config.ts` 改成：

~~~ts
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
  resolve: {
    // Route handlers import through `@/`; without this alias no test can import them.
    alias: { '@': path.resolve(__dirname, 'src') },
  },
});
~~~

**7c. 路由级测试 `tests/auth-routes.test.ts`**

新增一个不访问数据库的路由级测试（mock `@/lib/server/prisma` 与 `@/lib/server/http`，写法与 `tests/auth-session.test.ts` 一致），至少覆盖：

1. 六个入口（`GET`/`POST /api/sessions`、`POST /api/sessions/end`、`GET`/`POST /api/attempts`、`GET /api/review/today`）在 `authOr401` 返回 401 响应时都原样返回 401，并且没有任何 prisma 方法被调用。
2. `POST /api/sessions/end` 指向别人的会话返回 404，且不写库。
3. `GET /api/attempts?sessionId=<别人的会话>` 返回 404。
4. `GET /api/attempts?sessionId=`（空串）不得用 `sessionId: ''` 查询，必须退回调用者自己的会话 id 集合。
5. `POST /api/attempts` 指向别人的会话返回 404，且不写库。
6. `GET /api/sessions` 与 `GET /api/review/today` 的查询条件里带 `userId: <调用者>`。

每条断言都必须能在删掉对应的归属过滤后失败——提交前逐条做一次临时实验（改坏一处、跑测试、确认变红、改回），并在报告里写下实验结果。

**7d. 核对与提交**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: vitest 17 个文件全过（新增 `tests/auth-routes.test.ts`）；tsc 仍是 2 处错误且都在 `src/app/api/transcribe/route.ts`，`vitest.config.ts`、`src/app/api/attempts/route.ts` 与新测试都是 0 错误。

~~~bash
git add src/app/api/attempts/route.ts vitest.config.ts tests/auth-routes.test.ts
git commit -m "fix(sessions): scope an empty sessionId to the caller and add route-level auth tests"
~~~

---

### Task 9: 讲座、音频与转写归属

**Files:**
- Modify: `src/app/api/lectures/route.ts`
- Modify: `src/app/api/audio/[name]/route.ts`
- Modify: `src/app/api/transcribe/route.ts`（只加归属，额度在 Task 10）
- Test: `tests/auth-routes.test.ts`（评审后追加，见 Step 6）

**Interfaces:**
- Consumes: Task 3 的 `authOr401`
- Produces: 讲座按用户过滤；音频文件必须属于当前用户的讲座；转写创建的讲座带 `userId`

- [ ] **Step 1: 重写 /api/lectures**

~~~ts
// src/app/api/lectures/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';
import { toLecture } from '@/lib/server/mappers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

export async function GET(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get('id');
  if (id) {
    const row = await prisma.lecture.findFirst({
      where: { id, userId: auth.id },
      include: { segments: true },
    });
    if (!row) return NextResponse.json({ error: 'lecture not found' }, { status: 404 });
    return NextResponse.json(toLecture(row));
  }
  const rows = await prisma.lecture.findMany({
    where: { userId: auth.id },
    include: { segments: true },
    orderBy: { createdAt: 'desc' },
  });
  return NextResponse.json(rows.map(toLecture));
}

/** Rename a lecture. */
export async function PUT(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const body = (await req.json()) as { id?: string; title?: string };
  if (!body.id || !body.title?.trim()) {
    return NextResponse.json({ error: 'id and title required' }, { status: 400 });
  }
  const exists = await prisma.lecture.findFirst({
    where: { id: body.id, userId: auth.id },
    select: { id: true },
  });
  if (!exists) return NextResponse.json({ error: 'lecture not found' }, { status: 404 });
  const row = await prisma.lecture.update({
    where: { id: body.id },
    data: { title: body.title.trim() },
    include: { segments: true },
  });
  return NextResponse.json(toLecture(row));
}

/** Delete a lecture (segments cascade) and its uploaded audio file, if any. */
export async function DELETE(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const row = await prisma.lecture.findFirst({ where: { id, userId: auth.id } });
  if (!row) return NextResponse.json({ error: 'lecture not found' }, { status: 404 });

  await prisma.lecture.delete({ where: { id } });

  if (row.audioUrl?.startsWith('/api/audio/')) {
    const name = row.audioUrl.slice('/api/audio/'.length);
    if (/^[\w.-]+$/.test(name) && !name.includes('..')) {
      await unlink(path.join(UPLOAD_DIR, name)).catch(() => {});
    }
  }
  return NextResponse.json({ ok: true });
}
~~~

- [ ] **Step 2: 给音频接口加归属校验**

~~~ts
// src/app/api/audio/[name]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/server/prisma';
import { authOr401 } from '@/lib/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads');

export async function GET(req: NextRequest, { params }: { params: { name: string } }) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  // Prevent path traversal: only a bare filename is allowed.
  const name = params.name;
  if (!/^[\w.-]+$/.test(name) || name.includes('..')) {
    return NextResponse.json({ error: 'invalid name' }, { status: 400 });
  }

  // The file must belong to one of this user's lectures.
  const owner = await prisma.lecture.findFirst({
    where: { userId: auth.id, audioUrl: `/api/audio/${name}` },
    select: { id: true },
  });
  if (!owner) return NextResponse.json({ error: 'audio not found' }, { status: 404 });

  try {
    const buffer = await readFile(path.join(UPLOAD_DIR, name));
    const ext = path.extname(name).toLowerCase();
    const mime =
      ext === '.mp3' ? 'audio/mpeg' : ext === '.wav' ? 'audio/wav' : ext === '.webm' ? 'audio/webm' : 'application/octet-stream';
    return new NextResponse(new Uint8Array(buffer), {
      headers: { 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600' },
    });
  } catch {
    return NextResponse.json({ error: 'audio not found' }, { status: 404 });
  }
}
~~~

- [ ] **Step 3: 给转写接口的讲座写入加 userId**

在 `src/app/api/transcribe/route.ts` 里做四处修改：

1. 顶部加 `import { authOr401 } from '@/lib/server/http';`
2. `persistLecture` 签名加参数 `userId: string`，并在 `prisma.lecture.create` 的 `data` 里加 `userId,`
3. `POST` 开头加：

~~~ts
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;
~~~

4. 两处 `persistLecture(...)` 调用都传入 `auth.id`。

- [ ] **Step 4: 核对编译与测试**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: tsc **0 错误**（类型错误清单到此清空）；vitest 全过。

- [ ] **Step 5: 提交**

~~~bash
git add src/app/api/lectures src/app/api/audio src/app/api/transcribe
git commit -m "feat(lectures): scope lectures and audio to the user"
~~~


- [ ] **Step 6: 按评审裁决补访问控制测试**

> 人工裁决（Task 9 评审）：讲座、音频、转写三个路由的访问控制没有任何提交的测试——删掉 `src/app/api/audio/[name]/route.ts` 里的 `userId: auth.id` 过滤（本次最关键的泄露点）后 vitest 依然全绿。往 Task 8 建好的 `tests/auth-routes.test.ts` 里补三组用例，写法与该文件现有用例一致（mock `@/lib/server/prisma` 与 `@/lib/server/http`，不碰数据库）。

至少覆盖：

1. **音频**：`GET /api/audio/<别人的文件名>` 返回 404 且不读文件；路径穿越形式（`..`、`../prisma/dev.db`、`sub/dir.mp3`）返回 400 且不读文件；调用者自己的文件能通过归属查询并进入读取（`node:fs/promises` 的 `readFile` 也要 mock，测试不碰磁盘）。
2. **讲座**：`GET /api/lectures` 的查询条件带 `userId: <调用者>`；按 id 读取、改名、删除别人的讲座都返回 404 且不写库；调用者自己的讲座可读、可改名、可删。
3. **转写**：`persistLecture` 的两条调用路径（JSON 与上传）创建的讲座都带 `userId: <调用者>`。

每条断言都必须能在删掉对应的归属过滤后失败——提交前逐条做临时实验（改坏一处、跑测试、确认变红、改回），并在报告里写下实验结果。

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: tsc 0 错误（Task 9 结束起必须为 0）；vitest 17 个文件全过，用例数增加。

~~~bash
git add tests/auth-routes.test.ts
git commit -m "test(lectures): cover per-user access control for lectures, audio and transcribe"
~~~

---

### Task 10: AI 与转写每日额度

**Files:**
- Create: `src/lib/server/quota.ts`
- Test: `tests/quota.test.ts`
- Modify: `src/app/api/ai/route.ts`
- Modify: `src/app/api/transcribe/route.ts`
- Modify: `src/db/client.ts`（新增 `localDayHeader`）
- Modify: `src/modules/reading/ReadingPage.tsx`、`src/modules/speaking/SpeakingPage.tsx`、`src/modules/writing/WritingPage.tsx`、`src/modules/dictation/DictationPage.tsx`（六个调用点带日期头）
- Modify: `tests/auth-routes.test.ts`（只补 `aiUsage` 替身：它的 Prisma mock 没有这张表，转写路由新增计费后两个归属用例会拿到 500）

**Interfaces:**
- Consumes: Task 2 的 `AiUsage` 表（复合主键 `userId_day_kind`）；Task 3 的 `authOr401`；Task 9 的转写归属
- Produces:
  - `AI_DAILY_LIMIT = 20`、`TRANSCRIBE_DAILY_LIMIT = 5`
  - `type QuotaKind = 'ai' | 'transcribe'`
  - `limitFor(kind: QuotaKind): number`
  - `resolveDay(header: string | null, now?: Date): string`（只接受与服务器 UTC 日期相差 ≤1 天的真实日期，其余回退到 UTC 日期）
  - `evaluateQuota(count: number, limit: number): { allowed: boolean; remaining: number }`
  - `consumeQuota(userId: string, kind: QuotaKind, day: string): Promise<{ allowed: boolean; remaining: number; limit: number }>`
  - 客户端 `localDayHeader(): Record<string, string>`（`src/db/client.ts`）
  - 超额响应：HTTP 429，响应体 `{ error, remaining: 0, limit }`

- [ ] **Step 1: 写失败的测试**

~~~ts
// tests/quota.test.ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.fn();
const upsert = vi.fn();

vi.mock('../src/lib/server/prisma', () => ({
  prisma: {
    aiUsage: {
      findUnique: (...args: unknown[]) => findUnique(...args),
      upsert: (...args: unknown[]) => upsert(...args),
    },
  },
}));

import {
  AI_DAILY_LIMIT,
  TRANSCRIBE_DAILY_LIMIT,
  consumeQuota,
  evaluateQuota,
  limitFor,
  resolveDay,
} from '../src/lib/server/quota';

beforeEach(() => {
  findUnique.mockReset();
  upsert.mockReset();
  upsert.mockResolvedValue({});
});

describe('limits', () => {
  it('uses the agreed daily caps', () => {
    expect(AI_DAILY_LIMIT).toBe(20);
    expect(TRANSCRIBE_DAILY_LIMIT).toBe(5);
    expect(limitFor('ai')).toBe(20);
    expect(limitFor('transcribe')).toBe(5);
  });
});

describe('resolveDay', () => {
  const now = new Date('2026-12-13T23:30:00.000Z');

  it('trusts a real client day within one day of the server day', () => {
    expect(resolveDay('2026-12-13', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-14', now)).toBe('2026-12-14');
    expect(resolveDay('2026-12-12', now)).toBe('2026-12-12');
  });

  it('falls back to the UTC day for a missing, malformed, impossible or out-of-range header', () => {
    expect(resolveDay(null, now)).toBe('2026-12-13');
    expect(resolveDay('13/12/2026', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-13T00:00:00Z', now)).toBe('2026-12-13');
    expect(resolveDay('2026-99-99', now)).toBe('2026-12-13');
    expect(resolveDay('2026-02-30', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-15', now)).toBe('2026-12-13');
    expect(resolveDay('2026-12-01', now)).toBe('2026-12-13');
  });
});

describe('evaluateQuota', () => {
  it('allows while under the limit and reports what is left', () => {
    expect(evaluateQuota(0, 20)).toEqual({ allowed: true, remaining: 20 });
    expect(evaluateQuota(19, 20)).toEqual({ allowed: true, remaining: 1 });
  });

  it('denies at the limit with nothing left', () => {
    expect(evaluateQuota(20, 20)).toEqual({ allowed: false, remaining: 0 });
    expect(evaluateQuota(25, 20)).toEqual({ allowed: false, remaining: 0 });
  });
});

describe('consumeQuota', () => {
  it('counts the first call of the day', async () => {
    findUnique.mockResolvedValue(null);
    const result = await consumeQuota('u1', 'ai', '2026-12-13');
    expect(result).toEqual({ allowed: true, remaining: 19, limit: 20 });
    expect(upsert).toHaveBeenCalledOnce();
  });

  it('counts a call that is still under the limit', async () => {
    findUnique.mockResolvedValue({ count: 18 });
    expect(await consumeQuota('u1', 'ai', '2026-12-13')).toEqual({ allowed: true, remaining: 1, limit: 20 });
  });

  it('refuses and does not write once the limit is reached', async () => {
    findUnique.mockResolvedValue({ count: 20 });
    expect(await consumeQuota('u1', 'ai', '2026-12-13')).toEqual({ allowed: false, remaining: 0, limit: 20 });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('keys the counter by user, day and kind', async () => {
    findUnique.mockResolvedValue(null);
    await consumeQuota('u2', 'transcribe', '2026-12-14');
    expect(findUnique).toHaveBeenCalledWith({
      where: { userId_day_kind: { userId: 'u2', day: '2026-12-14', kind: 'transcribe' } },
    });
  });
});
~~~

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/quota.test.ts`
Expected: FAIL，找不到 `../src/lib/server/quota`

- [ ] **Step 3: 实现 quota.ts**

~~~ts
// src/lib/server/quota.ts
// Daily AI allowance per user. The rules live here; the counter lives in the AiUsage table.
import { prisma } from './prisma';

export const AI_DAILY_LIMIT = 20;
export const TRANSCRIBE_DAILY_LIMIT = 5;

export type QuotaKind = 'ai' | 'transcribe';

export function limitFor(kind: QuotaKind): number {
  return kind === 'transcribe' ? TRANSCRIBE_DAILY_LIMIT : AI_DAILY_LIMIT;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The client sends its local calendar day so the allowance resets at the user's
 * midnight. A forged or stale header would hand out a fresh allowance, so only a
 * real calendar date within one day of the server's UTC day is accepted; anything
 * else falls back to the server day.
 */
export function resolveDay(header: string | null, now: Date = new Date()): string {
  const serverDay = now.toISOString().slice(0, 10);
  if (!header || !DAY_RE.test(header)) return serverDay;

  const clientMidnight = new Date(`${header}T00:00:00.000Z`);
  if (Number.isNaN(clientMidnight.getTime())) return serverDay;
  // Reject dates JavaScript would silently roll over, e.g. 2026-02-30.
  if (clientMidnight.toISOString().slice(0, 10) !== header) return serverDay;

  const serverMidnight = new Date(`${serverDay}T00:00:00.000Z`);
  if (Math.abs(clientMidnight.getTime() - serverMidnight.getTime()) > DAY_MS) return serverDay;
  return header;
}

export function evaluateQuota(count: number, limit: number): { allowed: boolean; remaining: number } {
  if (count >= limit) return { allowed: false, remaining: 0 };
  return { allowed: true, remaining: limit - count };
}

/**
 * Charge one call against the user's daily allowance. The count is written
 * before the expensive call runs, so a failing provider cannot be retried for free.
 * Two requests racing for the last slot can both be charged; SQLite serialises
 * the writes and one extra call is acceptable at this scale.
 */
export async function consumeQuota(
  userId: string,
  kind: QuotaKind,
  day: string,
): Promise<{ allowed: boolean; remaining: number; limit: number }> {
  const limit = limitFor(kind);
  const row = await prisma.aiUsage.findUnique({ where: { userId_day_kind: { userId, day, kind } } });
  const count = row?.count ?? 0;
  const decision = evaluateQuota(count, limit);
  if (!decision.allowed) return { ...decision, limit };

  await prisma.aiUsage.upsert({
    where: { userId_day_kind: { userId, day, kind } },
    update: { count: { increment: 1 } },
    create: { userId, day, kind, count: 1 },
  });
  return { allowed: true, remaining: limit - count - 1, limit };
}
~~~

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run tests/quota.test.ts`
Expected: PASS，9 个用例全过

- [ ] **Step 5: 给 /api/ai 加鉴权与额度**

在 `src/app/api/ai/route.ts` 顶部 import 区加两行：

~~~ts
import { authOr401 } from '@/lib/server/http';
import { consumeQuota, resolveDay } from '@/lib/server/quota';
~~~

把 `POST` 的开头——从 `export async function POST(req: NextRequest) {` 到 `let provider;` 之前——整段替换成（`let provider;` 与它的 `try/catch` 现在包含在这个替换块里，原位置那一段要一并删掉，不要留下重复声明）：

~~~ts
export async function POST(req: NextRequest) {
  const auth = await authOr401(req);
  if (auth instanceof NextResponse) return auth;

  const body = (await req.json()) as {
    action: Action;
    text?: string;
    scenario?: string;
    persona?: string;
    messages?: ChatMessage[];
  };

  // Nothing may cost allowance until the request is known to be well-formed and
  // the provider is configured: a 400 or a 503 must leave the counter untouched.
  const KNOWN_ACTIONS: Action[] = ['reading-annotate', 'speaking-roleplay', 'writing-coach', 'speaking-extract'];
  if (!KNOWN_ACTIONS.includes(body.action)) {
    return NextResponse.json({ error: `unknown action: ${String(body.action)}` }, { status: 400 });
  }
  if ((body.action === 'reading-annotate' || body.action === 'writing-coach') && !body.text?.trim()) {
    return NextResponse.json({ error: 'text required' }, { status: 400 });
  }
  if (body.action === 'speaking-extract' && !body.messages?.length) {
    return NextResponse.json({ error: 'messages required' }, { status: 400 });
  }

  let provider;
  try {
    provider = getProvider();
  } catch (err) {
    return configError(err);
  }

  // Charge last, immediately before the paid call: a provider error must not give
  // the caller a free retry.
  const quota = await consumeQuota(auth.id, 'ai', resolveDay(req.headers.get('x-lingualab-day')));
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: `Daily AI limit reached (${quota.limit} per day). Try again tomorrow.`,
        remaining: 0,
        limit: quota.limit,
      },
      { status: 429 },
    );
  }

~~~

`switch` 及其内部各分支的必填校验、`default` 分支全部保持原样（这些校验现在已在计数之前做过，分支里的重复校验不可达，保留它们只是为了让 diff 最小）。原来位于计费块之后的 `let provider; try { provider = getProvider(); } catch (err) { return configError(err); }` 那一段必须删掉，否则会重复声明同一个变量。

- [ ] **Step 6: 给 /api/transcribe 加额度**

在 `src/app/api/transcribe/route.ts` 顶部 import 区加一行：

~~~ts
import { consumeQuota, resolveDay } from '@/lib/server/quota';
~~~

在 `persistLecture` 函数下方加一个只做计费的辅助函数：

~~~ts
/** Charge one transcription against the daily allowance; null means "go ahead". */
async function chargeTranscribe(req: NextRequest, userId: string): Promise<NextResponse | null> {
  const quota = await consumeQuota(userId, 'transcribe', resolveDay(req.headers.get('x-lingualab-day')));
  if (quota.allowed) return null;
  return NextResponse.json(
    {
      error: `Daily transcription limit reached (${quota.limit} per day). Try again tomorrow.`,
      remaining: 0,
      limit: quota.limit,
    },
    { status: 429 },
  );
}
~~~

然后在两处「便宜的校验之后、真正花钱的调用之前」插入同样的两行：

JSON 分支里，放在 `if (!body.url) return ...` 之后、`const segments = await transcribeYouTube(body.url);` 之前：

~~~ts
      const denied = await chargeTranscribe(req, auth.id);
      if (denied) return denied;
~~~

multipart 分支里，放在 `if (file.size > MAX_UPLOAD_BYTES) { ... }` 之后、`const buffer = Buffer.from(await file.arrayBuffer());` 之前，同样这两行。（两个分支的计费点都已经落在便宜的校验之后，不需要再调整顺序。）

- [ ] **Step 7: 客户端带上本地日期头**

在 `src/db/client.ts` 末尾加：

~~~ts
/** Local calendar day, sent with metered requests so the allowance resets at local midnight. */
export function localDayHeader(): Record<string, string> {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return { 'x-lingualab-day': `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` };
}
~~~

六个调用点，逐个把 `headers` 换成带日期头的版本：

| 文件 | 函数 | 改法 |
| --- | --- | --- |
| `src/modules/reading/ReadingPage.tsx` | `annotate()` | `headers: { 'Content-Type': 'application/json', ...localDayHeader() }` |
| `src/modules/speaking/SpeakingPage.tsx` | `requestReply()` | 同上 |
| `src/modules/speaking/SpeakingPage.tsx` | `endSession()` | 同上 |
| `src/modules/writing/WritingPage.tsx` | `coach()` | 同上 |
| `src/modules/dictation/DictationPage.tsx` | `submitYouTube()` | 同上 |
| `src/modules/dictation/DictationPage.tsx` | `submitFile()` | `fetch('/api/transcribe', { method: 'POST', headers: localDayHeader(), body: form })` |

`submitFile()` 不要写 `Content-Type`：multipart 的 boundary 必须由浏览器生成。

每个文件顶部加导入；如果该文件已经从 `../../db/client` 导入别的函数，就把 `localDayHeader` 并进那一行：

~~~ts
import { localDayHeader } from '../../db/client';
~~~

这六个调用点本来就把响应体里的 `error` 显示给用户（`toast(...)` 或 `setError(...)`），所以 429 的提示不需要额外改动。

- [ ] **Step 8: 核对编译与测试**

Run: `npx tsc --noEmit` 然后 `npx vitest run`
Expected: tsc 0 错误；vitest 18 个文件全过（11 个原有 + `auth`、`auth-session`、`ratelimit`、`claim`、`cards-merge`、`quota`、`auth-routes`）

- [ ] **Step 9: 提交**

~~~bash
git add src/lib/server/quota.ts tests/quota.test.ts tests/auth-routes.test.ts src/app/api/ai src/app/api/transcribe src/db/client.ts src/modules
git commit -m "feat(quota): daily AI and transcription allowance per user"
~~~

- [ ] **Step 10: 评审后修复（人工裁决）**

评审结论：规格合规、Approved，无 Critical/Important。人工裁决现在修两条 Minor：

**10a. `/api/ai` 的计费失败要返回 JSON 500**

现在 `consumeQuota` 在 `try` 之外，计数器写失败（例如 SQLite `database is locked`）会从 `POST` 抛出，Next 返回非 JSON 的 500，前端 `await res.json()` 拿到的是解析错误而不是提示。`/api/transcribe` 没有这个缺口（计费在 `try` 里，错误经 `fail(err)` 变成 JSON 500）。把计费包进自己的 `try/catch`，「先计费、再调用付费接口」的顺序保持不变：

~~~ts
  // Charge last, immediately before the paid call: a provider error must not give
  // the caller a free retry.
  let quota;
  try {
    quota = await consumeQuota(auth.id, 'ai', resolveDay(req.headers.get('x-lingualab-day')));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error: `Daily AI limit reached (${quota.limit} per day). Try again tomorrow.`,
        remaining: 0,
        limit: quota.limit,
      },
      { status: 429 },
    );
  }
~~~

**10b. 用路由级测试钉住「400 与 503 不扣额度」**

在 `tests/auth-routes.test.ts` 里加一个 `/api/ai` 分组。该文件已有 `signIn()`、`makeRequest()`、带 `aiUsage` 的 Prisma 替身和 `prismaMocks` 重置列表；新增 `vi.mock('@/lib/server/provider', …)`（提供 `getProvider`、`extractJson`、`ProviderConfigError`；`ChatMessage` 是类型，运行时不需要），导入 `@/app/api/ai/route`，把两个 `aiUsage` mock 加进 `prismaMocks` 重置列表，并在 `beforeEach` 里给默认值（`findUnique` → `null`、`upsert` → `{}`），保证现有转写用例继续通过。然后断言：

- 未知 action → 400，且 `aiUsage.upsert` 未被调用；
- `reading-annotate` 缺 `text` → 400，且 `upsert` 未被调用；
- `speaking-extract` 缺 `messages` → 400，且 `upsert` 未被调用；
- `getProvider()` 抛 `ProviderConfigError` → 503，且 `upsert` 未被调用；
- 正常请求 → 200，且 `upsert` 被调用一次；
- 计数已到上限 → 429，响应体 `{ error, remaining: 0, limit: 20 }`，且 `upsert` 未被调用。

每条「不扣额度」的断言都要做「改坏—跑—变红—改回」实验：把计费挪到必填校验与 `getProvider()` 之前，逐条确认上面的 400/503 用例变红，再改回。把每次实验的输出写进报告。

Expected: tsc 0 错误；vitest 18 个文件全过。提交：

~~~bash
git add src/app/api/ai/route.ts tests/auth-routes.test.ts
git commit -m "fix(quota): return JSON on counter failure and pin the no-charge ordering"
~~~

---


### Task 11: 前端登录门、退出与缓存清理

**Files:**
- Create: `src/components/AuthForm.tsx`
- Create: `src/components/AuthGate.tsx`
- Modify: `src/db/client.ts`（401 事件、auth 封装、`clearLocalData`）
- Modify: `src/components/Shell.tsx`
- Modify: `src/components/Layout.tsx`
- Modify: `src/lib/i18n.tsx`
- Modify: `src/components/Toast.tsx`（toast 渲染走 `t()`）
- Modify: `src/modules/dictation/DictationPage.tsx`（两处 `{error}` 渲染走 `t()`）
- Modify: `public/sw.js`
- Test: `tests/client-auth.test.ts`（Step 11d 新增，node 级单测，不需要新依赖）

**Interfaces:**
- Consumes: Task 4 的四个认证接口（成功体 `{ id, username }`，错误体 `{ error }`）；Task 10 的 `localDayHeader`（同在 `src/db/client.ts`，互不冲突）
- Produces:
  - `AuthGate({ children: (user: AuthUser) => ReactNode })`：未登录渲染 `AuthForm`，已登录把用户交给 children
  - `AuthForm({ onAuthed: (user: AuthUser) => void | Promise<void> })`
  - `src/db/client.ts`：`AuthUser`、`fetchMe()`、`loginApi(username, password)`、`registerApi(username, password)`、`logoutApi()`、`clearLocalData()`；任何数据接口返回 401 时派发 `lingualab:unauthorized` 事件
  - `Layout` 新增可选 props `username?: string`、`onLogout?: () => void`
  - `public/sw.js`：缓存名 `lingualab-v3`；不缓存也不排队 `/api/auth/*`；收到 `clear-caches` 消息时清空 Cache Storage 与离线写入队列

- [ ] **Step 1: 改 src/db/client.ts（三处）**

第一处，把 `json()` 开头改成会在 401 时派发事件：

~~~ts
async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    // A data route answered 401: the session is gone, so the gate must show the sign-in form.
    if (res.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('lingualab:unauthorized'));
    }
    let message = `Request failed (${res.status})`;
~~~

（`try { ... } catch { ... }` 与 `return (await res.json()) as T;` 保持原样。）

第二处，在文件末尾追加 auth 封装与缓存清理：

~~~ts
// ---- auth ----
export interface AuthUser {
  id: string;
  username: string;
}

/** The signed-in user, or null when there is no live session. */
export async function fetchMe(): Promise<AuthUser | null> {
  const res = await fetch('/api/auth/me', { cache: 'no-store' });
  if (res.status === 401) return null;
  return json<AuthUser>(res);
}

/** Sign-in and registration report their own errors, so they bypass json()'s 401 event. */
async function authPost(url: string, body: unknown): Promise<AuthUser> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  return (await res.json()) as AuthUser;
}

export const loginApi = (username: string, password: string): Promise<AuthUser> =>
  authPost('/api/auth/login', { username, password });

export const registerApi = (username: string, password: string): Promise<AuthUser> =>
  authPost('/api/auth/register', { username, password });

export async function logoutApi(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' });
}

/** Drop every cached response and every queued offline write (used on sign-in and sign-out). */
export async function clearLocalData(): Promise<void> {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // Cache Storage unavailable: nothing to clear.
  }
  try {
    await new Promise<void>((resolve) => {
      const open = indexedDB.open('lingualab-offline', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('writes', { keyPath: 'id', autoIncrement: true });
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('writes', 'readwrite');
        tx.objectStore('writes').clear();
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      };
      open.onerror = () => resolve();
    });
  } catch {
    // No offline queue in this browser.
  }
  navigator.serviceWorker?.controller?.postMessage('clear-caches');
}
~~~

第三处：确认 Task 10 加的 `localDayHeader` 还在文件末尾，三个新增导出与它不重名。

- [ ] **Step 2: 写 AuthForm.tsx**

~~~tsx
'use client';

import { useState, type FormEvent } from 'react';
import { loginApi, registerApi, type AuthUser } from '../db/client';
import { useI18n } from '../lib/i18n';

interface Props {
  onAuthed: (user: AuthUser) => void | Promise<void>;
}

export function AuthForm({ onAuthed }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const user =
        mode === 'login' ? await loginApi(username, password) : await registerApi(username, password);
      await onAuthed(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-zinc-100">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-900/60 p-6"
      >
        <div className="mb-5 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500 font-bold text-zinc-950">
            L
          </span>
          <span className="text-lg font-semibold tracking-tight">LinguaLab</span>
        </div>

        <h1 className="text-sm font-semibold text-zinc-200">
          {mode === 'login' ? t('Sign in') : t('Create an account')}
        </h1>
        <p className="mt-1 text-xs text-zinc-500">{t('Your progress is stored per account.')}</p>

        <label className="mt-4 block text-xs text-zinc-400" htmlFor="auth-username">
          {t('Username')}
        </label>
        <input
          id="auth-username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
        />

        <label className="mt-3 block text-xs text-zinc-400" htmlFor="auth-password">
          {t('Password')}
        </label>
        <input
          id="auth-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
        />

        {error ? (
          <p role="alert" className="mt-3 text-xs text-rose-400">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-50"
        >
          {busy ? t('Working…') : mode === 'login' ? t('Sign in') : t('Create an account')}
        </button>

        <button
          type="button"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError('');
          }}
          className="mt-3 w-full text-center text-xs text-zinc-400 hover:text-emerald-300"
        >
          {mode === 'login' ? t('Need an account? Register') : t('Already registered? Sign in')}
        </button>
      </form>
    </div>
  );
}
~~~

- [ ] **Step 3: 写 AuthGate.tsx**

~~~tsx
'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { clearLocalData, fetchMe, type AuthUser } from '../db/client';
import { AuthForm } from './AuthForm';

interface Props {
  children: (user: AuthUser) => ReactNode;
}

export function AuthGate({ children }: Props) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchMe()
      .then((u) => {
        if (alive) setUser(u);
      })
      .catch(() => {
        if (alive) setUser(null);
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Any data request that comes back 401 means the session died: fall back to the form.
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('lingualab:unauthorized', onUnauthorized);
    return () => window.removeEventListener('lingualab:unauthorized', onUnauthorized);
  }, []);

  async function handleAuthed(next: AuthUser) {
    // Drop anything the previous account left in the caches or the offline queue.
    await clearLocalData();
    setUser(next);
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-500">
        Checking sign-in…
      </div>
    );
  }
  if (!user) return <AuthForm onAuthed={handleAuthed} />;
  return <>{children(user)}</>;
}
~~~

- [ ] **Step 4: 用 AuthGate 包住 Shell**

`src/components/Shell.tsx` 整文件替换成：

~~~tsx
'use client';

import { useState } from 'react';
import { Layout, type TabId } from './Layout';
import { AuthGate } from './AuthGate';
import { ToastHost } from './Toast';
import { ShortcutHelp } from './ShortcutHelp';
import { PwaManager } from './PwaManager';
import { DeckPicker } from '../modules/drill/DeckPicker';
import { DrillPage } from '../modules/drill/DrillPage';
import { WordbookPage } from '../modules/wordbook/WordbookPage';
import { ReviewPage } from '../modules/review/ReviewPage';
import { DictationPage } from '../modules/dictation/DictationPage';
import { ReadingPage } from '../modules/reading/ReadingPage';
import { SpeakingPage } from '../modules/speaking/SpeakingPage';
import { WritingPage } from '../modules/writing/WritingPage';
import { DashboardPage } from '../modules/dashboard/DashboardPage';
import type { CardSource } from '../types';
import { LangProvider } from '../lib/i18n';
import { clearLocalData, logoutApi } from '../db/client';

export function Shell() {
  const [tab, setTab] = useState<TabId>('drill');
  const [deck, setDeck] = useState<CardSource | null>(null);

  async function signOut() {
    await logoutApi().catch(() => {});
    await clearLocalData();
    window.location.reload();
  }

  return (
    <LangProvider>
      <ToastHost />
      <AuthGate>
        {(user) => (
          <>
            <ShortcutHelp />
            <PwaManager />
            <Layout
              tab={tab}
              onTab={(t) => {
                setTab(t);
                setDeck(null);
              }}
              username={user.username}
              onLogout={() => void signOut()}
            >
              {tab === 'drill' ? (
                deck ? (
                  <DrillPage deck={deck} onExit={() => setDeck(null)} />
                ) : (
                  <DeckPicker onPick={setDeck} />
                )
              ) : tab === 'dictation' ? (
                <DictationPage />
              ) : tab === 'reading' ? (
                <ReadingPage />
              ) : tab === 'speaking' ? (
                <SpeakingPage />
              ) : tab === 'writing' ? (
                <WritingPage />
              ) : tab === 'review' ? (
                <ReviewPage />
              ) : tab === 'wordbook' ? (
                <WordbookPage />
              ) : (
                <DashboardPage />
              )}
            </Layout>
          </>
        )}
      </AuthGate>
    </LangProvider>
  );
}
~~~

`LangProvider` 必须在 `AuthGate` 外面，否则登录页拿不到双语上下文。`PwaManager` 放在 `AuthGate` 里面：没登录时不要注册 Service Worker，也不要重放离线队列（重放出去的请求会拿到 401，队列项会被当成「已处理」删掉）。

- [ ] **Step 5: Layout 显示用户名与退出按钮**

`src/components/Layout.tsx` 两处改动。

第一处，`Props` 加上两个可选属性：

~~~tsx
interface Props {
  tab: TabId;
  onTab: (tab: TabId) => void;
  children: ReactNode;
  username?: string;
  onLogout?: () => void;
}

export function Layout({ tab, onTab, children, username, onLogout }: Props) {
~~~

第二处，紧跟在「EN+中 / EN」那个按钮后面（同一个 `<div className="mx-auto flex max-w-6xl ...">` 里）加：

~~~tsx
          {username ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-zinc-400" title="Signed in">
                {username}
              </span>
              <button
                onClick={onLogout}
                className="whitespace-nowrap rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-300"
              >
                {tr('Sign out')}
              </button>
            </div>
          ) : null}
~~~

- [ ] **Step 6: 补双语文案**

在 `src/lib/i18n.tsx` 的 `ZH` 表里、`// Backup` 那一段后面加：

~~~ts
  // Accounts
  'Sign in': '登录',
  'Create an account': '注册账号',
  'Username': '用户名',
  'Password': '密码',
  'Sign out': '退出',
  'Your progress is stored per account.': '学习进度按账号保存。',
  'Need an account? Register': '没有账号？去注册',
  'Already registered? Sign in': '已有账号？去登录',
~~~

再补四条服务端文案（Task 9 与 Task 10 评审留下的待办：删除内置词卡时的 403、额度用尽时的 429 之前只有英文），加在同一个 `// Accounts` 段后面：

~~~ts
  // Server messages shown in toasts
  'Built-in deck cards are read-only.': '内置词卡的卡片是只读的。',
  'Built-in deck cards cannot be deleted.': '内置词卡的卡片不能删除。',
  'Daily AI limit reached (20 per day). Try again tomorrow.': '今天的 AI 额度已用完（每天 20 次），明天再试。',
  'Daily transcription limit reached (5 per day). Try again tomorrow.': '今天的转写额度已用完（每天 5 次），明天再试。',
~~~

`ZH` 按英文原文查表，所以这四条必须与 `src/app/api/cards/route.ts`、`src/app/api/ai/route.ts`、`src/app/api/transcribe/route.ts` 返回的 `error` 字符串逐字一致；后两条带额度数字，改 `AI_DAILY_LIMIT` / `TRANSCRIBE_DAILY_LIMIT` 时要同步改这里。

然后让展示服务端文案的地方走双语：

第一处，`src/components/Toast.tsx`：`ToastHost` 在 `Shell.tsx` 里位于 `LangProvider` 内部，可以直接用 `useI18n()`。注意渲染循环里的变量已经叫 `t`（`items.map((t) => …)`），所以按 `Layout.tsx` 的写法把翻译函数改名成 `tr`，只改渲染消息那一行：

~~~tsx
export function ToastHost() {
  const { t: tr } = useI18n();
  ...
          <span className="flex-1">{tr(t.message)}</span>
~~~

`toast()` 本身保持纯函数、不碰 context；`ZH` 里没有的键会原样回退到英文，所以带动态内容的消息不受影响。Step 3/4 改 `Shell.tsx` 时，`ToastHost` 必须仍然渲染在 `LangProvider` 内部。

第二处，`src/modules/dictation/DictationPage.tsx`：转写表单的错误不走 toast，而是 `setError(...)` 之后直接渲染。两处渲染（`LectureList` 的 `{error}` 与 `TranscribeForm` 的 `{error}`）都改成 `{t(error)}`——这两个组件都已经调用了 `useI18n()`，不需要新增 hook。

- [ ] **Step 7: 升级 Service Worker**

`public/sw.js` 三处改动。

第一处，版本号：

~~~js
const VERSION = 'lingualab-v3';
~~~

第二处，在 `self.addEventListener('message', ...)` 之前加清理函数，并把监听改成同时处理两个消息：

~~~js
/** Sign-out and sign-in: drop every cached response and every queued offline write. */
async function clearEverything() {
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
  try {
    const db = await openQueue();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('writes', 'readwrite');
      tx.objectStore('writes').clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // No queue yet: nothing to clear.
  }
}

self.addEventListener('message', (event) => {
  if (event.data === 'replay-writes') event.waitUntil(replayWrites());
  if (event.data === 'clear-caches') event.waitUntil(clearEverything());
});
~~~

第三处，在 `fetch` 监听里，紧跟 `if (url.pathname.startsWith('/api/')) {` 之后加：

~~~js
    // Auth endpoints are never cached and never queued: a stale 200 would leak a session.
    if (url.pathname.startsWith('/api/auth/')) {
      event.respondWith(fetch(request));
      return;
    }
~~~

- [ ] **Step 8: 核对编译、测试与构建**

Run: `npx tsc --noEmit`、`npx vitest run`、`npm run build`
Expected: tsc 0 错误；vitest 18 个文件全过；build 退出码 0

- [ ] **Step 9: 在副本上做浏览器实测**

启动一个跑在副本上的服务（不要动 `prisma/dev.db`）。必须跑 worktree 的构建产物——Step 8 已经在 worktree 里 `npm run build`；主目录还停在基线提交上，从那里启动跑的是旧代码：

~~~powershell
Copy-Item -LiteralPath '<worktree>\prisma\dev.db' -Destination '<worktree>\prisma\verify.db' -Force
$env:DATABASE_URL='file:./verify.db'; npm --prefix '<worktree>' run start -- -p 3001
~~~

`<worktree>` 是 `D:\Documents\qwen-agent\1m9r7WTN7z\英语学习\lingualab\.worktrees\multi-user-accounts`。三条注意：不要 `Set-Location`（本机策略会拦「先切目录再写」的命令），用绝对路径的 `Copy-Item` 与 `npm --prefix`；`$env:DATABASE_URL` 会盖过 worktree 里 `.env` 的值（Next 不会覆盖已存在的环境变量），所以服务读的是 `prisma/verify.db`；`prisma/dev.db` 在这一步只被读取。

然后在浏览器里打开 `http://localhost:3001/`，逐条确认：

1. 先看到登录表单，没有应用界面。点「没有账号？去注册」，注册 `browser_a`（密码 8 位以上），进入应用，顶栏右侧显示 `browser_a` 与「退出」。
2. 点「退出」：页面刷新后回到登录表单。
3. 在登录页执行下面这段检查缓存与离线队列：

~~~js
(async () => {
  const keys = await caches.keys();
  const urls = [];
  for (const k of keys) {
    const c = await caches.open(k);
    for (const req of await c.keys()) urls.push(req.url);
  }
  const queued = await new Promise((resolve) => {
    const open = indexedDB.open('lingualab-offline', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('writes', { keyPath: 'id', autoIncrement: true });
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('writes', 'readonly');
      const count = tx.objectStore('writes').count();
      count.onsuccess = () => { db.close(); resolve(count.result); };
      count.onerror = () => { db.close(); resolve(-1); };
    };
    open.onerror = () => resolve(-1);
  });
  return { apiCached: urls.filter((u) => u.includes('/api/')), queued };
})()
~~~

Expected: `apiCached` 是空数组，`queued` 是 0。

4. 用 `browser_a` 重新登录成功；故意输错密码时表单显示「Incorrect username or password.」；控制台没有报错。

注册限流是同一 IP 每小时 5 次：这一轮最多注册 2 个账号，要再注册就重启 3001 的服务（内存计数清零）。

- [ ] **Step 10: 提交**

~~~bash
git add src/components/AuthForm.tsx src/components/AuthGate.tsx src/components/Shell.tsx src/components/Layout.tsx src/components/Toast.tsx src/modules/dictation/DictationPage.tsx src/db/client.ts src/lib/i18n.tsx public/sw.js
git commit -m "feat(ui): sign-in gate, sign-out and per-account cache clearing"
~~~

- [ ] **Step 11: 评审后修复（人工裁决）**

评审结论：规格合规、质量 Needs fixes —— 1 条 plan-mandated Important + 11 条 Minor。人工裁决：Important 现在修，并一并修四条 Minor（401 事件覆盖六个直连 fetch、退出与清理失败不静默、新界面三处文案走 `t()`、补 node 级单测）；其余 Minor 记入 ledger，本轮不动。

**11a. 抽出共享的错误提取与 401 通知（Important + Minor 2）**

`src/db/client.ts` 顶部把 `json()` 拆开，并导出一个新的小函数：

~~~ts
/** A data or metered route answered 401: the session is gone, so the gate must show the sign-in form. */
export function notifyUnauthorized(res: Response): void {
  if (res.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lingualab:unauthorized'));
  }
}

/** Turn a failed response into an Error carrying the server's message when it has one. */
async function errorFrom(res: Response): Promise<Error> {
  let message = `Request failed (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    // ignore parse errors
  }
  return new Error(message);
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    notifyUnauthorized(res);
    throw await errorFrom(res);
  }
  return (await res.json()) as T;
}
~~~

`authPost` 的错误分支改成一行 `if (!res.ok) throw await errorFrom(res);`——它仍然不派发 401 事件（密码输错不能把表单弹回去）。行为与现在一致，只是两处不再各写一遍。

离线队列的库名与 store 名收敛成常量，并在注释里写明必须与 `public/sw.js` 的 `openQueue()` 一致：

~~~ts
// Must match openQueue() in public/sw.js.
const OFFLINE_DB = 'lingualab-offline';
const OFFLINE_STORE = 'writes';
~~~

`clearLocalData()` 里用这两个常量。

然后让六个直连 `fetch` 的调用点也派发事件：`src/modules/reading/ReadingPage.tsx`（`annotate`）、`src/modules/speaking/SpeakingPage.tsx`（`requestReply`、`endSession`）、`src/modules/writing/WritingPage.tsx`（`coach`）、`src/modules/dictation/DictationPage.tsx`（`submitYouTube`、`submitFile`）。每个调用点在拿到 `res` 之后、解析响应体之前加一行 `notifyUnauthorized(res);`，并把 `notifyUnauthorized` 并进该文件已有的 `../../db/client` 导入行。这六个调用点仍然按原样把 `body.error` 显示给用户，错误处理不改。

**11b. 退出与清理失败不再静默（Minor 5 + 7）**

`logoutApi()` 现在是 `await fetch(...)`、不看 `res.ok`，所以永远不会失败——先让它在非 2xx 时抛错，否则下面的分支永远走不到：

~~~ts
export async function logoutApi(): Promise<void> {
  const res = await fetch('/api/auth/logout', { method: 'POST' });
  if (!res.ok) throw await errorFrom(res);
}
~~~

`clearLocalData()` 改成 `Promise<boolean>`：缓存清理、离线队列清理、Service Worker 通知三步里任何一步失败都 `console.warn` 并返回 `false`，全部成功才返回 `true`。现在三个 `catch` 与 `open.onerror` / `tx.onerror` 都是静默 `resolve()`，要改成记录失败。

`src/components/Shell.tsx` 的 `signOut()`：登出请求失败时不要清缓存也不要 `reload()`——cookie 还在的用户会带着被清空的缓存重新登回来，按钮看起来毫无反应：

~~~ts
async function signOut() {
  try {
    await logoutApi();
  } catch {
    toast('Could not sign out. Check your connection and try again.');
    return;
  }
  const cleared = await clearLocalData();
  if (!cleared) toast('Signed out, but cached data could not be cleared on this device.');
  window.location.reload();
}
~~~

（`Shell.tsx` 要从 `./Toast` 导入 `toast`。）

`src/components/AuthGate.tsx` 的 `handleAuthed`：清缓存失败时提示但继续登录，不能因为清不掉缓存就把人挡在门外：

~~~ts
async function handleAuthed(next: AuthUser) {
  // Drop anything the previous account left in the caches or the offline queue.
  const cleared = await clearLocalData();
  if (!cleared) toast('Cached data from the previous account could not be cleared on this device.');
  setUser(next);
}
~~~

**11c. 新界面三处文案走 `t()`（Minor 6）**

- `src/components/AuthGate.tsx`：`Checking sign-in…` 改成 `{t('Checking sign-in…')}`（组件里加 `useI18n()`，并导入 `toast`）。
- `src/components/AuthForm.tsx`：`role="alert"` 那段渲染 `{t(error)}`；`setError` 的兜底文案保持 `'Sign-in failed.'`，`t()` 会翻译它。
- `src/lib/i18n.tsx` 的 `ZH` 表 `// Accounts` 段补两条：`'Checking sign-in…': '正在检查登录状态…'`、`'Sign-in failed.': '登录失败。'`。这一轮**不要**给服务端返回的认证错误文案（`Incorrect username or password.` 等）加 ZH——渲染已经过 `t()`，以后加键即可生效。

**11d. 补 node 级单测（Minor 11）**

新建 `tests/client-auth.test.ts`，不需要 jsdom / testing-library，不新增依赖：用 `vi.stubGlobal`（或直接给 `globalThis` 赋值）准备 `window`（带 `dispatchEvent` 间谍）、`CustomEvent`（Node 18 没有全局 `CustomEvent`，测试里补一个最小替身）、`fetch`、`caches`、`indexedDB`、`navigator`。断言：

- `notifyUnauthorized`：401 派发一次 `lingualab:unauthorized`；403、500、200 都不派发；`window` 未定义时静默返回。
- `json()` 路径（用 `fetchCards()` 这类已导出的调用）：401 派发事件并抛出服务端的 `error` 文案；500 不派发事件。
- `loginApi` / `registerApi`：401 **不**派发事件，抛出服务端的 `error` 文案。
- `fetchMe()`：401 返回 `null` 且不派发事件；200 返回用户。
- `logoutApi()`：非 2xx 抛错（11b 的前提）。
- `clearLocalData()`：缓存或 IDB 抛错时返回 `false` 并 `console.warn`；全部成功时返回 `true`。

每条「不派发」的断言都要做「改坏—跑—变红—改回」实验（例如让 `authPost` 也调用 `notifyUnauthorized`），把输出写进报告。

Expected: tsc 0 错误；vitest **19** 个文件全过（新增 `client-auth`）。提交：

~~~bash
git add src/db/client.ts src/components/Shell.tsx src/components/AuthGate.tsx src/components/AuthForm.tsx src/lib/i18n.tsx src/modules/reading/ReadingPage.tsx src/modules/speaking/SpeakingPage.tsx src/modules/writing/WritingPage.tsx src/modules/dictation/DictationPage.tsx tests/client-auth.test.ts
git commit -m "fix(ui): share the error helper, cover 401 on metered calls, surface sign-out and clear failures"
~~~

---


### Task 12: 双账号隔离校验与上线前收尾

**Files:**
- Create: `scripts/verify-isolation.mjs`
- 脚本只读接口、自己在副本里建 fixture，并清理自己创建的音频文件
- Modify（Step 8 的人工裁决收尾）：`src/lib/i18n.tsx`、`src/components/Shell.tsx`

**Interfaces:**
- Consumes: Task 4 的注册接口；Task 5–11 的全部隔离接口；Task 2 的表结构（`Card.ownerId`、`UserCard`、`Session.userId`、`Lecture.userId`、`UserSetting`、`AiUsage`）
- Produces: 逐条 PASS/FAIL 输出；任何一条 FAIL 时退出码为 1

- [ ] **Step 1: 写校验脚本**

~~~js
// scripts/verify-isolation.mjs
// Usage: DATABASE_URL='file:./verify.db' node scripts/verify-isolation.mjs [baseUrl]
// Registers two throwaway accounts on a COPY of the database and asserts that
// neither can see or touch the other's data. Exits non-zero on any failure.
import { PrismaClient } from '@prisma/client';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (process.argv[2] ?? 'http://localhost:3001').replace(/\/$/, '');
const prisma = new PrismaClient();
// Resolved from this file rather than process.cwd(): the server reads process.cwd()/data/uploads,
// and the script may be launched from a different working directory.
const UPLOAD_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'uploads');

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function register(tag) {
  const username = `vfy_${tag}_${Date.now().toString(36)}`;
  const res = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'verify-password-1' }),
  });
  if (!res.ok) throw new Error(`register ${username} failed: ${res.status} ${await res.text()}`);
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  const user = await res.json();
  return { username, cookie, id: user.id };
}

function call(acc, pathname, init = {}) {
  const headers = { ...(init.headers ?? {}), ...(acc ? { Cookie: acc.cookie } : {}) };
  return fetch(`${base}${pathname}`, { ...init, headers });
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// alice is registered first, so on a freshly migrated copy she inherits the legacy rows.
const alice = await register('a');
const bob = await register('b');

const stamp = Date.now().toString(36);
const cardId = `card-vfy-${stamp}`;
const sessionId = `ses-vfy-${stamp}`;
const lectureId = `lec-vfy-${stamp}`;
const audioName = `verify-${stamp}.mp3`;
const settingKey = `verify-key-${stamp}`;
const surface = `verifyword${stamp}`;

const shared = await prisma.card.findFirst({ where: { ownerId: null }, select: { id: true } });
if (!shared) {
  throw new Error('No shared deck card found: run this against a seeded copy of the database.');
}

// ---- fixtures, all owned by alice ----
await prisma.card.create({
  data: { id: cardId, surface, translation: '校验', source: 'manual', ownerId: alice.id },
});
await prisma.userCard.create({
  data: {
    userId: alice.id,
    cardId,
    due: new Date(),
    interval: 3,
    ease: 2.5,
    reps: 2,
    lapses: 1,
    lastReview: new Date(),
    firstReview: new Date(),
  },
});
// Upsert, not create: on a migrated copy the claim already handed alice a progress row
// for every card, including this shared one (scripts/migrate-multiuser.mjs --apply).
await prisma.userCard.upsert({
  where: { userId_cardId: { userId: alice.id, cardId: shared.id } },
  update: {
    due: new Date(),
    interval: 7,
    ease: 2.5,
    reps: 7,
    lapses: 0,
    lastReview: new Date(),
    firstReview: new Date(),
  },
  create: {
    userId: alice.id,
    cardId: shared.id,
    due: new Date(),
    interval: 7,
    ease: 2.5,
    reps: 7,
    lapses: 0,
    lastReview: new Date(),
    firstReview: new Date(),
  },
});
await prisma.session.create({
  data: { id: sessionId, userId: alice.id, type: 'drill', startedAt: new Date(), seen: 0, correct: 0 },
});
await prisma.attempt.create({
  data: {
    id: `att-vfy-${stamp}`,
    sessionId,
    cardId,
    surface,
    typed: 'x',
    correct: false,
    revealed: false,
    skipped: false,
    charAccuracy: 0,
    targetLen: surface.length,
    elapsedMs: 100,
    at: new Date(),
  },
});
await prisma.lecture.create({
  data: {
    id: lectureId,
    userId: alice.id,
    title: `verify lecture ${stamp}`,
    audioUrl: `/api/audio/${audioName}`,
    createdAt: new Date(),
    segments: {
      create: [{ id: `seg-vfy-${stamp}`, order: 0, start: 0, end: 1, text: 'verify segment' }],
    },
  },
});
await prisma.userSetting.create({
  data: { id: `set-vfy-${stamp}`, userId: alice.id, key: settingKey, value: '"alice-only"' },
});
await mkdir(UPLOAD_DIR, { recursive: true });
await writeFile(path.join(UPLOAD_DIR, audioName), Buffer.from('verify'));

// ---- anonymous ----
const anon = await call(null, '/api/cards');
check('anonymous GET /api/cards is rejected', anon.status === 401, `status ${anon.status}`);

// ---- cards ----
const aliceCards = await readJson(await call(alice, '/api/cards'));
const bobCards = await readJson(await call(bob, '/api/cards'));
check('alice sees her own card', Array.isArray(aliceCards) && aliceCards.some((c) => c.id === cardId));
check("bob cannot see alice's card", Array.isArray(bobCards) && !bobCards.some((c) => c.id === cardId));
check('bob still sees the shared decks', Array.isArray(bobCards) && bobCards.length > 0, `${bobCards?.length} cards`);
const aliceShared = aliceCards?.find((c) => c.id === shared.id);
const bobShared = bobCards?.find((c) => c.id === shared.id);
check('alice sees her own progress on a shared card', aliceShared?.srs?.reps === 7, `reps ${aliceShared?.srs?.reps}`);
check('bob sees the shared card as new', bobShared?.srs?.reps === 0, `reps ${bobShared?.srs?.reps}`);

const bobDelete = await call(bob, `/api/cards?id=${cardId}`, { method: 'DELETE' });
check("bob cannot delete alice's card", bobDelete.status === 403, `status ${bobDelete.status}`);
const bobGrade = await call(bob, '/api/cards/grade', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ cardId, rating: 'good' }),
});
check("bob cannot grade alice's card", bobGrade.status === 404, `status ${bobGrade.status}`);

// ---- sessions and attempts ----
const bobSessions = await readJson(await call(bob, '/api/sessions'));
check("bob cannot see alice's session", Array.isArray(bobSessions) && !bobSessions.some((s) => s.id === sessionId));
const bobAttempts = await call(bob, `/api/attempts?sessionId=${sessionId}`);
check("bob cannot read alice's attempts", bobAttempts.status === 404, `status ${bobAttempts.status}`);
const bobEnd = await call(bob, '/api/sessions/end', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ sessionId }),
});
check("bob cannot end alice's session", bobEnd.status === 404, `status ${bobEnd.status}`);
const aliceAttempts = await readJson(await call(alice, `/api/attempts?sessionId=${sessionId}`));
check('alice reads her own attempts', Array.isArray(aliceAttempts) && aliceAttempts.length === 1);

// ---- settings ----
const aliceSettings = await readJson(await call(alice, '/api/settings'));
const bobSettings = await readJson(await call(bob, '/api/settings'));
check('alice sees her own setting', Array.isArray(aliceSettings) && aliceSettings.some((s) => s.key === settingKey));
check("bob cannot see alice's setting", Array.isArray(bobSettings) && !bobSettings.some((s) => s.key === settingKey));

// ---- lectures and audio ----
const bobLectures = await readJson(await call(bob, '/api/lectures'));
check("bob cannot see alice's lecture", Array.isArray(bobLectures) && !bobLectures.some((l) => l.id === lectureId));
const bobLecture = await call(bob, `/api/lectures?id=${lectureId}`);
check("bob cannot open alice's lecture", bobLecture.status === 404, `status ${bobLecture.status}`);
const aliceAudio = await call(alice, `/api/audio/${audioName}`);
const bobAudio = await call(bob, `/api/audio/${audioName}`);
check('alice can stream her own audio', aliceAudio.status === 200, `status ${aliceAudio.status}`);
check("bob cannot stream alice's audio", bobAudio.status === 404, `status ${bobAudio.status}`);

// ---- backup ----
const bobBackup = await (await call(bob, '/api/backup')).text();
check(
  "bob's backup excludes alice's data",
  !bobBackup.includes(cardId) && !bobBackup.includes(sessionId) && !bobBackup.includes(lectureId),
);
const aliceBackup = await (await call(alice, '/api/backup')).text();
check(
  "alice's backup includes her own data",
  aliceBackup.includes(cardId) && aliceBackup.includes(sessionId) && aliceBackup.includes(lectureId),
);

// ---- review counters ----
const since = encodeURIComponent(new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
const bobReview = await readJson(await call(bob, `/api/review/today?since=${since}`));
check("bob's review counters ignore alice's progress", bobReview?.newToday === 0, `newToday ${bobReview?.newToday}`);

// ---- daily quota: exhausted counters must be refused before the provider is called ----
const day = new Date().toISOString().slice(0, 10);
await prisma.aiUsage.upsert({
  where: { userId_day_kind: { userId: bob.id, day, kind: 'ai' } },
  update: { count: 20 },
  create: { userId: bob.id, day, kind: 'ai', count: 20 },
});
const bobAi = await call(bob, '/api/ai', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'reading-annotate', text: 'hello' }),
});
check('AI quota returns 429 at the limit', bobAi.status === 429, `status ${bobAi.status}`);

await prisma.aiUsage.upsert({
  where: { userId_day_kind: { userId: bob.id, day, kind: 'transcribe' } },
  update: { count: 5 },
  create: { userId: bob.id, day, kind: 'transcribe', count: 5 },
});
const bobTranscribe = await call(bob, '/api/transcribe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: 'https://example.com/watch?v=verify' }),
});
check('transcription quota returns 429 at the limit', bobTranscribe.status === 429, `status ${bobTranscribe.status}`);

// ---- cleanup: the audio fixture is the only file this script creates ----
await unlink(path.join(UPLOAD_DIR, audioName)).catch(() => {});
await prisma.$disconnect();
console.log(failures === 0 ? '\nAll isolation checks passed.' : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
~~~

脚本会在副本里留下两个账号和它们的 fixture 行；副本本来就是用来验证的，不需要清理。两条额度断言要求 provider 已配置（`.env` 里有 key）：`/api/ai` 现在先做必填校验与 `getProvider()`，未配置时会返回 503 而不是 429。

- [ ] **Step 2: 在副本上启动服务**

必须跑 worktree 的构建产物（先在 worktree 里 `npm run build`），主目录还停在基线提交上。`Set-Location` 会被本机策略拦，改用 Git Bash 的 `cd`（从 `D:/Documents/qwen-agent/1m9r7WTN7z/英语学习` 起跑）：

~~~bash
cd lingualab/.worktrees/multi-user-accounts
cp prisma/dev.db prisma/verify.db
DATABASE_URL='file:./verify.db' npm run start -- -p 3001
~~~

保持这个终端开着，另开一个终端跑脚本。

- [ ] **Step 3: 运行校验脚本**

~~~bash
cd lingualab/.worktrees/multi-user-accounts
DATABASE_URL='file:./verify.db' node scripts/verify-isolation.mjs http://localhost:3001
~~~

Expected: 23 行全部 PASS，末行 `All isolation checks passed.`，退出码 0。任何一行 FAIL 就停下来修那一层，不要跳过。

注册限流是同一 IP 每小时 5 次，脚本每次运行注册 2 个账号；一小时内第 3 次运行会在注册时拿到 429，重跑前先重启 3001 的服务（内存计数清零）。

- [ ] **Step 4: 浏览器双账号实测**

仍然在 `http://localhost:3001/`（副本）上做：

1. 注册 `browser_a`，进入应用；到 Wordbook 添加一个词 `browseronly`；顶栏显示 `browser_a`。
2. 点「退出」，回到登录表单；执行 Task 11 Step 9 里那段检查，预期 `apiCached: []`、`queued: 0`。
3. 注册 `browser_b`，进入应用；Wordbook 里没有 `browseronly`；Daily Drill 的三个内置词库照常可见（共享词库）。
4. 切到 `browser_a` 重新登录，`browseronly` 还在。
5. 控制台没有报错。

- [ ] **Step 5: 全量回归**

Run: `npx tsc --noEmit`、`npx vitest run`、`npm run build`
Expected: tsc 0 错误；vitest 19 个文件全过（Task 11 Step 11d 新增 `client-auth`）；build 退出码 0

- [ ] **Step 6: 正式库收尾与上线前清单（controller + 人工确认，implementer 不执行）**

人工裁决：implementer 只做副本上的验证（Step 1–5、7、8）。本步骤改正式库与线上进程，必须在人工明确确认后由 controller 执行；implementer 不得执行其中任何一条。

按顺序做，不要跳步：

1. 先给 `scripts/migrate-multiuser.mjs` 的 `prisma.$transaction(async (tx) => { … })` 加上 `{ timeout: 60000, maxWait: 30000 }`——正式库有 1227 张卡与 25 个会话，默认 5 秒事务超时会在正式库上失败。改完在 worktree 里跑一次 `--verify` 确认脚本仍可用。
2. 把 `feat/multi-user-accounts` 合并进 `main`（主目录现在还停在基线 `fe118b1`，直接 `npm run build` 跑的是旧代码）。合并前确认 worktree 工作树干净、`npx tsc --noEmit` 0 错误、vitest 19 个文件全过。
3. 在主目录按 Task 2 的步骤在正式库上跑迁移（`--snapshot` → `--apply` → `--verify`），不要跳过；正式库 `prisma/dev.db` 只在这一步被改一次。
4. 先确认对外入口（内网穿透 / 端口转发 / 反代）此刻是**关闭**的，再继续下一步——第 6 步之前不能让任何外人注册。人工裁决（最终评审 I4）：认领不可逆、没有补救脚本，所以先注册自己的账号、再开放端口。
5. 主目录 `npm run build`，然后 `pm2 restart lingualab`。
6. 立刻在 `http://localhost:3000/` **注册自己的账号**——第一个注册的人会继承全部历史数据。
7. 确认 Dashboard 的会话数、复习队列与迁移前一致，词库仍是 1227 张卡。
8. 对外暴露前设置限流环境变量：若入口会覆盖 `x-forwarded-for`，在 pm2 环境里设 `TRUST_PROXY=1` 并 `pm2 restart lingualab` 确认生效（Task 13 Step 1 已加全局兜底桶，不设也不会完全不限流，但按地址限流更准）。人工裁决（最终评审 C1）。
9. 确认无误后再对外暴露（内网穿透或部署）。
10. 忘记密码只能跑 `node scripts/reset-password.mjs <用户名> <新密码>`。

推送到 GitHub（`Luccamoon/lingualab`，公开）不在本步骤里：需要先由人工执行 `gh auth login`，再单独确认。

- [ ] **Step 7: 提交**

~~~bash
git add scripts/verify-isolation.mjs
git commit -m "test: two-account isolation and quota verification script"
~~~

- [ ] **Step 8: 收尾修复（人工裁决）**

Task 11 修复轮留下两条新 Minor，人工裁决在本任务里一并修掉。

**8a. 三条新 toast 补 ZH 键。** `src/lib/i18n.tsx` 的 `ZH` 表 `// Accounts` 段补：

~~~ts
  'Could not sign out. Check your connection and try again.': '退出失败，请检查网络后重试。',
  'Signed out, but cached data could not be cleared on this device.': '已退出，但本设备上的缓存数据没能清掉。',
  'Cached data from the previous account could not be cleared on this device.': '上一个账号的缓存数据没能清掉。',
~~~

**8b. 退出时清理失败的提示要能真正显示。** `src/components/Shell.tsx` 现在在 `toast(...)` 之后立刻 `window.location.reload()`；`toast()` 只把消息推给监听器、要等下一次 React 提交才渲染，所以这条提示永远画不出来。改成：清理失败时先让提示停留再刷新（例如 `setTimeout(() => window.location.reload(), 4000)`），清理成功时仍然立刻刷新。`clearLocalData` 的 `console.warn` 保留。

Expected: tsc 0 错误；vitest 19 个文件全过；build 退出码 0。如果成本不高，在副本上重跑一次退出流程确认提示可见；否则在报告里写明未复验。提交：

~~~bash
git add src/lib/i18n.tsx src/components/Shell.tsx
git commit -m "fix(ui): translate the sign-out toasts and let the clear-failure notice paint"
~~~

---

### Task 13: 最终评审修复轮（人工裁决后追加）

最终整分支评审（`fe118b1..cf72b4e`）的结论是「With fixes」：1 条 Critical、7 条 Important、12 条 Minor。人工裁决：

- **C1**（默认配置下注册与登录实际不限流）：加全局兜底桶，并把 `TRUST_PROXY` 写进上线前清单。
- **I3**（额度窗口最多可花三天额度）：维持已裁决的 ±1 天窗口，**不改代码**，只在设计文档里写明。
- **I4**（首次认领不可逆）：**不改代码**，改为先注册自己的账号再开放端口（已写进 Task 12 Step 6）。
- 本轮修 **C1 + 全部 7 条 Important**（I3、I4 按上面两条裁决处理）。

本任务只改下面列出的文件，不做任何范围外改动；不跑 pm2，不碰 `prisma/dev.db`，不推送。

**Files**

- Modify: `src/lib/server/ratelimit.ts`、`src/app/api/auth/register/route.ts`、`src/app/api/auth/login/route.ts`（C1、I2）
- Modify: `tests/ratelimit.test.ts`、`tests/auth-routes.test.ts`（C1、I2 的用例）
- Modify: `src/app/api/backup/route.ts`、`tests/backup.test.ts`（I5）
- Modify: `src/app/api/transcribe/route.ts`（I6）
- Modify: `scripts/verify-isolation.mjs`（I7）
- Modify: `scripts/migrate-multiuser.mjs`（I8）

- [ ] **Step 1: 认证端点不再有「完全不限流」的默认配置（C1）**

现状：`clientIp()` 在 `TRUST_PROXY` 未开且 `req.ip` 缺失时返回 `UNKNOWN_IP`；注册路由对 `UNKNOWN_IP` 直接跳过地址桶（`src/app/api/auth/register/route.ts:18`），登录路由同样跳过（`src/app/api/auth/login/route.ts:31`），只剩用户名桶，换个用户名就绕过。Next 14.2 不填 `req.ip`，所以默认部署就是不限流：无限免费账号，每个账号每天 20 次 AI + 5 次转写的付费额度，每次尝试还要跑一次 scrypt。

改法：地址拿不到时改用**全局兜底桶**，阈值放宽到不影响正常使用：

- 注册：`allow('register:global', 20, 60 * 60 * 1000)`，超限返回 429，文案与地址桶一致。
- 登录：`allow('login:global', 200, 15 * 60 * 1000)`，与地址桶、用户名桶一起判断，任一超限返回 429。
- 兜底桶只在 `ip === UNKNOWN_IP` 时参与；地址已知时行为不变。

把 `register/route.ts:15-16` 与 `login/route.ts:26-29` 那两段「跳过地址桶」的注释改成说明兜底桶与代价：单个攻击者仍可打满全局桶，这是接受的成本，替代方案是完全不限流。**不要**改 `clientIp()` 的信任逻辑——`TRUST_PROXY` 关闭时仍然忽略 `x-forwarded-for`。

- [ ] **Step 2: 限流桶不再无限增长（I2）**

`src/lib/server/ratelimit.ts` 的 `buckets` Map 只增不减，键由攻击者控制（`login:user:<任意字符串>`）。导出 `pruneExpired(now: number = Date.now()): number`，清掉所有 `resetAt <= now` 的桶并返回清掉的条数；`allow()` 在写入新桶之前调用它。不要加定时器。

- [ ] **Step 3: 备份导入有上限且批量写入（I5）**

`POST /api/backup` 现在在默认 5 秒事务里跑五段逐行 `create`（`src/app/api/backup/route.ts:84-179`），结构合法但很大的请求体会以不透明的 500 失败。

- `cards`、`sessions`、`attempts`、`settings` 四段改成 `createMany`；`attempts` 先按现有规则过滤掉不属于本次导入会话的行再批量写，`settings` 仍用 `newId('set-')`。
- `lectures` 因为要嵌套写 segments，保持逐条 `create`，但每条的 `segments.create` 改成 `createMany`。
- 事务加 `{ timeout: 60000, maxWait: 30000 }`。
- 进入事务之前加规模上限：`cards > 5000`、`sessions > 5000`、`attempts > 50000`、`lectures > 500`、`settings > 500` 任一成立就返回 400 `{ error: 'Backup is too large to import.' }`。
- 语义不变：仍然只清当前用户自己的行，共享词库与其他用户不受影响，重复主键仍然整体回滚。
- `tests/backup.test.ts` 补两个用例：超限返回 400；多行导入成功。

- [ ] **Step 4: 转写上传先限流再读进内存（I6）**

`src/app/api/transcribe/route.ts:85-100` 只有 `content-length` 存在时才做 25 MB 快速拒绝；chunked 请求会一路走到 `req.formData()` 把整个请求体读进内存。

保留 content-length 快速拒绝；`content-length` 缺失或为 0 时，用 `req.body` 的 `ReadableStream` 逐块读取并累计字节数，超过 `MAX_UPLOAD_BYTES + 1024 * 1024` 立即返回 413 并停止读取；读完后用 `new Response(buffer, { headers: { 'content-type': contentType } }).formData()` 解析出 `file` 与 `title`，其余流程不变。不要改额度计费点（仍在文件大小校验之后）与文件名生成逻辑。

- [ ] **Step 5: 备份导入的隔离也要有断言（I7）**

`scripts/verify-isolation.mjs` 只断言了导出隔离，导入隔离此前只用临时脚本验过一次。

- 在现有备份断言之后，让 bob 用一个**包含 alice 的 cardId、sessionId、lectureId、settingKey** 的 v2 备份体调用 `POST /api/backup`。人工裁决（修复轮）：这条请求不可能返回 200——这些主键已经属于 alice，唯一约束会让整个事务回滚，所以断言的是**导入被拒绝**（当前实现返回 500，语义是「重复主键整体回滚」，与 Step 3 一致）。
- 随后用 prisma 直接核对：alice 的自建卡、会话、讲座、设置行数与导入前完全一致，被复用的 id 仍归 alice，alice 的会话没有多出 attempt，bob 没有拿到 alice 的 setting key，bob 自己的行被回滚恢复。
- 再用 bob 自己的合法备份体导入一次，断言返回 200、行落在 bob 名下且 alice 不受影响——这一条同时在真库上验证 Step 3 的批量写入路径。
- 至少新增 2 条断言（脚本总断言数从 23 变为 ≥25），不要改其他断言。

- [ ] **Step 6: 迁移脚本能跑正式库，且核对到字段（I8）**

- `scripts/migrate-multiuser.mjs` 的 `prisma.$transaction(async (tx) => { … })` 加 `{ timeout: 120000, maxWait: 30000 }`——正式库有 1227 张卡与 25 个会话，默认 5 秒会失败。
- `--verify` 从「只打印条数」升级为「条数 + 关键字段核对」：逐表比较快照与数据库（卡片数、`UserCard` 数、会话/答题/讲座/设置条数，以及每张卡的 surface 与进度 reps/interval），不一致时打印差异并以非零退出码结束。
- 不要在副本以外的库上跑 `--apply`。

- [ ] **Step 7: 全量回归与副本复验**

Run: `npx tsc --noEmit`、`npx vitest run`、`npm run build`

Expected: tsc 0 错误；vitest 全过（文件数与用例数只增不减）；build 退出码 0。再按 Task 12 Step 2/3 在副本上重跑 `scripts/verify-isolation.mjs`（断言数已增加），全部 PASS、退出码 0；`prisma/dev.db` 的 SHA-256 不变。

- [ ] **Step 8: 提交**

~~~bash
git add src/lib/server/ratelimit.ts src/app/api/auth/register/route.ts src/app/api/auth/login/route.ts tests/ratelimit.test.ts tests/auth-routes.test.ts src/app/api/backup/route.ts tests/backup.test.ts src/app/api/transcribe/route.ts scripts/verify-isolation.mjs scripts/migrate-multiuser.mjs
git commit -m "fix: meter unknown-address auth, bound imports and uploads, harden the migration"
~~~

---

## 自检记录

### 1. 需求覆盖

| 设计文档 | 对应任务 |
| --- | --- |
| 3.1 新增表 `User` / `AuthSession` / `AiUsage` | Task 2 |
| 3.2 拆分 `Card` 与 `UserCard` | Task 2（表）、Task 7（读写） |
| 3.3 `Session` / `Lecture` 加 `userId`，设置按用户 | Task 2（表）、Task 5、Task 8、Task 9 |
| 3.4 服务端合并，API 形状不变 | Task 7（`mergeCards` / `listCards`） |
| 4.1 密码与输入规则 | Task 1 |
| 4.2 会话与 Cookie | Task 3 |
| 4.3 四个认证接口与限流 | Task 3（限流）、Task 4（接口） |
| 4.4 命令行重置密码 | Task 4 |
| 5 接口改造表（14 个路由） | Task 5–9，Task 10 补 `/api/ai` 的鉴权 |
| 5.1 备份 v2 | Task 6 |
| 5.2 AI 与转写额度 | Task 10 |
| 6.1 迁移步骤 | Task 2 |
| 6.2 第一个注册账号认领 | Task 3（`claim.ts`）、Task 4（注册时触发） |
| 6.3 回滚 | Task 2（`prisma/dev.db.pre-multiuser.bak`，Step 9 给出回滚命令） |
| 7 前端登录门、退出、清缓存 | Task 11 |
| 8 实施阶段三段 | Task 0–4 / Task 5–9 与 11 / Task 10 与 12 |
| 9 测试与验证 | Task 1、3、7、10（单测），Task 12（脚本与浏览器实测） |
| 10 风险 | Global Constraints 与 Task 12 Step 6 的上线前清单 |

### 2. 占位符扫描

- 全文没有 TBD、TODO、「类似 Task N」、「按需处理」这类占位。
- 每个代码步骤要么给出完整文件，要么给出精确的替换片段与插入位置：Task 3 Step 7、Task 4 Step 3、Task 9 Step 3、Task 10 Step 5/6/7、Task 11 Step 1/5/7。
- 所有命令都是可直接执行的真实命令；写数据库的验证一律指向 `prisma/verify.db` 与端口 3001。

### 3. 类型与命名一致性

- `requireUser` / `userFromToken` / `createSession` / `destroySession` / `SESSION_COOKIE` / `UnauthorizedError` / `AuthUser` 在 Task 3 定义，Task 4、10、11 的用法一致。
- `authOr401(req)` 返回 `AuthUser | NextResponse`，Task 5–10 一律用 `if (auth instanceof NextResponse) return auth;`。
- `AiUsage` 的复合键在 Prisma 里是 `userId_day_kind`（Task 2），Task 10 与校验脚本用的是同一个名字。
- `mergeCards` / `listCards` / `saveProgress` / `gradeUserCard` 在 Task 7 定义；Task 8 的 `review/today` 只读 `UserCard`，不引用未定义的函数。
- `toSetting` / `toSession` / `toAttempt` / `toLecture` 是现有 mappers，Task 2 只扩展 `UserSetting` 与 `UserCard` 的映射。
- 客户端 `localDayHeader()` 与服务端 `resolveDay()` 用同一个 `YYYY-MM-DD` 格式。
- 事件名 `lingualab:unauthorized` 在 `src/db/client.ts` 派发、在 `AuthGate` 监听；消息名 `clear-caches` 在 `clearLocalData()` 发送、在 `public/sw.js` 处理。

### 4. 刻意的偏离

1. 设置表新建 `UserSetting`，而不是给 `Setting` 加 `userId`（原因见 Global Constraints）。
2. 额度在便宜的输入校验之后计数，而不是请求一进来就计数（原因见 Global Constraints）。
3. 设计文档第 2 节列的「不做的事」全部没有实现：没有邮箱验证、没有管理员后台、没有邀请码、没有第三方登录、没有配额配置界面。

### 5. 执行前必须知道

1. 正式库 `prisma/dev.db` 只会在 Task 2 的迁移里被改一次；其余验证都在副本 `prisma/verify.db`（端口 3001）上做。
2. 对外暴露之前必须先在正式库上注册自己的账号，否则历史数据会归第一个注册的陌生人。
3. 没有邮箱，忘记密码只能跑 `node scripts/reset-password.mjs <用户名> <新密码>`。
4. 注册限流是同一 IP 每小时 5 次、登录是每 15 分钟 10 次；连续跑校验脚本第 3 次会拿到 429，重启 3001 的服务即可清零。

