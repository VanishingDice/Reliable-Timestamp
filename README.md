# 指数锚 · 时间戳卡片（PhotoAnchor）

一张卡，把「此刻」钉在一串**任何人都能重算**的公开数据上。

```
时间（精确到秒） + 上证指数等行情 + drand/NIST 密码学信标 + 比特币区块
        │                                              │
        └──────────► SHA-256(规范化串) ──► 128 bit ID ──┴──► 中间那个 5×5 图案
```

打开 `index.html` 即可用（纯前端，无后端、无构建、无第三方库）。
卡片生成后把 PNG 存下来，任何人用 `verify.html` 拖进去，就能从零复算 ID 与图案，
并去 drand / 比特币的**官方接口**重放比对。

![示例卡片](demo/card.png)

## 风格 / 尺寸 / 图案

![五种风格](demo/themes.png)

| 主题 | 底色 | 感觉 |
| --- | --- | --- |
| 莫兰迪·米 `sand` | `#f5f2ec` | 默认，像一张纸 |
| 莫兰迪·青 `mist` | `#eef2f0` | 冷一点，适合金融 |
| 莫兰迪·粉 `rose` | `#f7f0ee` | 柔和，适合内容创作 |
| 莫兰迪·蓝 `blue` | `#eff2f6` | 中性，打印友好 |
| 墨夜 `slate` | `#0b0e14` | 深色，屏幕与海报 |

- **尺寸**：`tall` 1080×1560（默认）/ `compact` 1080×1440 / `long` 1080×1880。
  行高按剩余空间自适应（40–62px），换尺寸不用改代码。
- **图案**：`5×5`（GitHub 经典，15 个决定位）· `7×7`（28 位）· `色块验证图`（8×8 六色，对标 Telegram 密钥可视化）。
- 网页里点选即可切换；也可以用 URL 固定：`index.html?theme=rose&size=compact&grid=7`。

---

## 它到底证明了什么

**能证明「不早于」**：卡片里的 drand 轮次、NIST 脉冲、比特币区块、盘中行情，
在写进卡片的那一刻之前并不存在（或不可知）。所以任何人想造一张「时间更早」的卡，
就必须先拿到那些值——这在物理上做不到。

**不能单独证明「不晚于」**：晚一点再做同样成立。要夹住上限，把成品图的
SHA-256 登记到公开渠道（发帖、上链、RFC3161）即可，本站不掺和这一步。

**闭市的坑**：A 股/港股/美股在北京时间 05:00–09:30 全部休市，行情冻结。
这段时间里行情**不提供**任何秒级不可伪造性，卡片会自动标注「休市」，
真正的锚只剩下 drand / NIST / 比特币。这也是卡片上必须同时出现信标的原因。

---

## 卡片上有什么

| 区域 | 内容 |
| --- | --- |
| 顶部 | 日期时间精确到秒、星期、UTC 偏移、unix 时间戳、本机时钟 |
| 中部 | 5×5 左右镜像的 identicon（GitHub 头像风格），由 ID 派生 |
| 中下 | 图像 ID（Crockford Base32，5×5 分组 + 1 位校验） |
| 下部 | 9 行数据：上证指数、深证成指、沪深300、恒生指数、纳斯达克、BTC/USD、drand、比特币区块、NIST |
| 页脚 | GitHub 仓库地址（暂为占位）+ 全部数据源网址 |

每行都印着 **数据源 + 取数时刻**，例如 `qt.gtimg.cn · 休市 · 2026-12-11 16:14:27`。
没有这行字，第三方就没法复现。

---

## ID 是怎么算的

1. **规范化**（`assets/cardcore.js` 的 `canonical`）：

   ```
   PhotoAnchor/card/v2
   time=2026-12-13T00:42:01+08:00
   sse|3629.10|休市 · 2026-12-11 16:14:27|3616.70~3629.10~...
   drand|#34763452|2026-12-13 00:42:00 发布|round=34763452;randomness=…;signature=…
   ...
   ```

   字段顺序固定、数值用原始字符串、一行一个源，任何语言都能逐字节重现。

2. **ID**：`SHA-256(canonical)` 取前 125 bit → Crockford Base32（无 `I L O U`）25 位，
   再加 1 位校验字符，展示成 `XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-C`。

3. **图案**：`SHA-256("pattern|" + ID)` 的 15 个字节给 15 个格子打分，
   点亮分数最高的 7 个，左右镜像成 5×5；色相 8 bit、明度 3 bit、底色 2 bit 也来自同一份哈希。
   密度固定，所以图案不会时而糊成一片、时而空得发慌，且 100% 可复算。

---

## 验证怎么做

`verify.html` 会跑五步（全部离线可查，网络只是加分项）：

1. 从 PNG 的 `tEXt:PhotoAnchorCard` 块读出 JSON 证明；
2. 用证明里的数据重算规范化串与 ID，比对；
3. 重新渲染 identicon，逐格比对卡片像素（25 格里异常 0 格才算过）；
4. 去 `api.drand.sh/{chain}/public/{round}` 取同一轮，比对 `randomness` 与 `signature`；
5. 去 `blockstream.info/api/block-height/{height}` 取同一高度，比对区块哈希；
6. **防回拨**：用 drand 轮次反推的发布时间与卡面时间比对——把本机时钟调早再生成，
   信标时间就会「超前」，这一条会直接报错。

`?demo=1` 会自动加载 `demo/card.png` 演示一遍。

---

## 数据源与可信等级

| 源 | 端点 | 粒度 | 等级 | 第三方怎么验 |
| --- | --- | --- | --- | --- |
| drand quicknet | `api.drand.sh/{chain}/public/{round}` | 3 s | A | BLS12-381 验签；或按 round 重放 |
| NIST Beacon | `beacon.nist.gov/beacon/2.0/pulse/last` | 60 s | A | NIST 证书验 `signatureValue` |
| Bitcoin | `blockstream.info/api/blocks/tip` | ~10 min | A | 任意节点按 height 查 hash，PoW |
| 上证 / 深成指 / 沪深300 / 中证500 / 科创50 / 恒生 / 纳指 | `qt.gtimg.cn/q=...`（一次批量） | 盘中 3 s；闭市冻结 | B | 交易所、中证、行情站日线 |
| BTC/USD | `api.coinbase.com/v2/prices/BTC-USD/spot` | 秒级 | B | 交易所 K 线 |

行情是**实时**的：一个 `GET https://qt.gtimg.cn/q=sh000001,sz399001,...` 批量拿回 7 个指数，
盘中每 ~3 秒刷新，卡片上标 `实时 · 2026-12-13 10:31:05`；闭市则标 `休市 · 2026-12-11 16:14:27`。

- `qt.gtimg.cn` 是 **GBK**，必须 `TextDecoder('gbk')`；
- A 股时间 `YYYYMMDDHHMMSS`、港股 `YYYY/MM/DD HH:MM:SS`、美股 `YYYY-MM-DD HH:MM:SS`，三种格式；
- drand 时间换算：`t(round) = genesis(1692803367) + 3 × (round − 1)`；
- 任何一路失败都会降级：该行不出现，ID 只由实际取到的数据推导，页面上会标红。

详见 [`research/data-sources.md`](research/data-sources.md)（72 个端点全部实测过）。

> **已排除**：`awscn.okpool.top` —— 会被火绒查杀，本项目不使用其任何数据。

---

## 熵账本：图案会不会撞脸

卡片上能"认"的信息有三层，熵完全不同：

| 层 | 内容 | 熵 | 生日碰撞 50% 需要 |
| --- | --- | --- | --- |
| 图案 5×5（固定 7/15 格） | `C(15,7)` = 6,435 种 | **12.6 bit** | **约 94 张** |
| 图案 7×7（固定 13/28 格） | `C(28,13)` = 3,744 万种 | 25.2 bit | 约 7,200 张 |
| 色块验证图 8×8（六色） | `6^64` ≈ 2^165 | 名义 165 bit | 实际上限远高于需要 |
| 图像 ID | 25 位 Crockford = 125 bit | 125 bit | 7.7×10¹⁸ |
| 安全码 | 12 组 × 5 位 = 60 位十进制 | ≈199 bit | 天文数字 |

结论很直白：**头像式 identicon 本来就当不了指纹**——5×5 在 100 张卡以内就会撞脸。
它现在只负责"品牌符号 + 一眼认出是同一种卡"；真正标识一张卡的是 ID 和安全码。
想要"图案本身就是唯一指纹"，得换色块验证图（或把网格做到 10×10 以上）。

## 安全码与色块验证图（对标 Signal / Telegram）

- **安全码**：12 组 × 5 位十进制，共 60 位，和 Signal / WhatsApp 的 safety number 同一形态，
  可以从头念到尾逐段核对。由 `SHA-256("safety|" + ID)` 导出，验证页会重算比对。
- **色块验证图**：4×4 个格子、每格再分 2×2，共 64 个莫兰迪色块，对应 Telegram 那种
  "密钥可视化"的比对方式——两张卡并排一看就知道是不是同一份。64 格 × 6 色，
  信息量远大于 identicon。

```
图案：5×5 经典（12.6 bit，当徽标用） / 7×7（25.2 bit） / 色块验证图（≈165 bit，当指纹用）
```

## 网络不好怎么办

三级降级，**绝不假装有锚**：

| 情况 | 行为 |
| --- | --- |
| 至少一个 A 级源成功（drand / NIST / 比特币） | 正常出卡；缺的源不显示，ID 只由实际拿到的数据推导 |
| A 级全挂（断网、公司网墙） | 照样出卡，但卡上打红色横幅「未取得任何密码学信标 · 此卡不能作为时间证明」，`proof.anchored = false`，验证页直接判失败 |
| 所有源都挂 | 不生成，只提示重试 |

细节：每个请求 6–8 秒超时；行情挂了不影响信标，信标挂了不影响行情；
drand 还有 `api2.drand.sh` / `drand.cloudflare.com` 两台 relay 可以轮询重试（目前只用第一台）。

## 图案：上游实现还有哪些选项

`research/id-algorithm.md` 把三套实现都拆过，可调参数大致是：

| 实现 | 选项 |
| --- | --- |
| **identicon.js**（GitHub 同款） | `size` 任意边长；`margin` 默认 0.08；`saturation` / `brightness` 默认 0.7 / 0.5；色相取哈希末尾；网格固定 5×5 镜像 |
| **jdenticon** | `size`、`padding`(0.08)、`backgroundColor`、`hue`、`saturation`(0.5)、`lightness`([0.4,0.8])；可输出 PNG/SVG；网格 5×5 但块带圆角与间隙 |
| **donpark/identicon**（2007 原始版） | 3×3 个 patch，每个是 5×5 单位网格上的五连块；每块可旋转 0/90/180/270°、可反色；颜色取哈希 R/G/B 各 5 bit；视觉语言完全不同 |

同一个种子串喂给不同实现的真实渲染对照（`demo/pattern-lab.html`，无头 Chrome 截的）：

![图案对照](demo/pattern-lab.png)

可选的同类仓库（都能生成长得像卡片/头像的图）：

| 仓库 | 类型 | 能否直接用在卡片里 |
| --- | --- | --- |
| [dmester/jdenticon](https://github.com/dmester/jdenticon) | 图案，SVG/Canvas | ✅ 换成它的图案只需替换 `identicon()` |
| [stewartlord/identicon.js](https://github.com/stewartlord/identicon.js) | 图案，5×5 经典 | ✅ 需连同 `pnglib.js` 一起引 |
| [ethereum/blockies](https://github.com/ethereum/blockies) | 图案，8×8 像素块 | ✅ 以太坊风格，更“像素” |
| [MetaMask/jazzicon](https://github.com/MetaMask/jazzicon) | 图案，彩色多边形 | ⚠️ React 组件，要拆出来 |
| [dicebear/dicebear](https://github.com/dicebear/dicebear) | 30+ 种头像风格，HTTP API + JS | ✅ 一个 URL 就能取（本卡不用它，因为要联网） |
| [boringdesigners/boring-avatars](https://github.com/boringdesigners/boring-avatars) | 抽象几何头像 | ⚠️ React |
| [laurentpayot/minidenticons](https://github.com/laurentpayot/minidenticons) | 极简 5×5，<1KB | ✅ 体积最小 |
| [donpark/identicon](https://github.com/donpark/identicon) | 2007 原始拼块 | ✅ 视觉风格差得远 |
| [vercel/satori](https://github.com/vercel/satori) | **整张卡片**：JSX/CSS → SVG → PNG | ✅ 若想改成 HTML/CSS 排版，首选 |
| [anuraghazra/github-readme-stats](https://github.com/anuraghazra/github-readme-stats) | 用数据生成 SVG 卡片 | 💡 思路最接近本项目 |
| [badges/shields](https://github.com/badges/shields) | 数据徽章 SVG | 💡 只适合一行小字 |
| [Automattic/node-canvas](https://github.com/Automattic/node-canvas) / [lovell/sharp](https://github.com/lovell/sharp) | 服务端出图 | ✅ 要做批量导出时用 |

我们只保留 **5×5 / 7×7** 两种网格，留白、圆角、间隙全部写死在版式里——
可选项越多，第三方复算时越容易对不上，这和「可复核」是冲突的。

## 目录

```
index.html            卡片生成器（纯前端，5 主题 × 3 尺寸 × 2 图案，纯平色）
verify.html           验证页
assets/cardcore.js    核心算法：SHA-256 / 规范化 / ID / identicon / 主题 / PNG tEXt
research/             数据源与算法调研
tools/shot.mjs        无头 Chrome 截图 / 导出成品 PNG（开发用）
tools/montage.py      把多张卡片拼成风格对照图
demo/card.png         示例卡片（竖版，含 PNG tEXt 证明，可直接拖进验证页）
demo/card-landscape.png   横版 1600×1000（宽高比 > 1.25 时自动切）
demo/card-fullscreen.png  全屏模式：只留时间、图案、ID
demo/themes.png       五种风格的对照图
demo/pattern-lab.html / .png   各方案「原始配色 vs 莫兰迪配色」+ 撞脸概率
demo/shapes-bg.html / .png     shapes 底纹叠加实验（未采用）
```

## 开发

```bash
# 用无头 Chrome 拍一张卡片（需要本机有 Chrome/Edge）
node tools/shot.mjs "file:///<项目路径>/index.html?shot=1" demo/card.png 1080 1560

# 导出带 tEXt 证明的真实 PNG
node tools/shot.mjs "file:///<项目路径>/index.html?shot=1" demo/card.png 1080 1560 export
```

`?shot=1` 会隐藏页面外壳，只留 1080×1560 的卡片画布。

## 变更记录

- **v3（当前）**：ID 改为 `SHA-256(时间 + 该时刻 drand 轮次)`，于是"输入时间 → 重算出同一张图"成立；
  行情/比特币/NIST 降级为**旁证**（`evidenceHash` 单独记录，不参与 ID）。
  验证页改成输入时间出图，主页与验证页共用莫兰迪主题。
- **v2**：ID 混入全部数据源（信息更全，但无法凭时间复算，故被 v3 取代）。

## 待办

- [x] 页脚换成真实仓库地址 → https://github.com/VanishingDice/Reliable-Timestamp
- [ ] 卡片角落加二维码，扫码直达 `verify.html?p=<id>`
- [ ] 接 RFC3161（`rfc3161.ai.moda` 实测可用）给「生成动作」本身出证
- [ ] 闭市时段自动隐藏行情行，只留 A 级信标
- [ ] 历史卡片归档与检索（按 ID 查）

## License

[MIT](LICENSE) © 2026 消失的骰子
