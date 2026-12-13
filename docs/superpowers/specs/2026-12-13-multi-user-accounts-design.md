# 多用户账号与数据隔离 — 设计文档

日期：2026-12-13
状态：待用户复核
适用范围：LinguaLab（Next.js 14 App Router + Prisma + SQLite）

## 1. 背景与目标

LinguaLab 目前是单用户工具：没有登录，14 个 API 路由不带鉴权，所有人共用同一个数据库。为了让网站可以被多人访问，需要：

1. 注册与登录（用户名 + 密码）。
2. 每个用户的学习数据互相隔离。
3. AI 接口按用户限额，避免有人刷爆 API key。

已确认的决策：

| 决策 | 选择 |
| --- | --- |
| 范围 | 多人注册，数据各自独立 |
| 登录方式 | 用户名 + 密码（无邮箱） |
| 谁可注册 | 任何人，只要知道网址 |
| AI 额度 | AI 文本 20 次/天，听写转写 5 次/天 |
| 认证实现 | 自建，不引入第三方库 |
| 现有数据 | 由第一个注册的账号继承 |

## 2. 不做的事

- 邮箱验证、邮件找回密码（没有邮件服务；提供命令行重置脚本代替）。
- 管理员后台、邀请码、第三方登录（OAuth）。
- 配额的可视化配置界面（额度是代码里的常量）。
- 头像、用户资料页、会话管理界面。

## 3. 数据模型

### 3.1 新增表

```prisma
model User {
  id           String   @id            // newId('user-')
  username     String   @unique        // 注册时统一转小写
  passwordHash String                  // scrypt$盐$哈希；'!disabled' 表示不可登录
  createdAt    DateTime @default(now())

  authSessions AuthSession[]
  progress     UserCard[]
  cards        Card[]
  sessions     Session[]
  lectures     Lecture[]
  settings     Setting[]
  aiUsage      AiUsage[]
}

model AuthSession {
  id        String   @id              // 会话令牌的 SHA-256 十六进制
  userId    String
  expiresAt DateTime
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([expiresAt])
}

model AiUsage {
  userId String
  day    String                        // YYYY-MM-DD，取客户端本地日期
  kind   String                        // 'ai' | 'transcribe'
  count  Int     @default(0)
  user   User    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([userId, day, kind])
}
```

### 3.2 拆分 Card

现在 `Card` 一行同时存词条内容和复习进度。拆成两张表：

```prisma
model Card {                 // 词条内容
  id          String  @id
  surface     String
  translation String?
  phonetic    String?
  audioUrl    String?
  context     String?
  source      String           // awl | cs-term | ielts | manual | paper
  ownerId     String?          // null = 全局种子词库；非空 = 该用户的自建词条
  owner       User?   @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  progress    UserCard[]

  @@index([source])
  @@index([ownerId])
}

model UserCard {             // 每用户进度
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
```

没有 `UserCard` 行的词条对当前用户而言是新卡（`freshSrs()` 初始值）。

### 3.3 其他表加归属

```prisma
model Session {
  // 现有字段不变
  userId String
  user   User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId, startedAt])
  @@index([userId, type])
}

model Lecture {
  // 现有字段不变
  userId String
  user   User @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId, createdAt])
}

model Setting {
  id     String @id                    // newId('set-')
  userId String
  key    String
  value  String
  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([userId, key])
}
```

`Attempt` 不加字段，通过 `sessionId` 归属；读写时必须先校验会话属于当前用户。`Segment` 不变。种子标记 `seeded-v1` 不再需要，改为判断全局 `Card` 是否已有种子词条。

### 3.4 服务端合并

API 继续返回原来的 `Card` 形状（`srs` 嵌套对象），前端类型和组件不变：

1. 查 `Card`：`where: { OR: [{ ownerId: null }, { ownerId: user.id }] }`，可再加 `source` 过滤。
2. 查 `UserCard`：`where: { userId: user.id }`。
3. 合并：有进度行用进度行，没有就用 `freshSrs()`。

## 4. 认证

### 4.1 密码

- `crypto.scrypt(password, salt, 64)`，16 字节随机盐，存储格式 `scrypt$<saltHex>$<hashHex>`。
- 校验用 `crypto.timingSafeEqual`。
- 规则：用户名 `/^[a-z0-9_]{3,20}$/`（注册前转小写），密码至少 8 位。

### 4.2 会话

- 登录成功生成 32 字节随机令牌（base64url），数据库只存它的 SHA-256。
- Cookie：`lingualab_session`，`HttpOnly`、`SameSite=Lax`、`Path=/`、`Max-Age=30 天`；仅当请求是 HTTPS（`x-forwarded-proto: https` 或 URL 协议为 https）时加 `Secure`，否则本机 http 登录会失败。
- `requireUser(req)`：读 cookie → 哈希 → 查 `AuthSession` 且 `expiresAt > now` → 返回 `User`；失败抛 401。
- 过期令牌在登录和注册时顺带清理。

### 4.3 接口

| 方法与路径 | 说明 |
| --- | --- |
| `POST /api/auth/register` | 校验 → 建用户 → 继承遗留数据（见 6.2）→ 建会话 → 写 cookie |
| `POST /api/auth/login` | 校验密码 → 建会话 → 写 cookie；错误信息统一为「用户名或密码错误」 |
| `POST /api/auth/logout` | 删会话行 → 清 cookie |
| `GET /api/auth/me` | 返回 `{ id, username }`，未登录返回 401 |

限流（单实例内存计数，重启清零）：

- 注册：同一 IP 每小时最多 5 次。
- 登录：同一 IP 每 15 分钟最多 10 次失败尝试。

### 4.4 密码重置

没有邮箱，提供命令行脚本：

```bash
node scripts/reset-password.mjs <用户名> <新密码>
```

## 5. 接口改造

所有数据接口先 `requireUser()`，再按 `userId` 过滤。

| 路由 | 改造要点 |
| --- | --- |
| `GET /api/cards` | 只返回全局词条 + 自己的词条，合并自己的进度；保留 `source` 过滤 |
| `POST /api/cards` | 新建词条 `ownerId = user.id`，并建 `UserCard` 初始行 |
| `PUT /api/cards` | 校验 `ownerId` 属于自己；进度写入 `UserCard` |
| `DELETE /api/cards` | 只能删自己的词条；全局词条返回 403 |
| `POST /api/cards/grade` | 读改 `UserCard(userId, cardId)`，不存在则先建；首次评分写 `firstReview` |
| `POST /api/cards/missed` | 在自己的 manual 词条里查重并 `lapses++` |
| `POST /api/wordbook/import` | 同上，只查自己的 manual 词条 |
| `GET/POST /api/sessions` | `userId` 过滤与写入 |
| `POST /api/sessions/end` | 校验会话归属后再聚合 |
| `GET/POST /api/attempts` | 校验 `sessionId` 归属；写入时校验 |
| `GET/PUT/DELETE /api/lectures` | `userId` 过滤；删除时连带清理自己的音频文件 |
| `GET /api/audio/[name]` | 校验存在 `audioUrl` 指向该文件的讲座属于当前用户，否则 404 |
| `POST /api/transcribe` | 归属 + 转写额度 |
| `POST /api/ai` | 归属 + AI 额度 |
| `GET/PUT /api/settings` | `(userId, key)` 读写 |
| `GET /api/review/today` | 只统计当前用户的 review 会话与 `UserCard.firstReview` |
| `GET/POST /api/backup` | 见下 |

### 5.1 备份接口语义变化

- `GET`：只导出当前用户的进度、会话、答题、讲座、设置、自建词条；全局词库不导出。
- `POST`：只在当前用户名下做「先清后写」，**绝不能删除全局词条或其他用户的数据**；导入的自建词条 `ownerId` 设为当前用户。
- 备份格式版本升到 2，导入时拒绝 v1 并给出明确提示。

### 5.2 AI 额度

`src/lib/server/quota.ts` 定义常量 `AI_DAILY_LIMIT = 20`、`TRANSCRIBE_DAILY_LIMIT = 5`。

- 客户端请求带 `x-lingualab-day: YYYY-MM-DD`（本地日期），缺省时用服务端 UTC 日期。
- 每次调用先查 `AiUsage(userId, day, kind)`，`count >= limit` 返回 429 与剩余额度 0；否则 `count + 1`。
- 计数在请求**开始**时加，避免失败请求被无限重试。
- 人工裁决（最终评审 I3）：为了保留「按用户本地午夜重置」，服务端接受与服务器 UTC 日相差 ±1 天内的真实日历日期，因此跨日边界的客户端最多可以花到三个日桶（60 次 AI / 15 次转写）。这是有意接受的代价，不再收紧。

## 6. 迁移

### 6.1 步骤

1. 备份 `prisma/dev.db`。
2. `node scripts/migrate-multiuser.mjs --snapshot`：把现有 `Card` 的进度列、`Session`、`Attempt`、`Lecture`、`Setting` 导出到 `prisma/migration-snapshot.json`。
3. `npx prisma db push`：建新表、删掉 `Card` 上的进度列。
4. `node scripts/migrate-multiuser.mjs --apply`：建占位用户 `legacy-owner`（用户名 `Legacy Owner`，不在注册正则内；密码哈希 `!disabled`），把快照里的进度写成 `UserCard(userId='legacy-owner')`，把会话、讲座、设置挂到它名下，非种子词条（manual/paper）的 `ownerId` 也设为它；种子词条 `ownerId` 保持 null。
5. 核对行数：卡片 1227、`UserCard` 1227、会话与答题条数与快照一致。

### 6.2 认领

第一个成功注册的用户，在同一个事务里：

1. 把 `legacy-owner` 名下的 `UserCard`、`Session`、`Lecture`、`Setting`、自建词条全部改挂到新用户。
2. 断言 `UserCard`、`Card`、`Session`、`Lecture`、`Setting`、`AiUsage`、`AuthSession` 里已经没有任何指向 `legacy-owner` 的行。
3. 删除 `legacy-owner` 用户行。

第 2 步不能省：这些关联都带 `onDelete: Cascade`，如果还有遗漏的引用，删除占位用户会连带删掉真实数据。

**顺序要求**：必须在把网站暴露给外人之前先注册自己的账号，否则第一个注册的可能是别人，你的学习记录会归他。

### 6.3 回滚

恢复 `prisma/dev.db` 备份即可，代码改动可以保留或还原。

## 7. 前端

- 新增 `AuthGate`：挂载时请求 `GET /api/auth/me`，401 则渲染登录/注册表单，成功后渲染应用。
- `Layout` 顶栏右侧显示用户名和「退出」按钮。
- `src/db/client.ts` 遇到 401 时派发 `lingualab:unauthorized` 事件，`AuthGate` 收到后回到登录页。
- 退出登录时：调 `POST /api/auth/logout` → 清空 Cache Storage 与 IndexedDB 离线队列 → 刷新页面。
- `public/sw.js`：版本号升到 `lingualab-v3`；不缓存 `/api/auth/*`；新增 `clear-caches` 消息处理，用于退出登录时清空缓存与离线写入队列，避免下一个人看到上一个人的数据。
- 离线写入队列在退出登录时一并清空。

## 8. 实施阶段

分三段推进，每段结束都能独立验证：

1. **账号与迁移骨架**：新 schema、迁移脚本、认证接口、`requireUser`、注册即认领遗留数据。此时数据接口还没隔离，但已经要求登录。
2. **数据隔离**：14 个路由逐个加归属过滤，备份接口改语义，前端 `AuthGate` 与登出清缓存。
3. **额度与收尾**：AI 与转写配额、隔离校验脚本、浏览器双账号实测。

## 9. 测试与验证

- `tests/auth.test.ts`：哈希与校验往返、错误密码失败、令牌哈希、用户名与密码规则。
- `tests/quota.test.ts`：额度判断纯函数。
- 现有 84 个用例必须全部通过；若有用例直接读写 Prisma，需要补 `userId`。
- `scripts/verify-isolation.mjs`：用两个账号跑一遍接口，断言互相看不到对方的进度、会话、讲座、设置。
- 浏览器实测：注册两个账号，验证数据隔离、退出登录后缓存被清空、AI 额度用尽返回 429。

## 10. 风险

| 风险 | 缓解 |
| --- | --- |
| 迁移写错导致进度丢失 | 先备份 + 快照文件 + 行数核对 |
| 暴露网站后陌生人抢先注册认领数据 | 注册自己的账号之后再对外暴露 |
| 忘记密码无法自助找回 | 命令行重置脚本 |
| 单实例内存限流在重启后清零 | 可接受；公网长期运行时改成数据库计数 |
| SQLite 单文件在多人并发写入时的锁竞争 | 用户量小可接受；后续可切 Turso（已支持） |
