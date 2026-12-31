# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

CAN 考试中心。第三个卫星站点，和 can-dev、can-radar 同一套：Astro SSR、Vue 岛屿、
Tailwind v4。**没有自己的登录，没有数据库，题库和答案一行都不在这里。** README 是
给人读的那一份。

## 命令

```bash
bun run dev      # :4325（4321 can-web，4322 can-dev，4323 can-radar，4324 can-efb）
bun run lint     # format:check + astro check + vue-tsc + bun test
bun run build && bun run start
bun run check:pages  # ⌘K 页面表里 exam 的每一条都有路由
```

门禁是 `bun run lint`、`bun run build`、`bun run check:pages`，CI 同样三条（`check.yml`）。
测试跟在 lint 后面跑。
`astro check` 看不见 `.vue`，所以 `typecheck` 同时跑 `vue-tsc`——两个都要留着。

真正的逻辑测试在上游：抽题、打乱、判卷都在 can-api 的 `internal/exam`，那边
`go test ./internal/exam/` 是纯逻辑、不需要数据库。这一侧改动想验证正确性时，多
半该去改那边的测试。

## 六条要紧的

**1. 题库、答案、判卷，一样都不在这个仓库里。**

它们在 can-api 的 MySQL（`examPaper` / `examQuestion` / `examOption` /
`examAttemptPaper`）和 `internal/exam` 里。这个站点拿到的卷子是 can-api 抽好、
**去掉答案**之后的那一份 —— 整个前端被翻个底朝天，也翻不出任何一道题的正确选
项。想在页面上「顺便显示一下正确答案」时会发现无处可取，那正是设计。

Submission responses and history may include `questionResults`: question ID, prompt, earned score, and full-credit status.
The dedicated `/results/[id]` page shows correct, partially correct, and incorrect verdicts.
History links to this page. Successful submissions redirect there using `attemptId`.
The page shows only the candidate’s selected option labels and images, never the answer key.
Missing historical selections show an unavailable message; an empty selection shows unanswered.
Older records without question details show an explicit message.

唯一的例外是题库管理页（`/admin/*`），它显示答案，因为它的数据走的是上游
`WithSuper`（教员及以上）后面、再按 division 过滤过的另一组路由。那一侧的类型在 `src/lib/admin.ts`，和考生
侧的 `src/lib/exams.ts` **刻意不共享任何结构** —— 共享一个 `Question` 类型的
话，某天有人在考生页面上写 `q.options[i].isCorrect`，TypeScript 会愉快放行，而
运行时恰好是 undefined，于是没有人发现这行代码写错了。can-api 那边做了同样的切
分（`exambank.go` 对 `superexam.go`）。

**2. 一张卷子只能交一次，这不是防呆，是安全边界。**

分数本身就是一个预言机：攥着同一张卷子反复交、每次只改一个答案，分数的变化就把
正确选项一道道点出来了。随机抽题让这件事**更**好用（卷子终于不变了），所以上游
在交卷的同一个事务里把卷子 consume 掉，第二次交是 409 `already_submitted`。

这一侧要配合的有三处，改 `SitPaper.vue` 时别拆掉：交卷前弹确认框（全站唯一一
个）、成功后立刻锁死按钮、收到 409 当成「已经交过了」而不是错误。

**3. 发卷是 POST，不是 GET。**

发卷会写库（抽一次题、把题号和选项顺序落库）。写成 GET 意味着一次预取、一次爬
虫、一次浏览器的推测加载都能替人抽走一张卷子。`/sit/[slug]` 这个**页面**在没有
`?token=` 时不发卷，是岛屿挂载之后 POST 一次再把 token 补进地址栏。

手上已经有没交的卷子时，上游返回的是**同一张**而不是新抽的。那条规矩在上游，这
一侧只要别绕过去：如果重开一次就换一套题，抽题就变成了重摇 —— 关掉标签页再来一
次，直到题目顺眼为止，而每一张丢掉的卷子都多泄露一片题库。

**3.5 答案永远是一组 id，哪怕是单选题。**

`SitPaper.vue` 里 `answers` 是 `Record<number, number[]>`，单选题存成 `[id]`。两
种形状并存的话，「已答几题」「能不能交卷」「存进 sessionStorage 的是什么」每一处
都要分两种情况写，而分叉的那两支迟早会走散。

上游两种都收（`parseAnswer` 同时认数字和数组），那不是为了照顾老客户端 —— 是因
为 can-api 和这个站点各自部署，滚动更新的那几分钟里必有一侧是旧的，而**交卷是这
个站点上唯一不能重试的动作**。

**4. 刷新安全，但答案存在 sessionStorage 里。**

卷子按 token 从上游重新取，题目和选项顺序都是发卷时记下来的那一份。但**已选的
答案不在上游** —— 那只在浏览器里。`SitPaper.vue` 把它存进 sessionStorage（键带
token），一次误触 F5 不该让人重答二十道题。隐私模式下 sessionStorage 会抛，所以
每一处读写都包着 try。

**5. `checkOrigin` 关着，Origin 检查在 `src/server/guard.ts`。**

Astro 在 SSR 下默认从 `Host` 头推出本站 origin 再和浏览器的 `Origin` 比对；这个
站跑在 TLS 终止的反代后面，推出来的是 `http://`、浏览器发的是 `https://`，永远
对不上，**每一个 POST 都是 403**。can-web 从一开始就关了，can-dev 和 can-radar
都是踩了才关的。

关掉不等于不检查：检查换到 `guard.ts`，比对**显式配置**的 `PUBLIC_ORIGIN`，那个
值不是从请求头推的，反代动不了它。**部署里 `PUBLIC_ORIGIN` 不能省** —— 省掉它
交卷会稳定地 403，而那是这个站点最不能坏的一个动作。

Unsafe requests require `Origin` to equal `PUBLIC_ORIGIN`.
Missing, `null`, and foreign origins return 403 before a sitting is issued, consumed, or forwarded.
GET, HEAD, and OPTIONS do not require Origin.

**6. 跨站地址不写相对路径。**

外壳是 can-ui 的 `CanFrame`（`src/components/Frame.vue`）。登录地址由
`src/server/config.ts` 的 `signInUrl()` 拼，其他站的地址来自 `originsFromEnv`
（开发机设 `PUBLIC_CAN_WEB_ORIGIN`）。写 `href="/roster"` 会打在考试中心自己的
域名上然后 404。

## 多选题：判分规则在上游，这一侧只画界面

`SittingQuestion.multiple` 是 can-api 发下来的，**不是这边从「有几个正确答案」推
的** —— 推不出来，考生那份卷子上根本没有 `isCorrect`。它只说「这题要选一组」，
不说要选几个：上游允许一道多选题只有一个正确答案，那正是防止考生数复选框个数的
手段。

判分公式在 `can-api/internal/exam` 的 `award()`：

```
右/正确总数 − 错/错误总数，最低 0
```

这一侧要配合的只有两件事。**单选题严格只留一个勾** —— 上游对单选题多选是直接判
0 分（给部分分的话，四选一里蒙两个比蒙一个期望更高），所以界面不该让人踩一个自
己都不知道踩了的坑。**成绩里的 `score` 可能带小数**（11.5），因为一道题可以只得
半分；写成整数的「答对几题」就会出现 10 题对上 77% 这种自相矛盾的一对数字。

## 图片：字节走转发，密钥在上游

题目和选项都能挂图，存的是 `cdn.ceruleanavi.net` 上的**公开 URL**，字节在 Cloudflare
R2 里。三件事值得先知道：

**这个站点没有 R2 凭据。** `/api/v1/admin/images` 只是把 body 原样转给
can-api 的 `/api/v1/super/exam/images`，谁能传、什么算图片、多大算太大全在那边
判，位置等元数据也在那边去掉。这边先挡一次 4MB 只是为了不让一个 200MB 的请求完
整流进这个进程的内存 —— **不是**校验，上游那一次才算数。

**上传和保存是两步。** 选完文件当场就传，拿回地址填进草稿；点保存才写进题里。于
是传了不保存、或者传了又移除，桶里会留一个没人引的对象。这是有意选的一头：另一
头要把 File 攥到保存时再传，而那意味着保存变成两段式，中间失败就是一个存了一半
的表单。

**「移除」和「永久删除」是两件事。** 移除只把图从题上拿掉，对象留着。永久删除走
`DELETE /api/v1/admin/images?key=…`，只转发 `key`。上游不删还有题或选项在用的图
（409 `image_in_use`），所以编辑器分两种情况，规则在 `src/lib/imageDeletion.ts`：

- 没存进题里的图：确认后当场删，成功了才从草稿里拿掉。
- 存在题上的图：先从草稿里拿掉并排队，题保存成功后才删。取消编辑就不删。

保存成功但图没删掉时，页面说「题目已保存，但图片没有删除」并给重试，不算保存失
败。没等到 can-api 的答复时只说「无法确认」，重复删除是安全的。以往的成绩记录里
可能还引着删掉的图，文字仍在。

题上引着已经永久删除的图时，上游拒绝保存、复制和启用（409 `image_deleted`）。编
辑器留着草稿，让人移除或重新上传。

配图的 `alt` 有一条规矩：**题干的图 alt 写「第 N 题的配图」，不写图里有什么** ——
图里有什么正是题目在问的东西，替读屏软件说出来等于把题做了。选项的图 alt 就是选
项文字，因为图是那句话的图示；上游要求有图的选项必须有文字，正是为了这里有话可
写。

## 和上游的接口

浏览器**从不**直接和 api.ceruleanavi.net 说话。所有调用走本站 `/api/v1/*` 下的转
发，在服务端带着 cookie 发出（`src/server/upstream.ts` 是唯一一条路）。于是不需
要 CORS —— exam.ceruleanavi.net 不在 can-api 的 `ALLOWED_ORIGINS` 里，也不需要在。

| 本站                                               | can-api                                     |
| -------------------------------------------------- | ------------------------------------------- |
| `GET /api/v1/papers`                               | `GET /api/v1/pilot/exam/papers`             |
| `GET /api/v1/history`                              | `GET /api/v1/pilot/exam`                    |
| `POST /api/v1/sit/{slug}`                          | `POST /api/v1/pilot/exam/papers/{slug}/sit` |
| `GET·POST /api/v1/sittings/{token}`                | `…/pilot/exam/sittings/{token}`             |
| `/api/v1/admin/**`                                 | `/api/v1/super/exam/**`（WithSuper）        |
| `POST·DELETE /api/v1/admin/images`                 | `POST·DELETE /api/v1/super/exam/images`     |
| `GET /api/v1/session`、`POST /api/v1/auth/signout` | `…/auth/session`、`…/auth/signout`          |
| `/api/v1/notifications/**`（通知铃）               | `/api/v1/notifications/**`                  |
| `GET /health`（外部监控，不缓存、不鉴权）          | `GET /health`（10 秒缓存，失败 503）        |

**这一侧一次授权判断都不做。** 不看 rating、不看会话内容，只把 cookie 转过去、
把状态码抄回来。两处各判一次的话，两处会慢慢长得不一样，而更宽松的那一处就是实
际生效的那一处。`lib/member.ts` 的 `canManageBank()` 只决定**画不画**管理入口。

## 谁能改题库

**教员及以上，按 division 分权。** 一开始是 SUP/ADM 独占 —— 对一张决定谁能拿到
什么等级的表来说那是对的默认值，代价是全网每个 division 的理论题都要那两个人来
写。

上游一份卷子要同时过两道门（细节在 can-api 的 `internal/exam/authority.go`）：

- **Division。** `examPaper.region` 用的是 `division.region` 那套编码。active
  `instructor` 行能改该 division 不带 `promoteTo` 的卷子；active `director` 行
  还能改带 `promoteTo` 的。两种行都要 rating ≥ 8 才进得来（路由上的
  `WithSuper`）。**0 是「全网」不是「没填」** —— 入网测试在 0 上，只有 SUP/ADM
  能碰。
- **等级。** 一份卷子不能被「它可能提升到其自身等级或更高」的人**管理** —— 注意
  是管理，不只是「不能把 promoteTo 设成那个值」。能改一份授予 I3 的卷子的**题
  目**，就能把它改简单然后自己去考；只卡 promoteTo 那个字段的话，这扇门还开着，
  而那正是有人会走的那扇。谁都不能授予 SUP/ADM，ADM 自己也不行。

两个后果这一侧要配合：

**读和写卡得一样死。** 管理端的题目带 `isCorrect`，所以「能看」和「能改」在这里
是同一个权限；给别的 division 一个只读视图，只是慢一点地泄题。

**下拉里的选项不是这边算的。** 卷子清单的响应里带着 `authority`（能管哪些
division、哪些 division 能配置提升、最高能授予到哪一级），`BankPapers.vue` 拿它画
region 和 promoteTo 两个下拉。提升只对 `promotionRegions` 中的 division 开放；缺少
这个字段的旧响应按空数组处理。自己算的话，一个 I1 和一个 ADM 会看到同一份选项，
然后其中一个人保存时撞 403。

SUP/ADM 新建卷子时必须明确选择分部（包括「全网」），不预选。教员新建时仍默认
选中第一个可管理的分部；编辑时保留原分部。

`lib/member.ts` 的 `MIN_ADMIN_RATING` 是 can-ui 的 `RATING_INSTRUCTOR`（8，I1），它只决定导航上画不画那个链接。
上游对清单答 403 时，题库页在原地址渲染 can-ui 的 `NoAccess`，HTTP 403；`lib/access.ts`
只按 rating 挑说明文字，不决定放不放行。没登录的考场和题库页 302 到主站 `/signin?callbackUrl=`。

## 卷子的升级

一份卷子可以设 `promoteTo`：通过之后把成员的 rating 提到那个值。提升受卷子的等级
门槛约束（上游的提升语句带 `AND rating IN (…)`），所以一个后来被教员提上去的人，
不会被他上个月考的卷子按回观察员。设置提升时必须列出至少一个已知、低于提升目标的
来源等级；不提升的卷子仍然可以留空，表示任何等级都能考。

## 上线顺序

题库在 can-api 那边，所以第一次部署有两步在这个仓库之外：

1. can-api：`prisma db push`（四张新表；后来又加了 `examQuestion.multiple`、
   `examQuestion.imageUrl`、`examOption.imageUrl` 三列 —— **必须先于 can-api 部
   署**，否则它读题的 SELECT 会撞上不存在的列）
2. can-api：`go run ./cmd/seed-exam`（把硬编码那份入网测试灌进题库，落在
   `examPaper` id = 1 —— `exam.examId` 里已有的历史记录全都写着 1）
3. can-api：建 R2 桶、挂 `cdn.ceruleanavi.net`、配那五项 `R2_*`。**可以跳过** ——
   跳过就是「这个部署不支持上传图片」，上传按钮会这么说，其余一切照常
4. 才轮到这个仓库的 `deploy/k8s.yaml`

跳过第 2 步站点起得来，但一场考试都列不出来。那不是故障，是题库真的空着。

## 页面、外壳、标题

- 导航（`src/lib/nav.ts`）：考试 `/`、培训资料 `/training`；题库 `/admin` 对 rating ≥ 8 才画。
- 布局：`/admin` 用 `tool`，其余用 `content`。
- 页面满宽：不写 `max-w-*` 页面容器；`content` 页的区块用 `.page-gutter`，`tool` 页由外壳给边距。
- `/404` 用 can-ui 的 `NotFound`。
- 标题 `<页面> · <siteLabel 站名>`，在 `src/lib/pageTitle.ts`。根页只显示站名。
- 退出（`src/lib/signOutTarget.ts`）：从 `/sit/*`、`/admin`、`/admin/*` 退出去 can-web `/`，其余页面原地刷新。
- `theme-color` 两条 meta：浅色 `#ffffff`，深色 `#0b0f14`。
- 考试中心分栏用 `?scope=`（`src/lib/examCentre.ts`）：`/` 是飞行员栏，`/?scope=controllers` 是管制员栏。服务端读取。
- 成绩记录按所属卷子分栏。`examId` 0 是旧的入网测试，对应卷子 1。找不到卷子的记录归飞行员栏。
- 管制员栏有「管制员等级如何取得」卡片。
- `region` 原因显示文字并链到 can-controller `/`。考场（`SitPaper.vue`）发卷、交卷报该错误时同样处理。

## 培训资料

- 正文在 `src/content/training/<分部>/*.mdx`，索引在 `src/lib/training.ts`。
- 页面：`/training`、`/training/<分部>`、`/training/<分部>/<资料>`。公开；会话只用于顶栏。
- `src/lib/atcRules.ts` 是 can-controller 同名索引的副本。
- MDX 由 `@astrojs/mdx` 和 `rehypeScrollableTables` 渲染。正文样式来自 `@tailwindcss/typography`（`globals.css` 加载）。
- `@astrojs/markdown-remark` 固定 7.3.1，保持只有一份。

## 和 can-web 的关系

can-web 的 `/exams/*` 转发到这里：

| can-web                                        | 这里                      |
| ---------------------------------------------- | ------------------------- |
| `/exams`、`/exams/pilots`、`/exams/pilots/new` | `/`                       |
| `/exams/controllers`                           | `/?scope=controllers`     |
| `/exams/training`                              | `/training`               |
| `/exams/training/<分部>`                       | `/training/<分部>`        |
| `/exams/training/<分部>/<资料>`                | `/training/<分部>/<资料>` |
| `/exams/divisions`                             | can-controller `/`        |
| 其他 `/exams/*`                                | `/`（302）                |
