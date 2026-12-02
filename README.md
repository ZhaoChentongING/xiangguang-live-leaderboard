# 向光加冕榜单

本页面只显示抖音活动公开榜单前 20 名，并单独展示尹妹的排名、数值和与排名在她前面的主播的差值。尹妹按账号 ID 识别，改昵称后仍能识别。

差值为“对方 − 尹妹”。双方官方分数都可见时比较官方分数；其他情况比较双方公开贡献合计，不混用两种口径。缺失数据不按零处理，负数会保留。贡献合计不保证等于官方声浪值，各项采集时间也可能不同。尹妹未在前 20 名时会显示相应提示。

## 本地运行

需要 Node.js 20 或更新版本。

```sh
npm start
```

默认地址为 `http://127.0.0.1:4173/`。云平台设置 `PORT` 后，服务会监听该端口的所有网络接口。

## 免费云托管：GitHub Pages

`.github/workflows/update.yml` 在推送到 `main`、手动触发或定时触发时运行 `scripts/build-static.mjs`，再发布 `public/` 到 GitHub Pages。页面在手机上使用固定 HTTPS 地址，不需要本地服务。GitHub 的定时任务可能延迟，公开仓库长期没有活动时定时运行也可能暂停。

页面每分钟检查数据文件，但 GitHub Pages 的云端数据仍约每 5 分钟生成一次。需要云端官方排名每分钟更新时，使用下方的 Render 后端部署。

## 备用托管：Render

此目录的 `render.yaml` 用于 Render Blueprint 部署。本目录源码（包括 `data-source.mjs`、`comparison.js` 和 `scripts/`）应全部放在 GitHub 仓库根目录。使用已配置的 [Render 免费部署入口](https://render.com/deploy?repo=https://github.com/ZhaoChentongING/xiangguang-live-leaderboard)，保持 Free 方案并创建服务。部署完成后使用 Render 提供的固定 HTTPS 地址。

Render 免费实例在闲置后可能休眠；重新打开时需要等待唤醒。文件缓存是临时的，实例重启后会重新读取榜单并计算贡献合计。正式部署后应检查云端能否访问抖音公开接口。

后端每分钟刷新官方排名；贡献合计每分钟发起一轮，优先采集尹妹，超时后等待本轮完成再继续，不重叠抓取。每位主播和差值旁都显示采集时间。接口慢或分页有波动时，不能保证完整贡献合计在一分钟内全部更新。

验证命令：`npm run check`、`npm test`、`node scripts/build-static.mjs`。
