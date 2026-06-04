# 你画我猜 联机版

这是一个支持公网部署的房间制你画我猜游戏：

- 房主创建房间号和密码
- 朋友通过公网网址 + 房间号 + 密码加入
- 每轮自动轮换画图者和猜词者
- 共 5 到 10 轮，最后按总分结算

## 本地运行

```powershell
cd C:\Users\Administrator\Document\draw-guess
npm install
npm start
```

然后在浏览器打开：

```text
http://localhost:3000
```

## 公网部署建议

这个项目可以直接部署到支持 Node.js 的平台，例如：

- Render
- Railway
- Fly.io
- 一台 VPS

### 部署要点

- 启动命令：`npm start`
- 端口：使用平台分配的 `PORT`
- 监听地址：`0.0.0.0`
- Node 版本：建议 18 或更高

### Render 最省事的方式

仓库里已经带了 `render.yaml`。你把仓库推到 GitHub 后：

1. 在 Render 里选择 `New +`
2. 选 `Blueprint`
3. 连接这个 GitHub 仓库
4. Render 会读取 `render.yaml`
5. 直接创建 Web Service

Render 会自动使用：

- 安装命令：`npm install`
- 启动命令：`npm start`

### Railway 方式

Railway 也可以直接部署同一个仓库：

1. 在 Railway 新建项目
2. 从 GitHub 导入这个仓库
3. 保持默认 Node.js 运行时
4. 将启动命令设为 `npm start`
5. 确保平台提供的 `PORT` 会传给应用

Railway 不需要额外改代码，这个项目已经按公网托管方式写好了。

### 适合这个项目的使用方式

1. 你先在平台上部署好服务
2. 平台会给你一个公网网址，例如 `https://your-game.onrender.com`
3. 你把这个网址和房间号、密码发给朋友
4. 朋友直接在浏览器打开网页加入房间

## 房主权限

房主可以：

- 创建房间
- 修改房间密码
- 修改总轮数
- 修改每轮时长
- 修改词库
- 开始比赛

房主离开时，房间会关闭。

## 两台电脑怎么玩

- 第 1 轮：A 是画图者，B 是猜词者
- 第 2 轮：自动交换
- 第 3 轮再交换
- 一直到 5 到 10 轮结束
- 分数高的人获胜

## 文件说明

- `index.html`：前端页面
- `server.js`：房间和联机逻辑
- `package.json`：依赖和启动脚本
