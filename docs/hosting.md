# 用 Vercel 和 Supabase 开桌

想让大家直接点一个 HTTPS 链接参加游戏，可以让 Vercel 提供网页和自动上帝 API，Supabase PostgreSQL 保存房间、身份、投票和截止时间。部署后，房主也只需要手机，电脑可以关机。

随包的 `Start.cmd` 用 SQLite 在局域网主持，适合断网聚会。Vercel 函数的临时文件仅属于当前实例，跨请求保存房间要用外部数据库。Supabase 官方建议将网页交给前端托管服务。[Vercel 文件系统说明](https://vercel.com/docs/functions/runtimes#file-system-support) · [Supabase Edge Functions 用途](https://supabase.com/docs/guides/functions/http-methods)

## 部署到自己的账号

**手机上的 Codex 或 Claude** 可以用你授权的 Vercel Hobby 和 Supabase Free 部署，然后给你开桌链接。在手机上点「开桌并入座」后，把大厅二维码发给其他玩家即可。若要求助手提前建桌，它也能分别交付玩家二维码和私人房主卡。[复制开桌请求](../README.md#用手机和自己的免费账号开一桌) · [助手操作步骤](agent-setup.md)

**使用浏览器的玩家**可以点项目首页的 **Deploy with Vercel**。选择自己的代码副本和 Vercel 团队，在 Supabase 集成中连接已有的合适资源，或选择新资源并确认套餐。Vercel 把数据库连接自动写入项目的 `POSTGRES_URL`；构建命令 `npm run setup:database` 会在事务中建立或检查游戏表。部署成功后打开生产域名，手机建房即可显示玩家入座码。[Supabase Marketplace 说明](https://supabase.com/docs/guides/integrations/vercel-marketplace)

### 已有独立的 Supabase 数据库

可以在 Vercel 中连接 Supabase 集成；若该资源未出现在选择列表中，也可以用事务连接池的 URI 设置 Vercel 服务端变量 `DATABASE_URL`。手动设置的 `DATABASE_URL` 优先于集成提供的 `POSTGRES_URL`。数据库用户需要有权创建及访问 `moon_table_private` 下的游戏表。保持这个 schema 在 Supabase Data API 的 exposed schemas 列表之外。生产和预览环境各自使用对应的数据库和连接变量。[Supabase 连接池说明](https://supabase.com/docs/guides/database/connecting-to-postgres#shared-pooler-transaction-mode)

从包含 `vercel.json` 的项目根目录部署。Vercel 框架选 **Other**，使用 Node.js 24；仓库已配置构建命令和 `public` 输出目录。如需手动设置 URI，请在 `vercel env add` 的隐藏输入中填写。[Vercel CLI 部署](https://vercel.com/docs/projects/deploy-from-cli)

```sh
npx vercel login
npx vercel link
npx vercel env add DATABASE_URL production
npx vercel deploy --prod
```

### 部署后自动建房

把下例的域名换成自己的正式生产域名，然后在本地项目目录执行。默认会生成九人经典桌，也可用 `--mode oneNight --size 20` 开一夜狼大桌。

```sh
npm run setup:room -- --url https://YOUR-PROJECT.vercel.app
```

助手可把输出中的 `qrUrl` 或 `guestQrFile` 提供给同桌玩家。`ownerCard` 指向部署者设备上的私有文件，房主用它接管已保留的座位。用相同参数重试会尝试恢复这一桌；另开一桌时用 `--output` 指定新的空目录。云端邀请链接在有互联网的同一 Wi-Fi 或不同网络都可以打开。仅在本地网络聚会时，直接运行 `Start.cmd` 并扫描电脑首页上的局域网二维码。

## 验收一桌

在手机打开 Vercel 返回的生产网址，创建一桌三人一夜狼，再用两台手机扫码或打开房间链接。在其中一台手机切到 English。三人就座后，各自打开所选语言的规则简介，读完确认准备。最后一人确认前，房主应无法发牌。全员准备后发牌，分别确认行动，全桌结束讨论，再投一次票。在中英文界面核对相同的座号和逐票投向，刷新页面应回到原座位并保留所选语言。经典模式和一夜狼都能开 20 人桌。分享链接时请始终使用同一个域名，以便浏览器找到已有的回桌凭证。

## 同步、用量与留存

- **动作立即提交。** Vercel 函数按房间锁定 PostgreSQL 行，将行动与操作编号在同一事务中保存。两台手机同时投票时，每票都在前一笔已提交状态上结算。重复提交同一编号会返回已有结果。
- **手机约每秒同步一次。** 前台浏览器短轮询，后台降低频率。手机根据服务端截止时间在本地画倒计时。有玩家在线时，下一个请求自动结算超时。所有人都离开时没有后台裁判进程，首次回来时结算已经到期的环节。座位内容相同时返回 HTTP 304，以减少重复传输。
- **20 人的预算估算。** 如果 20 部手机始终在前台，每台近似每秒一次，30 分钟约 36,000 次读请求，另加操作请求。网络往返和后台节流会改变实际数量。304 减少流量，仍然要调用函数并检查数据库。局域网模式使用 SSE 推送。
- **房间 24 小时失效。** 从最近一次入座或有效行动起算。云端下一次建桌时会清理已过期数据。若需要房间闲置时也定期物理删除，可在 Supabase Cron 中设置每小时运行 `DELETE FROM moon_table_private.rooms WHERE expires_at <= now()`，关联操作回执会一并删除。长期复盘使用游戏内的「导出公开战报」。[Supabase Cron](https://supabase.com/docs/guides/cron)
