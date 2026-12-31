# can-exam

Cerulean Aviation Network 的**考试中心** —— `exam.ceruleanavi.net`。

入网测试和各席位的理论考试在这里进行。题目从题库里**随机抽取**，每道题的选项顺
序**每次都打乱**，所以两个人同时开考拿到的不是同一张卷子。题目可以带图（航图、
进近板、地面标志），也可以是多选。

Astro SSR + Vue 岛屿 + Tailwind v4，和 can-dev、can-radar 同一套。

## 它做什么，不做什么

**做：** 列出你能考的卷子、把抽好的卷子画出来、收答案、显示成绩；**每个 division
的教员**还能在 `/admin` 里管理自己 division 的题库（增删改题、设抽题数、及格线、
等级门槛）。通过后的升级由该 division 的 active director 配置；SUP/ADM 管全部，
包括全网级的入网测试。

一份卷子归哪个 division，就由那个 division 的教员来写 —— 别的 division 的题库连
看都看不到，因为管理端的题目是带答案的。谁能改什么由 can-api 说了算，这边只负责
把它画出来；规则写在 `CLAUDE.md` 的「谁能改题库」。

**不做：**

- **没有登录。** 会话 cookie 是 can-api 签的、Domain 是父域，浏览器本来就带过
  来了；这个站点只是认得出来。登录入口只有主站一个。
- **没有数据库。** 题库、卷子、成绩全在 can-api 的 MySQL 里。
- **Question results.** The dedicated `/results/<id>` page shows each question’s score, verdict, and the candidate’s selected answers. Submission and history link to it. Older records may have no details.
- **没有答案。** 发下来的卷子是 can-api 去掉答案之后的那一份。判卷也在那边。
- **没有图床凭据。** 题目配图存在 Cloudflare R2 上，读走 `cdn.ceruleanavi.net`。上
  传和永久删除都转发给 can-api，R2 的密钥只在它那边 —— 和这个站点不碰数据库是同
  一条规矩。位置等元数据由 can-api 在上传时去掉。

## 多选题怎么算分

单选题全对才得分。多选题**按比例给分**：

```
这一题的得分 = 选对的个数 / 正确答案总数 − 选错的个数 / 错误选项总数   （最低 0 分）
```

于是「全都勾上」恒等于 0 分，不管一道题有几个正确答案 —— 这正是选这个公式而不是
「每选错一个扣固定分」的原因，后者在「4 个正确 + 1 个错误」的题上全勾能拿 75 分。

两条边界，题库管理页会挡：一道多选题**可以只有一个正确答案**（不然「它是复选框」
本身就泄露了答案个数），但**不能全部正确**（那样扣分项就没了）。

单选题上多勾一个直接判 0 分，不给部分分 —— 给的话，四选一的题里蒙两个的期望收益
比老老实实蒙一个还高。

## 跑起来

```bash
bun install
bun run dev          # http://localhost:4325（4324 是 can-efb 的，它先占的）
```

`.env.example` 复制成 `.env`。本地开发一般只需要改一处：如果主站也在本地跑，把
`CAN_WEB_ORIGIN` 和 `PUBLIC_CAN_WEB_ORIGIN` 都指到 `http://localhost:4321`，否则
「登录」和全网菜单会把你送到线上去。

| 变量                    | 作用                                                              |
| ----------------------- | ----------------------------------------------------------------- |
| `CAN_API_ORIGIN`        | 数据层。题库、发卷、判卷、会话都问它                              |
| `CAN_WEB_ORIGIN`        | 主站。唯一的登录入口（`signInUrl()`）                             |
| `PUBLIC_ORIGIN`         | 本站对外地址，只用来校验写操作的 Origin。**部署里必须设**         |
| `PUBLIC_CAN_WEB_ORIGIN` | 外壳里主站的地址（can-ui `originsFromEnv`），构建时内联。线上不设 |

这个站点**没有**为图片新增任何环境变量。R2 的那五项（`R2_ENDPOINT` / `R2_BUCKET`
/ `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_PUBLIC_BASE`）全在 can-api
的部署里。整组不配是支持的状态：上传按钮会说「这个部署没配图片存储」，其余一切
照常 —— 本地开发不需要一个桶。

门禁：

```bash
bun run lint         # prettier --check + astro check + vue-tsc + bun test
bun run build
bun run check:pages  # can-ui ⌘K 页面表里 exam 的每一条都有路由
```

## 页面

| 地址                  | 是什么                                                        |
| --------------------- | ------------------------------------------------------------- |
| `/`                   | 能考什么 + 我的成绩（飞行员栏）                               |
| `/?scope=controllers` | 管制员栏：席位考试、成绩、等级说明                            |
| `/training`           | 培训资料。公开；`/training/<分部>`、`/training/<分部>/<资料>` |
| `/sit/<slug>`         | 考场。`?token=` 指向一张已经抽好的卷子                        |
| `/admin`              | 题库管理：卷子清单（教员及以上）                              |
| `/admin/<id>`         | 一份卷子的题目（**这一页显示正确答案**）                      |
| `/results/<id>`       | 一份已交卷的逐题得分、判定与所选答案                          |

## 第一次上线

题库在 can-api 那边，所以顺序是：

```bash
# 在 can-api 仓库里
export DATABASE_URL='mysql://…'
bunx prisma db push --schema prisma/schema.prisma   # 四张新表
go run ./cmd/seed-exam                              # 把入网测试灌进题库

# 回到这里：push 到 main，CI 自己部署（不要手工 kubectl apply）
git push origin main
```

跳过 `seed-exam` 站点也起得来，只是一场考试都列不出来 —— 题库是空的。

**加图片和多选之后，can-api 那边多了两步**，都在这个仓库之外：

1. 再 `prisma db push` 一次 —— `examQuestion` 多了 `multiple` 和 `imageUrl`，
   `examOption` 多了 `imageUrl`。**这一步要先于 can-api 部署**，否则它读题的
   SELECT 会撞上不存在的列。
2. 建一个 R2 桶、挂上 `cdn.ceruleanavi.net` 这个自定义域、开一只只对该桶有
   Object Read & Write 的 API 令牌，把那五项配进 can-api。不做这一步的话，站点
   一切正常，只是上传按钮会说图片存储没配。

Docker 构建上下文排除本地 `.env*` 和 `.npmrc`、依赖、生成产物、Git 元数据和商业
`data/navdata`，保留源码（含培训资料）、静态资源、词典、构建脚本、
`Dockerfile`、`.dockerignore` 和 `deploy/`。
构建阶段生成仅含 registry 和字面量 `${GITHUB_TOKEN}` 占位符的干净配置。
包令牌仅通过 `github_token` BuildKit secret 提供；运行镜像不复制 `.npmrc`。
运行时环境变量由部署注入。

`bun run start` 和运行镜像通过 `scripts/start.mjs` 启动 standalone 服务。
滚动更新保留两个可用副本，最多新增一个副本。
Pod 的 preStop 等待 10 秒；收到 SIGTERM 后停止接收新连接，最多用 15 秒排空现有请求。
Pod 终止宽限期为 30 秒；排空超时以非零状态退出。

Each deployment first calls the local `check.yml` in the same run.
Lint, build, and page checks must pass before deployment starts.
Checks use Bun `1.4.5` and only the automatic `GITHUB_TOKEN`; no production secrets are forwarded.
The shared deployment workflow is pinned to `f88d7b04291aa9076f26949fa35bb04a6baa9cc1` and uses Bun `1.4.5`.
Only `KUBECONFIG_B64` and `GHCR_PULL_TOKEN` are explicitly forwarded to deployment.

## 和 can-web 的关系

can-web 的 `/exams/*` 转发到这里，映射见 `CLAUDE.md`。

退出登录：在 `/sit/*`、`/admin*` 去 can-web 首页，其他页面原地刷新。

更深的东西在 `CLAUDE.md`：为什么一张卷子只能交一次、为什么发卷是 POST、为什么这
一侧一次授权判断都不做。
