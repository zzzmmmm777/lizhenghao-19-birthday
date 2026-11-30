# 李正浩的十九岁生日邮局

一个以「大蛋糕 + 吹蜡烛 + 满屏彩带 + 左右滑动翻阅的生日明信片」为主线的生日网站，配有一首循环播放的背景音乐。

它不是一个只能自己看的静态页面：内置了一个零依赖的 Node 小服务，所以**所有拿到网址的人都可以写下自己的明信片，并且彼此可见**。每位访客只能修改自己写下的那张；种子明信片和别人的明信片都是只读的。

![金色19插牌与均匀水果](preview-cake.jpg)

![滑动翻阅的明信片](preview-cards.jpg)

![滑动切换时的光环与音符](preview-effect.jpg)

![手机端滑动明信片](preview-mobile.jpg)

## 快速打开

先安装 Node.js 18 或更新版本，然后在这个文件夹里运行：

```powershell
npm start
```

浏览器打开：

```text
http://127.0.0.1:4780
```

不需要 `npm install`，因为项目没有任何第三方依赖。

Windows 上也可以直接双击 `start-windows.bat`：它会启动服务并打开浏览器（需要电脑已安装 Node.js 18+）。

也可以直接双击 `public/index.html` 预览，但直接打开时只能用当前浏览器本机存储；要让朋友们共享明信片，必须通过 `npm start`（或下面的 Docker）运行服务端。

## 体验流程

1. 进入页面，看到插着金色亚克力「19」的大蛋糕、均匀点缀的水果，以及星星、迪斯科球和纸飞机三枚会动的小插牌；蛋糕上只有「19」两个字。
2. 点击「吹灭蜡烛」：蜡烛依次熄灭，满屏彩带落下；背景音乐《瑞幸咖啡》从第一次点击开始循环播放，右上角音符按钮可以随时暂停 / 继续。
3. 彩带之后，明信片从蛋糕上出现，标题是：
   - **今天是他的生日**
   - **请为他留下一句你最想和他说的话吧**
4. 按住卡片左右拖动或滑动即可翻阅，不再有点歌台头部、编号键或左右箭头。每次切换会触发金色光环、卡片弹出、扫光、漂浮音符和柔光。卡片下方有一行浅白色小字提醒「可以往右划 →」。
5. 每张明信片都带一个 `TRACK` 编号和迷你均衡器作为装饰。只有写下这张明信片的浏览器可以编辑它；其他访客可以阅读，但不能修改。
6. 点击「写一张新明信片」，可以写下自己的那一张；保存后，同一浏览器刷新页面仍然可以编辑。
7. 页面右上角 / 底部的状态会显示当前是「共享留言墙」还是「本机模式」。

访客不需要注册或登录。每个浏览器会生成一枚本地作者密钥；服务端只保存它的哈希。换浏览器、换设备或清除浏览器数据后，会变成只读访客，无法再修改原来的明信片。种子明信片默认只读，可在启动前直接编辑 `data/seed.json`。

## 数据与作者权限

- 服务端使用 `data/postcards.json` 保存留言。
- 第一次启动时，会用 `data/seed.json` 自动生成这个文件。
- 写入采用「临时文件 + 原子替换」，并做了简单的写入排队，避免并发覆盖。
- 新建明信片时，服务端会保存作者密钥的 SHA-256 哈希（`ownerHash`），但 API 永远不会返回哈希或原始密钥。
- 修改时，前端在 `X-Author-Key` 请求头里带上本机密钥；服务端比对哈希，不匹配返回 `403`。
- 已有数据、种子明信片以及没有 `ownerHash` 的旧明信片默认只读。
- 重置为初始三张只读明信片：

```powershell
# 先停止服务，然后
Remove-Item .\data\postcards.json
npm start
```

- 限制：最多 60 张明信片，每个名字最多 16 字，每条留言最多 100 字；接口有基础频率限制。
- 如果希望保留活动数据，请备份 `data/postcards.json`。

## 自定义

- **页面标题、姓名、日期**：在 `public/index.html` 里搜索「李正浩」「19」「12.04」。
- **初始三张只读明信片**：`data/seed.json`（服务端共享模式）和 `public/app.js` 里的 `FALLBACK_CARDS`（直接打开/本机模式）。启动后再改种子文件不会影响已经生成的 `data/postcards.json`。
- **信纸颜色**：修改 `public/styles.css` 里的 `.postcard.variant-0` 到 `.variant-3`。
- **文案长度上限**：同时修改 `public/app.js` 的 `MAX_MESSAGE_LENGTH` 和 `server.js` 的 `MAX_MESSAGE_LENGTH`。
- **滑动切换**：`app.js` 的 `finishCardDrag()` 与 `pointerdown/pointermove/pointerup` 绑定；拖动反馈和触摸行为在 `styles.css` 的 `.deck` 区块。
- **切换特效**：`playJukeboxEffect()` 负责加 `is-playing` 状态和生成漂浮音符，动画主体在 `styles.css` 的 `.postcard-stage.is-playing` 与 `jukeNote` 区块。
- **作者密钥存储键**：`public/app.js` 顶部的 `AUTHOR_KEY_STORAGE`。修改它会改变「谁算作者」，已有留言不会被自动认领。
- **背景音乐**：替换 `public/audio/ruixing-coffee.m4a`，或修改 `index.html` 里 `#bgm` 的 `src`。音量在 `app.js` 的 `BGM_VOLUME`（默认 1.0，网页播放的上限），静音偏好保存在 `BGM_MUTED_KEY`。
- **滑动提醒**：`index.html` 里的 `.swipe-reminder`，样式在 `styles.css` 的 `.swipe-reminder` 区块。
- **端口**：通过环境变量 `PORT` 指定；希望同一局域网的其他设备访问，把 `HOST` 设为 `0.0.0.0`：

```powershell
$env:HOST = "0.0.0.0"
$env:PORT = "4780"
npm start
```

## 蛋糕装饰

- **金色亚克力 19 插牌**：由 CSS 金属渐变、暗面错位和持续流动的高光组成，没有用图片。修改文案时直接改 `index.html` 里的 `.acrylic-19` 内容，同时调整页面标题。
- **会动的小插牌**：星星、金色迪斯科球和纸飞机，分别带摇摆、旋转闪光和虚线航迹动画。相关样式在 `styles.css` 的 `.cake-pick` 区块；开启系统「减少动态效果」时动画会自动关闭。
- **均匀水果**：樱桃、蓝莓和薄荷叶由 `app.js` 的 `buildFruitGarland()` 生成，三层蛋糕上共 9 组，对称分布；调整数组里的 `x` / `b` 坐标即可改变位置。
- 所有装饰都是 HTML/CSS 绘制，不依赖外部图片或字体。

## 部署

共享明信片依赖 Node 进程和可持久化的文件系统，**不能直接丢到 GitHub Pages 上获得共享留言**。如果部署到静态托管，页面会自动降级为每个访客各自的本机模式。

GitHub 源码：[zzzmmmm777/lizhenghao-19-birthday](https://github.com/zzzmmmm777/lizhenghao-19-birthday)

适合的方式：一台 Node 服务器、Render/Railway/Fly 之类支持持久磁盘的 Node 托管，或者 Docker。仓库里已经带了 `render.yaml`。

### Render Blueprint

一键入口：[在 Render 部署](https://render.com/deploy?repo=https://github.com/zzzmmmm777/lizhenghao-19-birthday)

1. 用 GitHub 登录 Render，确认仓库和 Blueprint。
2. 计划选择包含 **persistent disk** 的实例（配置文件里是 `starter`，需要绑定付款方式）。
3. 部署完成后，Render 会给出一个 `https://*.onrender.com` 公网地址。

也可以手动选择 **New → Blueprint**，再选这个仓库。

`render.yaml` 已经把 `/app/data` 挂载为 1GB 持久磁盘，所以明信片和作者哈希不会在重启后丢失。免费实例没有持久磁盘，不适合这个共享留言版本。

### Docker Compose（本机）

```powershell
docker compose up -d --build
```

访问 `http://127.0.0.1:4780`。`data/` 目录被挂载到容器内，容器重启后留言还在。

### 单独构建

```powershell
docker build -t lizhenghao-birthday .
docker run -d --name lizhenghao-birthday -p 4780:8080 -v "${PWD}/data:/app/data" lizhenghao-birthday
```

## 隐私与分享

这个页面默认加了 `noindex`，搜索引擎不会主动收录；但只要有链接，访客就能看到全部明信片内容，也能新增自己的明信片。它适合发给熟悉的朋友，不适合作为完全公开的留言板。

作者密钥相当于一张「编辑凭证」，所以公网部署时应使用 HTTPS；任何拿到某个浏览器 localStorage 中这枚密钥的人，都能以该作者身份修改。清除浏览器数据会丢失编辑权，但不会删除已经保存的明信片。

如果需要更强的隐私保护，可以在前面加一层密码保护或访问控制；也可以把页面放在局域网内使用。

## 文件结构

```text
lizhenghao-19/
├─ public/
│  ├─ index.html       # 生日现场 + 明信片编辑器
│  ├─ styles.css       # 蛋糕、彩带、卡片、响应式样式
│  ├─ app.js           # 吹蜡烛、彩带、背景音乐、滑动明信片、编辑器、API
│  ├─ audio/
│  │  └─ ruixing-coffee.m4a
│  └─ favicon.svg
├─ server.js           # 零依赖 Node 服务 + 留言 API
├─ data/
│  ├─ seed.json        # 初始明信片
│  └─ postcards.json   # 运行时留言（首次启动自动生成）
├─ preview-cake.jpg
├─ preview-cards.jpg
├─ preview-effect.jpg
├─ preview-mobile.jpg
├─ Dockerfile
├─ docker-compose.yml
├─ render.yaml
├─ start-windows.bat
├─ package.json
└─ README.md
```

## 浏览器

已在桌面 Chrome / Edge、1366×768、1280×720、平板宽度和 390px 手机宽度下检查；鼠标拖动与手机触屏滑动都能切换，M4A 背景音乐在 Edge 中可正常播放并循环。由于浏览器的自动播放限制，音乐会在第一次点击「吹灭蜡烛」时开始，而不是进入页面就响。支持减少动态效果（会跳过彩带，直接展示明信片）。
