# 让 Codex 或 Claude 帮你开桌

将这段话发给手机上的助手。玩法和人数可以换成「6 人一夜狼」或「20 人经典局」。

> 请读 https://github.com/xiang-bobby-ren/moon-table ，只用我自己的 Vercel Hobby 和 Supabase Free 部署。遇到付费或试用就停。给我在手机上开 9 人经典局的链接。如果你不能代我部署，直接发预填好的 Vercel 安装链接。

## 手机助手只有聊天功能时

1. 直接把下面的**安装链接**作为可点击链接发给房主，保留完整参数。链接已预填公开仓库和 Supabase 产品。房主在手机浏览器登录 Vercel，选择个人 Hobby 账户和自己的 Git 账号（例如 GitHub），授权保存项目副本，确认 Supabase Free（$0）后部署。免费资源名额用尽时可连接房主选定的已有免费项目。若不能免费继续，停在此步。[用 Vercel 安装月下狼桌](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fxiang-bobby-ren%2Fmoon-table&project-name=moon-table&repository-name=moon-table&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22supabase%22%2C%22productSlug%22%3A%22supabase%22%2C%22protocol%22%3A%22storage%22%2C%22allowConnectExistingProduct%22%3Atrue%7D%5D)
2. 部署成功后，房主在手机打开生产网站。首页可直接开默认的 9 人经典桌。若要发指定玩法的开桌链接，只需房主把自己项目的生产网址发回聊天，用下文的格式添加玩法和人数。此时可以报告「网站已上线」。打开链接并点 **开桌并入座** 后才会生成房间号和玩家二维码。
3. 房主分享大厅里的玩家码或房间链接。每个人都用昵称入座，可在自己的手机上切换中文或 English。人齐后，房主和玩家各自点 **阅读规则并准备**，读完本局简介，点 **我已读完，准备好了**。全员确认后，房主点 **开始发牌**，也会收到一张身份牌。

## 选择账户并连接数据库

1. 助手先核对当前可用的 Vercel 团队、Supabase 组织或项目、仓库归属和工具权限。有多个目标且无法判断时，询问一次。优先复用本次部署已经创建的项目和数据库。需要持续从 Git 更新时，使用房主自己的仓库副本。
2. 免费安装使用个人 Vercel Hobby 及 Supabase Free。优先使用 Vercel Marketplace 的 Supabase 集成，把免费数据库绑定到目标项目的 **Production** 环境。官方集成会把 `POSTGRES_URL` 注入 Vercel。创建或绑定前核对实际套餐和价格，若需要付费、升级或开通试用，立即停下并说明原因。[Supabase 的 Vercel 集成](https://supabase.com/docs/guides/integrations/vercel-marketplace) · [Marketplace 定价](https://vercel.com/marketplace/supabase)
3. 已连接的 MCP 工具若支持建项目、绑定数据库和部署，助手直接使用，并让房主在服务商要求时点击授权。Supabase 的项目级连接只能操作所选项目，只读连接也有限制。Vercel MCP 与 CLI 各自登录，工具列表取决于当前客户端和账号权限。[Vercel MCP 工具](https://vercel.com/docs/agent-resources/vercel-mcp/tools) · [Supabase MCP 权限](https://supabase.com/docs/guides/ai-tools/mcp)

**缺少 MCP 操作时**，由助手在仓库根目录使用已登录的 Vercel CLI。用 `vercel link` 选定个人 Hobby 项目。新建数据库时先用帮助命令查询可用套餐，把下面的 `FREE_PLAN_ID` 替换为本次列出的 $0 Free 套餐 ID。无法确认价格时，回到手机安装页面查看。若房主选了已有免费 Marketplace 资源，跳过新建，改用 `vercel integration resource connect RESOURCE_NAME --environment production` 连接对应资源。已绑定成功时直接部署。[Vercel CLI 集成命令](https://vercel.com/docs/cli/integration)

```sh
vercel link
vercel integration add supabase --help
vercel integration add supabase/supabase --billing-plan FREE_PLAN_ID --environment production --no-env-pull
vercel deploy --prod
```

若授权需要改用网页，全新安装可使用上面的安装链接。已有 Vercel 项目在该项目的 **Storage** 页面连接数据库，重试时保留同一个项目和资源。授权完成后继续核验生产部署。[Vercel Deploy Button 的数据库配置](https://vercel.com/docs/deploy-button/source#integration-stores)

如果房主指定了独立创建的 Supabase 项目，且 Marketplace 无法绑定，可在 Vercel 的 Production 环境变量安全输入框填入 `DATABASE_URL`，使用该数据库的 transaction pooler 连接串，然后重新部署。只配置一个目标数据库。连接串留在服务商的密钥输入流程内。[手动托管说明](hosting.md)

## 把开桌链接发到房主手机

等待 Production 部署为 Ready，从项目 Domains 取长期指向生产环境的 HTTPS 地址。在未登录 Vercel 的浏览器中验证能打开游戏，再发出可点击的完整链接。下表的路径应接在**该项目的真实域名**后。

| 房主选择 | 开桌链接路径 |
| --- | --- |
| 9 人经典狼 | `/?new=classic&size=9` |
| 6 人一夜狼 | `/?new=oneNight&size=6` |

按请求填写人数，经典狼支持 6–20 人，一夜狼支持 3–20 人。房主用自己的手机打开链接，确认设置并点 **开桌并入座**，在大厅分享玩家二维码。座位自动保存在该浏览器。发出开桌链接时状态为「网站已上线，待房主点击开桌」。

## 房主要求提前建好房间并交付玩家二维码时

1. 使用仓库自带的 `vercel.json`，Node.js 24 或更高版本。Vercel 构建会运行 `scripts/provision-schema.mjs` 安装并检查数据库结构。等待 Production 部署就绪，从项目 Domains 选取会持续指向当前生产版本的 HTTPS 域名，后续所有邀请沿用它。若刚补上数据库绑定，重新部署使新环境变量生效。
2. 在本地仓库根目录执行下方命令，将示例域名替换为实际生产域名。它会创建一桌，保存房主凭证并生成玩家二维码。可用 `--mode oneNight --size 6` 指定六人一夜狼，或 `--mode classic --size 20` 指定二十人经典局。需要指定交付位置时，使用 `--output` 指向仓库外的私人目录。

   ```sh
   node scripts/provision-room.mjs --url https://YOUR-PRODUCTION-DOMAIN
   ```

3. 在未登录 Vercel 的浏览器会话中打开 `roomUrl`，确认房间号与 `code` 一致。若页面要求访客登录 Vercel，请房主核对该项目生产域名的访问设置。重试建桌命令时沿用原域名和输出目录，避免重复建桌。刻意另开一桌时使用新的空目录。
4. 把 `guestQrFile` 图片、`roomUrl` 和房间号交给玩家。把 `ownerCard` 本地文件通过房主独享的方式交付，房主用自己的手机扫描卡上的二维码，认领建桌时的座位。群聊或投屏仅展示玩家二维码。房主卡含私有座位凭证，应留在房主设备上。

助手只能发链接或只有临时浏览器时，使用上面的手机开桌链接，房主点一下即可在自己的浏览器取得座位。助手如已在房主准备用来玩的持久浏览器中开桌，可以直接从大厅交付玩家邀请。

## 聚会现场的网络

云端版的二维码包含生产 HTTPS 房间地址。连同一个 Wi-Fi 的手机只要能上网，打开浏览器即可入场，移动网络也能加入。若要在没有外网的场地玩，在电脑上运行 `node server.mjs`，让所有手机接入同一个可互访的 Wi-Fi，用电脑显示的局域网地址替换上述命令中的生产域名。此时电脑要在整局期间保持运行，房间数据存在电脑本地。[局域网启动说明](../README.md)
