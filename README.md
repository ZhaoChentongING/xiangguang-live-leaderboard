# 向光加冕榜单

本页面读取抖音活动公开榜单。云端页面由 GitHub Actions 约每 5 分钟重建一次；活动接口隐藏的声浪值以公开贡献者分数之和代替，并在页面标记为“贡献合计”。该数字不保证等于官方声浪值。

## 本地运行

需要 Node.js 20 或更新版本。

```sh
npm start
```

默认地址为 `http://127.0.0.1:4173/`。云平台设置 `PORT` 后，服务会监听该端口的所有网络接口。

## 免费云托管：GitHub Pages

`.github/workflows/update.yml` 在推送到 `main`、手动触发或定时触发时运行 `scripts/build-static.mjs`，再发布 `public/` 到 GitHub Pages。页面在手机上使用固定 HTTPS 地址，不需要本地服务。GitHub 的定时任务可能延迟，公开仓库长期没有活动时定时运行也可能暂停。

## 备用托管：Render

此目录的 `render.yaml` 用于 Render Blueprint 部署。将此目录中的 `.gitignore`、`render.yaml`、`package.json`、`server.mjs`、`index.html`、`app.js`、`style.css` 和 `README.md` 放入 GitHub 仓库根目录，再在 Render 选择 **New > Blueprint** 并连接该仓库。部署完成后使用 Render 提供的固定 HTTPS 地址。

Render 免费实例在闲置后可能休眠；重新打开时需要等待唤醒。文件缓存是临时的，实例重启后会重新读取榜单并计算贡献合计。正式部署后应检查云端能否访问抖音公开接口。
