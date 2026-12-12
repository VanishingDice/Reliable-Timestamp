# 可信时间戳

一张卡，证明「这张图不可能早于某一秒存在」。

```
时间（精确到秒） ──┐
                  ├── SHA-256 ──► 图案
该秒的 drand 轮次 ─┘
```

打开 `index.html` 就能用：纯前端，无后端、无构建、无第三方库。
卡片上印着**时间、图案、drand 轮次与 randomness**——任何人只要知道时间，
都能在 `verify.html` 里重算出**一模一样的图案**，不需要信任本站。

![首页](demo/home.png)

## 为什么它不能被提前伪造

唯一的数据源是 **[drand](https://drand.love)**：由 League of Entropy（Cloudflare、Protocol Labs、
EPFL、UChile 等 20 家互不隶属的机构）用门限 BLS 签名维护的公共随机信标，**每 3 秒出一轮**。

- 某一轮的随机值在那一刻之前**不存在**，也没有单方可以预测或偏置它；
- 轮次和时间是硬换算：`t(r) = genesis(1692803367) + 3 × (r − 1)`；
- 历史轮次永不改变，任何人拿公钥就能离线验签。

所以「时间 → 轮次 → 随机值 → 图案」是唯一且可重放的：想造一张「时间更早」的卡，
就必须拿到那一轮当时还不存在的随机值。

> 它只能证明**不早于**。要夹住上界，把成品图的 SHA-256 登记到公开渠道（发帖、上链、RFC3161）即可。

## 卡片上有什么

| 区域 | 内容 |
| --- | --- |
| 顶部 | `可信时间戳`（不加粗）、日期时间（精确到秒）、星期、UTC 偏移、unix 时间戳 |
| 中部 | 图案：7×7 / 9×9 的左右镜像 identicon，或 8×8 色块验证图 |
| 下部 | **randomness 前 8 位**（大号）、`第 N 轮 · 发布时间`、完整 64 位 randomness |

轮次放小字里，是因为它本来就能由时间直接算出来；卡面正中的大号数字改用 randomness 前 8 位，便于快速核对。

没有图像 ID，也没有安全码——**卡片唯一性由印出来的 randomness 保证**（2²⁵⁶ 空间，永不重复）。

![卡片](demo/card.png)

竖屏（手机）会自动切换成更大的字号、日期和时间分行的版式；横屏则是紧凑的单行版：

![竖屏](demo/m_home.png)

![横屏](demo/card-landscape.png)

## 图案与熵

| 图案 | 组合数 | 熵 | 生日碰撞 50% |
| --- | --- | --- | --- |
| 7×7（固定点亮 13/28 格，默认） | `C(28,13)` = 3,744 万 | 25.2 bit | 约 7,200 张 |
| 9×9（固定点亮 21/45 格） | `C(45,21)` = 3.77 万亿 | 41.8 bit | 约 229 万张 |
| 色块验证图 8×8（六色） | `6^64` ≈ 2¹⁶⁵ | 名义 165 bit | 天文数字 |

**图案不是指纹，只是"一眼认脸"**。真正的唯一标识是卡面上的 randomness；
要视觉上也唯一，用 9×9 或色块验证图。

详细的可靠性对比（唯一性 / 人眼辨识 / 抗压缩 / 复现比对）见
[算法说明页](algorithm.html) 第五节——结论是**图案都不是防伪边界**，防伪来自 randomness 必须真实存在。

色块验证图对标 Telegram 的密钥可视化：4×4 格、每格再分 2×2，共 64 个莫兰迪色块，两张卡并排一看就知道是不是同一份。

## 网络：三台 relay + 缓存 + 降级

drand 官方有三台 relay，按实测延迟排序轮询：

```
https://drand.cloudflare.com   (≈90 ms)
https://api.drand.sh           (≈190 ms，冷启动 ~1.4 s)
https://api2.drand.sh          (抖动较大)
```

- 单台超时 2 秒，总预算 5 秒，谁先回用谁；
- 取到的轮次写入 `localStorage`（最多 200 条），换主题 / 全屏 / 改尺寸不再打网络；
- 三台全挂 → 卡片照出，但打红条「未取得信标 · 此图不能作为时间证明」，`anchored: false`。

> 实测（关闭系统代理）：三台各 6 次请求全部成功，Cloudflare 那台稳定在 90 ms 左右。
> 但这只代表一条宽带、一个时段，不同运营商差异较大。

## 验证页

![验证页](demo/verify.png)

输入卡片上的时间（精确到秒），页面会：

1. 用 `round = floor((t − genesis) / 3) + 1` 算出该秒属于哪一轮；
2. 去三台 relay 取该轮（或读本地缓存）；
3. 重算图案并画出来，和手头的卡片**对着看**。

`?t=2026-12-13T01:26:34` 可以带参直达，`?theme=rose` 跟随主页配色。

## 主题与版式

| 主题 | 底色 | 感觉 |
| --- | --- | --- |
| 米 `sand` | `#f5f2ec` | 默认，像一张纸 |
| 青 `mist` | `#eef2f0` | 冷一点，适合金融 |
| 粉 `rose` | `#f7f0ee` | 柔和 |
| 蓝 `blue` | `#eff2f6` | 中性，打印友好 |
| 墨夜 `slate` | `#0b0e14` | 深色，屏幕与海报 |

![五种风格](demo/themes.png)

- **纯平色**，不用渐变；附属信息一律半透明压淡。
- **只有两套版式**：横屏 1600×1000 / 竖屏 1080×1680，按「可用宽 ÷ 可用高 > 1」判定。
  主页、验证页共用同一个判断（`body.kind-portrait`），不存在组件各判各的。
- **竖屏版式**：标题不加粗、日期与时间分行、小字分行、设置面板两列网格、按钮加大。
- **点对点渲染**：画布按「实际显示尺寸 × devicePixelRatio」生成，全屏 / resize 都会重新绘制，不做 CSS 拉伸，所以不会糊。
- **全屏**：设计尺寸跟视口等比，铺满整屏；标题 12%、图案垂直居中、轮次块 74%；鼠标静止 2 秒自动隐藏；
  退出按钮在底部居中，ESC 也可退出。

## 算法说明页

[`algorithm.html`](algorithm.html) 单独讲了 drand 是什么、时间怎么变成轮次、哈希怎么变成图案、
熵与撞脸概率、以及如何自己复算。入口在主页「它是什么」卡片下方的文字链接。

## 目录

```
index.html            卡片生成器（纯前端，5 主题 × 2 图案）
verify.html           验证页：输入时间 → 重算图案
algorithm.html        算法说明（drand / 哈希 / 图案 / 熵 / 自行复算）
assets/cardcore.js    核心算法：SHA-256 / 时间规范化 / drand 轮询与缓存 / identicon / 色块 / PNG tEXt
research/             数据源与算法调研（含 72 个端点实测记录）
tools/shot.mjs        无头 Chrome 截图 / 导出成品 PNG（开发用）
tools/montage.py      把多张卡片拼成风格对照图
demo/card.png         示例卡片（竖版 1080×1680）
demo/m_home.png       手机端（340px 宽）
demo/m_full.png       手机端全屏
demo/m_verify.png     验证页手机端
demo/card-landscape.png   横版 1600×1000
demo/card-fullscreen.png  全屏模式
demo/pattern-lab.html / .png   各图案方案「原始配色 vs 莫兰迪配色」+ 撞脸概率
demo/shapes-bg.html / .png     shapes 底纹叠加实验（未采用，仅留档）
```

## 开发

```bash
# 拍一张卡片（需要本机有 Chrome/Edge）
node tools/shot.mjs "file:///<项目路径>/index.html?shot=1" demo/card.png 1080 1680

# 导出带 tEXt 证明的真实 PNG
node tools/shot.mjs "file:///<项目路径>/index.html?shot=1" demo/card.png 1080 1680 export

# 手机端 / 全屏 / 验证页
node tools/shot.mjs "file:///<项目路径>/index.html" demo/m_home.png 340 741
node tools/shot.mjs "file:///<项目路径>/index.html?full=1" demo/m_full.png 340 741
node tools/shot.mjs "file:///<项目路径>/verify.html?t=2026-12-13T02:10:24" demo/verify.png 1020 780
```

URL 参数：`?theme=` `?grid=7|9|mosaic` `?kind=portrait|landscape` `?full` `?shot`；
验证页另有 `?t=<ISO时间>` 与 `?theme=`。

## 版本号

规则：**每次改动都要递增版本号**，三处同时更新（首页页脚、验证页右上角、算法页页脚）。
当前为 `v0.9.2`。

## 已知限制

- **只能证「不早于」**，不能证「不晚于」。
- **依赖境外服务**：drand 的 relay 都在 Cloudflare 上，国内可直连但不同网络差异大；完全断网时出的是无锚定卡。想长期稳定可在境内自建 relay——安全性不受影响，因为验签用的是官方公钥。
- **图案会撞脸**（见上表），别把它当唯一标识。
- 导出的 PNG 是当前显示尺寸（含 DPR），高清屏上是 2×。

## 变更记录

- **v5（当前）**：横竖屏统一成一套判断（`body.kind-portrait`）；取消 5×5，新增 9×9；
  卡面大号数字改为 randomness 前 8 位，轮次降为小字；新增算法说明页；色块调色板提亮。
- **v4**：只保留 drand；卡片收敛为「时间 + 图案 + 轮次」，删掉图像 ID 与安全码。
- **v3**：ID = `SHA-256(时间 + 该时刻 drand 轮次)`，验证页改为「输入时间出图」。
- **v2**：ID 混入行情 / 比特币 / NIST 等多个数据源（信息更全，但无法凭时间复算，已被取代）。

## License

[MIT](LICENSE) © 2026 消失的骰子
