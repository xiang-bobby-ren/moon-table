# 让 Codex 或 Claude 帮你开桌

在连接了自己账户的 Codex 或 Claude 中发送下面这段话。助手会读取仓库说明，按可用工具部署。默认是 9 人经典局，也可以指定「6 人一夜狼」或「20 人经典局」。

> 请读取 https://github.com/xiang-bobby-ren/moon-table 的部署说明，把它部署到我自己的 Vercel 和 Supabase。请用免费方案，遇到服务商授权时让我确认。上线后开一桌 9 人经典局，给我玩家入场二维码，并把房主卡单独交给我。

## 选择账户并连接数据库

1. 助手先核对当前可用的 Vercel 团队、Supabase 组织或项目、仓库归属和工具权限。有多个目标且无法判断时，询问一次。优先复用本次部署已经创建的项目和数据库。需要持续从 Git 更新时，使用房主自己的仓库副本。
2. 优先使用 Vercel Marketplace 的 Supabase 集成，把数据库绑定到目标项目的 **Production** 环境。官方集成会把 `POSTGRES_URL` 注入 Vercel，数据库密码由服务商交接。新建资源前查看实际方案和价格，免费额度不可用且会产生费用时，让房主决定。[Supabase 的 Vercel 集成](https://supabase.com/docs/guides/integrations/vercel-marketplace)
3. 已连接的 MCP 工具若支持建项目、绑定数据库和部署，助手直接使用，并让房主在服务商要求时点击授权。Supabase 的项目级连接只能操作所选项目，只读连接也有限制。Vercel MCP 与 CLI 各自登录，工具列表取决于当前客户端和账号权限。[Vercel MCP 工具](https://vercel.com/docs/agent-resources/vercel-mcp/tools) · [Supabase MCP 权限](https://supabase.com/docs/guides/ai-tools/mcp)

**缺少 MCP 操作时**，优先由助手使用已登录的 Vercel CLI。在仓库根目录用 `vercel link` 选择本次项目。第二行会新建 Supabase 资源。若房主选了已有 Marketplace 资源，将第二行换成 `vercel integration resource connect RESOURCE_NAME --environment production`，把 `RESOURCE_NAME` 替换为对应名称。已绑定成功时直接部署。[Vercel CLI 集成命令](https://vercel.com/docs/cli/integration)

```sh
vercel link
vercel integration add supabase/supabase --environment production --no-env-pull
vercel deploy --prod
```

若工具权限或服务商授权需要改用网页，全新安装可打开首页的 **Deploy with Vercel** 按钮，房主在 Vercel 完成 Git 授权及 Supabase 资源选择。已有 Vercel 项目则在该项目的 **Storage** 页面连接数据库，重试时保留同一个项目和资源。授权完毕，助手继续核验生产部署并开桌。[仓库首页](../README.md) · [Vercel Deploy Button 的数据库配置](https://vercel.com/docs/deploy-button/source#integration-stores)

如果房主指定了独立创建的 Supabase 项目，且 Marketplace 无法绑定，可在 Vercel 的 Production 环境变量安全输入框填入 `DATABASE_URL`，使用该数据库的 transaction pooler 连接串，然后重新部署。只配置一个目标数据库。连接串留在服务商的密钥输入流程内。[手动托管说明](hosting.md)

## 上线后创建并交付第一桌

1. 使用仓库自带的 `vercel.json`，Node.js 24 或更高版本。Vercel 构建会运行 `scripts/provision-schema.mjs` 安装并检查数据库结构。等待 Production 部署就绪，从项目 Domains 选取会持续指向当前生产版本的 HTTPS 域名，后续所有邀请沿用它。若刚补上数据库绑定，重新部署使新环境变量生效。
2. 在本地仓库根目录执行下方命令，将示例域名替换为实际生产域名。它会创建一桌，保存房主凭证并生成玩家二维码。可用 `--mode oneNight --size 6` 指定六人一夜狼，或 `--mode classic --size 20` 指定二十人经典局。需要指定交付位置时，使用 `--output` 指向仓库外的私人目录。

   ```sh
   node scripts/provision-room.mjs --url https://YOUR-PRODUCTION-DOMAIN
   ```

3. 在未登录 Vercel 的浏览器会话中打开 `roomUrl`，确认房间号与 `code` 一致。若页面要求访客登录 Vercel，请房主核对该项目生产域名的访问设置。重试建桌命令时沿用原域名和输出目录，避免重复建桌。刻意另开一桌时使用新的空目录。
4. 把 `guestQrFile` 图片、`roomUrl` 和房间号交给玩家。把 `ownerCard` 本地文件通过房主独享的方式交付，房主用自己的手机扫描卡上的二维码，认领建桌时的座位。群聊或投屏仅展示玩家二维码。房主卡含私有座位凭证，应留在房主设备上。

**助手无法运行终端时**，如果它能操作房主准备拿来玩的浏览器，在这个能保留登录状态的浏览器里打开生产主页，点击「创建房间」，选择玩法、人数并开桌。看到大厅后，把大厅展示的玩家二维码、分享链接及房间号交给房主。房主座位保存在该浏览器中。如果助手只能提供链接，或它只有临时浏览器，请给房主生产主页，让房主用自己的手机点「创建房间」。此时交付状态是「网站已上线，等房主开桌」。大厅建成后即可分享房间号和二维码。

## 聚会现场的网络

云端版的二维码包含生产 HTTPS 房间地址。连同一个 Wi-Fi 的手机只要能上网，打开浏览器即可入场，移动网络也能加入。若要在没有外网的场地玩，在电脑上运行 `node server.mjs`，让所有手机接入同一个可互访的 Wi-Fi，用电脑显示的局域网地址替换上述命令中的生产域名。此时电脑要在整局期间保持运行，房间数据存在电脑本地。[局域网启动说明](../README.md)
