# 用 Vercel 和 Supabase 开桌

想让大家直接点一个 HTTPS 链接参加游戏，可以让 Vercel 提供网页和自动上帝 API，Supabase PostgreSQL 保存房间、身份、投票和截止时间。部署后，房主也只需要手机，电脑可以关机。

随包的 `Start.cmd` 用 SQLite 在局域网主持，适合断网聚会。Vercel 函数的临时文件仅属于当前实例，跨请求保存房间要用外部数据库。Supabase 官方建议将网页交给前端托管服务。[Vercel 文件系统说明](https://vercel.com/docs/functions/runtimes#file-system-support) · [Supabase Edge Functions 用途](https://supabase.com/docs/guides/functions/http-methods)

## 首次部署

1. **准备数据库。** 在 Supabase 创建供本应用使用的项目。在 SQL Editor 中运行项目内的 [建表脚本](../cloud/schema.sql)。房间和操作回执位于 `moon_table_private` 私有 schema，使用表所有者连接，浏览器通过游戏 API 获取本座位可见的信息。保持这个 schema 在 Data API 的 exposed schemas 列表之外。
2. **取得连接串。** 在 Supabase 的 **Connect → Transaction pooler** 中复制 PostgreSQL URI，把密码占位符换成数据库密码。密码里的特殊字符需按 URL 转义。函数使用 TLS、小连接池并关闭预处理语句和查询流水线。建议数据库和 Vercel 函数选择相近地区。[Supabase 连接池说明](https://supabase.com/docs/guides/database/connecting-to-postgres#shared-pooler-transaction-mode)
3. **关联 Vercel 项目。** 在包含 `vercel.json`、`public/` 和 `api/` 的项目目录，使用下面的命令登录并关联项目。框架选 **Other**。云端用 Node.js 24，输出目录 `public`，无需前端构建命令。源码可以留在本机，从 CLI 上传部署。[Vercel CLI 部署说明](https://vercel.com/docs/projects/deploy-from-cli)
4. **添加环境变量并部署。** 运行下面第三条命令，在隐藏输入处粘贴 Supabase 连接串，随后执行最后一条。`DATABASE_URL` 只供服务端使用。部署预览环境时另行配置 Preview 环境变量，并使用独立的测试库。[Vercel 环境变量](https://vercel.com/docs/cli/env)

```sh
npx vercel login
npx vercel link
npx vercel env add DATABASE_URL production
npx vercel deploy --prod
```

## 验收一桌

在手机打开 Vercel 返回的生产网址，创建一桌三人一夜狼，再用两台手机扫码或打开房间链接。三人就座后发牌，分别确认行动，全桌结束讨论，再投一次票。核对最终身份和票型，刷新页面应回到原座位。经典模式和一夜狼都能开 20 人桌。分享链接时请始终使用同一个域名，以便浏览器找到已有的回桌凭证。

## 同步、用量与留存

- **动作立即提交。** Vercel 函数按房间锁定 PostgreSQL 行，将行动与操作编号在同一事务中保存。两台手机同时投票时，每票都在前一笔已提交状态上结算。重复提交同一编号会返回已有结果。
- **手机约每秒同步一次。** 前台浏览器短轮询，后台降低频率。手机根据服务端截止时间在本地画倒计时。有玩家在线时，下一个请求自动结算超时。所有人都离开时没有后台裁判进程，首次回来时结算已经到期的环节。座位内容相同时返回 HTTP 304，以减少重复传输。
- **20 人的预算估算。** 如果 20 部手机始终在前台，每台近似每秒一次，30 分钟约 36,000 次读请求，另加操作请求。网络往返和后台节流会改变实际数量。304 减少流量，仍然要调用函数并检查数据库。局域网模式使用 SSE 推送。
- **房间 24 小时失效。** 从最近一次入座或有效行动起算。云端下一次建桌时会清理已过期数据。若需要房间闲置时也定期物理删除，可在 Supabase Cron 中设置每小时运行 `DELETE FROM moon_table_private.rooms WHERE expires_at <= now()`，关联操作回执会一并删除。长期复盘使用游戏内的「导出公开战报」。[Supabase Cron](https://supabase.com/docs/guides/cron)
