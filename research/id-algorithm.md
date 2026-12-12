# 指数锚 · 卡片 ID 与中心图案算法（PhotoAnchor/card/v3 设计稿）

> 产出：`research/id-algorithm.md`（本任务只新增这一个文件，未改动仓库其他内容）
> 目标读者：实现 `assets/cardcore.js` / 卡片渲染 / 验证页的同学。
> 本文所有数字都能被下面的参考实现复算；参考实现已用 Node 22 跑过，图案已用 JS 与 Pillow 逐像素对齐。

---

## 0. 结论先行（TL;DR）

| 项目 | 结论 |
|---|---|
| 中心图案 | **7×7 左右镜像**（28 个决定位 = 28 bit），单前景色、浅底、外框；保留 GitHub identicon“镜像像素 + 单色块 + 8% 留白”的视觉语法 |
| 前景色 | 32 档色相（11.25°/档）× 4 档饱和度 × 4 档亮度，全部由 ID 派生 |
| 底色 | 8 个色相族 × 2 档明度（低饱和近白） |
| 外框 | 0/1/2/3 级粗细（由 ID 派生） |
| 图案视觉熵 | **名义 43 bit；按“人眼可分辨类别”保守计 ≈ 40.75 bit**（GitHub 原版 5×5 只有 ≈22–23 bit） |
| ID | 规范化 TLV 字节串 → 带域分隔的 SHA-256 → 取前 **125 bit**（25 个 Crockford Base32 字符）+ **1 位 mod-37 校验字符** = 26 字符，展示为 `5-5-5-5-5-1` |
| 示例 | `RD989-Z1HNJ-AHKXH-9DK88-GPNFE-2`（本文示例快照，见 §5） |
| 确定性 | 无 `Math.random`、无本地化 API、无浮点参与哈希；颜色用**整数 HSL→RGB**，几何全整数像素；JS 与 Pillow 的 240/382 两种尺寸像素数组 SHA-256 完全一致 |

**为什么不是 5×5：** 5×5 镜像只有 15 个决定位（2^15 = 32768 种图案）。按每天最多 86,400 张卡计算，每个图案平均会出现 2.6 次；生日碰撞 50% 的门槛只有约 **213 张**。给 5×5 加满颜色/底色/外框后视觉熵也只有约 **27.75 bit**，仍不足以支撑“图案 = 可辨识指纹”的承诺。7×7 只增加了外圈 13 个决定位，就把视觉熵抬到 **≈40.75 bit**，足以让 86,400 张/天出现图案重复的期望降到 **1 次 / 约 495 天**（见 §2.5）。（如果产品坚持 GitHub 原版 5×5 外形，本文 §2.7 也给了 5×5 兼容模式的完整参数与熵。）

---

## 1. GitHub identicon 的精确规则

### 1.1 官方说明

GitHub 官方博客 2013-08-14 的 *Identicons!*（Jason Long）原文：

> “Our Identicons are simple **5×5** ‘pixel’ sprites that are generated using a hash of the user’s ID. The algorithm **walks through the hash and turns pixels on or off depending on even or odd values**. These generated patterns, combined with **hash-determined color values**, ensures a huge number of unique Identicons.”

来源：<https://github.blog/news-insights/company-news/identicons/>（原 `blog.github.com` 已 301 到 `github.blog`）。

官方只说了“5×5、镜像感、哈希奇偶决定亮灭、哈希决定颜色”，没有公开具体位序和颜色公式。下面用社区最接近官方的两个实现补齐。

### 1.2 几何：5×5、左右镜像、15 个决定位

- 网格 5 列 × 5 行；
- 以中间列（第 2 列）为对称轴，第 0/1 列分别镜像到第 4/3 列；
- 因此只有 **3×5 = 15** 个格子需要决定，其余 10 格由镜像复制；
- 像素规则（`identicon.js` v2.3.3，Stewart Lord）：

```js
var baseMargin = Math.floor(size * this.margin),          // margin 默认 0.08
    cell       = Math.floor((size - (baseMargin * 2)) / 5),
    margin     = Math.floor((size - cell * 5) / 2);
```

来源：<https://github.com/stewartlord/identicon.js/blob/master/identicon.js>

也就是说：先把画布按 8% 留白缩进，再除以 5 取整得到格宽；剩余的零头再平均分到两侧（`margin`）。**图案不贴边**，四周留 8% 左右的底。

### 1.3 哪些哈希位决定格子

- `identicon.js`：把哈希串（hex，至少 15 个字符）的**前 15 个字符**逐字符取奇偶。偶数 → 前景色，奇数 → 背景色。顺序是“先中列、再内圈、再外圈”：

```js
// the first 15 characters of the hash control the pixels (even/odd)
// they are drawn down the middle first, then mirrored outwards
for (i = 0; i < 15; i++) {
    color = parseInt(this.hash.charAt(i), 16) % 2 ? bg : fg;
    if (i < 5) {                       // 中列 (x = 2*cell)
        this.rectangle(2 * cell + margin, i * cell + margin, cell, cell, color, image);
    } else if (i < 10) {               // 内圈 x=1,3
        this.rectangle(1 * cell + margin, (i - 5) * cell + margin, cell, cell, color, image);
        this.rectangle(3 * cell + margin, (i - 5) * cell + margin, cell, cell, color, image);
    } else if (i < 15) {               // 外圈 x=0,4
        this.rectangle(0 * cell + margin, (i - 10) * cell + margin, cell, cell, color, image);
        this.rectangle(4 * cell + margin, (i - 10) * cell + margin, cell, cell, color, image);
    }
}
```

> 注意：这是 `identicon.js` 的位序，不代表 GitHub 服务端的内部位序（GitHub 未公开）。它是最流行的“GitHub 风格”复刻，且与官方博客的“奇偶决定亮灭”一致。

- `pydenticon`（Python，文档写得最清楚）：需要决定的块数 = `rows * (columns/2 + columns%2)`；把 digest 的剩余位按“列优先”编号，与半矩阵块一一对应，1 = 前景、0 = 背景。它还给了可手算的例子（MD5 `d41c0e80…` → 5×5 矩阵 `01010 / 00000 / 00100 / 10101 / 10101`）。
  来源：<https://pydenticon.readthedocs.io/en/0.3/algorithm.html>

- `jdenticon`（JS，更现代的变体）：不是逐像素 5×5，而是 4×4 个“单元块”，用 3 组形状（side / corner / center）加旋转/反色；哈希位同样是按字节读。它的颜色公式和 `identicon.js` 一样用**哈希最后 7 个 hex 字符**当色相：

```js
const hue = parseHex(hash, -7) / 0xfffffff,   // 28 bit → [0,1)
      availableColors = colorTheme(hue, parsedConfig);
```

来源：<https://github.com/dmester/jdenticon/blob/master/src/renderer/iconGenerator.js>

### 1.4 颜色怎么从哈希导出

- `identicon.js`：**色相 = 哈希最后 7 个 hex 字符 / 0xfffffff**（28 bit），饱和度默认 `0.7`，亮度（该实现里叫 brightness，语义是 HSL 的 L）默认 `0.5`，前景色 = `hsl2rgb(hue, 0.7, 0.5)`；背景固定 `[240,240,240,255]`（`#f0f0f0`）。

```js
var hue = parseInt(this.hash.substr(-7), 16) / 0xfffffff;
var saturation = this.options.saturation || this.defaults.saturation;  // 0.7
var brightness = this.options.brightness || this.defaults.brightness;  // 0.5
this.foreground = this.options.foreground || this.hsl2rgb(hue, saturation, brightness);
// defaults.background = [240, 240, 240, 255]
```

- `jdenticon`：同样色相 = 最后 7 个 hex 字符；默认 `colorSaturation = 0.5`，`colorLightness` 范围 `[0.4, 0.8]`（由哈希字节在该区间内取相对值）；`iconPadding` 默认 `0.08`，`cell = 0 | (size / 4)`。
  来源：<https://github.com/dmester/jdenticon/blob/master/src/common/configuration.js>

### 1.5 我实测的 GitHub 官方 identicon（14 个样本）

我用 PowerShell 下载 `https://identicons.github.com/<login>.png`（官方为无头像用户生成的 PNG），用 Pillow 统计颜色与几何。结论：

| 项 | 实测值 |
|---|---|
| 尺寸 | 全部 `420 × 420` |
| 颜色数 | 全部 **恰好 2 种**（没有抗锯齿过渡色） |
| 背景 | 全部 `#f0f0f0` = `(240,240,240)` |
| 网格 | 5×5，所有样本左右镜像 |
| 格宽 / 留白 | 图案外接框约 `x,y ∈ [35,385]` → 格宽 ≈ 70、留白 ≈ 35（约 `size/12`）；因官方 PNG 有约 1px 的描边溢出，外接框宽 351（≈350+1） |
| 前景色 | 单色；14 个样本的 HSL：**H 8.3°–347.9°（连续），S 44.7%–64.1%，L 55.9%–73.3%** |

样本（完整原始数据见附录 A）：

| login | fg RGB | H | S | L | 5×5 网格 | 填充 |
|---|---|---|---|---|---|---|
| akashs | (216,123,142) | 347.7° | 54.4% | 66.5% | `01010/10001/10101/10001/00100` | 10 |
| defunkt | (185,143,222) | 271.9° | 54.5% | 71.6% | `11111/11111/10001/00100/10001` | 15 |
| jasonlong | (131,214,167) | 146.0° | 50.3% | 67.6% | `11111/10101/11011/11111/11111` | 22 |
| mbleigh | (217,115,224) | 296.1° | 63.7% | 66.5% | `01010/01010/00000/00100/10001` | 7 |
| schacon | (218,156,202) | 315.5° | 45.6% | 73.3% | `01010/01110/10001/01010/01110` | 12 |

**实现提示：** 复刻“GitHub 风格”时用 `identicon.js` 的公式即可（420px、8% 留白、`#f0f0f0`、单色）。但不要对官方 PNG 做逐像素比对：它的 1px 描边让格子边界有 ±1px 溢出，正确做法是按**格子中心**采样（`x0 + c*cell + cell/2`）还原 5×5 矩阵。

### 1.6 澄清：donpark/identicon 不是 5×5 像素网格

任务名里的“donpark/identicon”是 2007 年的**原始 Identicon**：3×3 个“patch”，每个 patch 是一个 5×5 单位网格上的五连块多边形，可旋转 0/90/180/270°、可前景/背景反转；颜色直接取哈希的 3×5 bit：

```js
var middleType   = centerPatchTypes[code & 3];
var middleInvert = ((code >> 2) & 1) != 0;
var cornerType   = (code >> 3) & 15;
var cornerInvert = ((code >> 7) & 1) != 0;
var cornerTurn  = (code >> 8) & 3;
var sideType    = (code >> 10) & 15;
var sideInvert  = ((code >> 14) & 1) != 0;
var sideTurn    = (code >> 15) & 3;
var blue = (code >> 16) & 31, green = (code >> 21) & 31, red = (code >> 27) & 31;
var foreColor = "rgb(" + (red << 3) + "," + (green << 3) + "," + (blue << 3) + ")";
```

来源：<https://github.com/donpark/identicon/blob/master/identicon-canvas/identicon_canvas.js>

它名义上编码约 32 bit（3+1+4+1+2+4+1+2+15），但图案是“拼块”而不是像素块，和 GitHub 的 5×5 不是一个视觉语言。本文只借鉴它的“旋转/反色也是合法编码通道”的思想，图案本身走 GitHub 系。

### 1.7 小结：GitHub 原版图案的视觉熵只有 ≈22–23 bit

- 图案本身：15 bit（2^15 = 32,768）。
- 颜色：色相名义 28 bit，但人眼在 S≈50–65%、L≈60–72% 这个区间能稳定区分的色相约 24 档（≈4.6 bit），饱和度约 2–3 档（1–1.6 bit），亮度约 2–3 档（1–1.6 bit）。合计 ≈7–8 bit。
- 所以 GitHub identicon 的**视觉**熵 ≈ **15 + 7.2 ≈ 22.2 bit**；即使把 28 bit 色相全部算进去（机器可分辨），名义也只有 43 bit，但人眼认不出那么多颜色。

对于“头像”这个用途 22 bit 完全够用；对于“卡片指纹”，不够——见下一节。

---

## 2. 熵核算：15 bit 为什么不够，以及 40.75 bit 的改进方案

### 2.1 15 bit 的直接后果

2^15 = 32,768 种图案。按“每秒最多一张、一天 86,400 张”的上限：

- 平均每个图案出现 `86,400 / 32,768 ≈ 2.64` 次；
- 任意两张卡图案相同的概率 `1/32,768`；
- 一天内的期望重复对数 `C(86,400,2) / 32,768 ≈ 113,905`；
- 生日碰撞达到 50% 只需要 `≈ 1.177·2^7.5 ≈ 213` 张卡。

也就是说，**图案连“你自己的几十张卡不重样”都保证不了**，更不可能当“指纹”。这就是“15 bit 远远不够”的量化含义。

### 2.2 加颜色能到多少

GitHub 原版把颜色压成“一个色相 + 固定明度”，视觉上只多了 ≈7.2 bit。若把饱和度、亮度做成离散档位（都取人眼能分辨的 3–4 档），颜色通道的可分辨组合约 `24 × 3 × 3 = 216` → **7.75 bit**；再加底色（4 个色相族 × 2 明度 = 8 → 3 bit）和外框（4 级 → 2 bit），5×5 图案总视觉熵：

```
15（图案） + 4.58（24 色相） + 1.58（3 饱和） + 1.58（3 亮度）
            + 2（4 底色色相） + 1（2 底色明度） + 2（4 级外框） ≈ 27.75 bit
```

27.75 bit 比 22 好，但一天 86,400 张的期望重复对数仍有 **16.5 对/天**（见 §2.5 表）。“图案 = 指纹”仍然不成立。

### 2.3 推荐方案 A（7×7 + 颜色 + 外框）：通道与比特分配

把网格从 5×5 扩到 **7×7，仍左右镜像**：独立列 = `ceil(7/2) = 4`，决定位 = `4×7 = 28`。多出来的 13 bit 全部落在“外圈”上——这正是任务里说的“图案外框也参与编码”。

图案由 ID 派生一个 56-bit 的 “glyph word”（见 §3.4），按 MSB-first 取用：

| 位段 | 用途 | 取值 | 名义 bit | 视觉可分辨（保守） |
|---|---|---|---|---|
| 0–27 | 图案单元（r*4+c，c=0..3） | 0/1 | 28.0 | 28.0 |
| 28–32 | 前景色相 | 32 档（11.25°/档） | 5.0 | 4.58（24 档 @15°） |
| 33–34 | 前景饱和度 | 4 档：58/68/78/88 % | 2.0 | 1.58（按 3 档可辨） |
| 35–36 | 前景亮度 | 4 档：36/44/52/60 % | 2.0 | 1.58（按 3 档可辨） |
| 37–39 | 底色色相族 | 8 档（45°/族，低饱和） | 3.0 | 2.0（按 4 族可辨） |
| 40 | 底色明度 | 2 档：96/90 % | 1.0 | 1.0 |
| 41–42 | 外框粗细 | 0/1/2/3 级（× unit px） | 2.0 | 2.0（4 档明显） |
| 43–55 | 保留（必须为 0，不参与渲染） | — | 0 | 0 |
| **合计** | | | **43.0** | **≈40.75** |

**视觉熵 = 40.75 bit 的理由：** 图案 28 bit 是硬信息；色相按“人眼能稳定区分的 15° 一档”保守取 24 档；饱和/亮度各按 3 档；底色按 4 族 × 2 明度；外框 4 级。这样算比“名义 43 bit”保守，避免吹牛。

> 为什么不做“旋转/角标”：7×7 左右镜像图案旋转 90° 会变成上下镜像图案，旋转 180° 又回到同一族；**旋转只能提供 1 个可分辨 bit**，还会让用户误以为图案转错了，且与“外框”通道功能重叠，故不采用。若以后想加，加“四角小方块标记”（4 个位置 = 2 bit）比旋转更直观。

### 2.4 图案参数的完整定义（可直接实现）

| 参数 | 值 |
|---|---|
| N | 7（网格 7×7） |
| 独立列 | 0,1,2,3（第 3 列是中心列；第 4/5/6 列 = 第 2/1/0 列的镜像） |
| 单元格最小间隙 | `GAP = 2 * max(1, floor(S/192))` px；块边长 `block = cell - GAP`，偏移 `off = GAP/2` |
| 前景色 HSL 档位 | `SAT = [58,68,78,88]`，`LIG = [36,44,52,60]`（百分比） |
| 底色 | `u = 4*bgHue`（0,4,…,28 → 0°,45°,…,315°），`S = 12%`，`L = [96,90]` |
| 外框 | `unit = max(1, floor(S/120))`；`fw = frameIdx * unit`；外框与图案间距 = `unit` |
| 留白 | `pad = floor(S*0.08)`（同 GitHub 的 8%） |

**退化规则（必须实现）：**

- 28 个位全为 0（整张空白）：把中心格 `cells[3][3] = 1`；
- 28 个位全为 1（实心方块）：把中心格 `cells[3][3] = 0`；
- 两种情况都只改中心格，仍保持镜像。

发生概率各约 `2^-28`，但规则固定、可复算，不影响其他图案。

### 2.5 视觉熵与碰撞概率表

`n50` = 生日碰撞 50% 所需张数 ≈ `1.177·2^(b/2)`；`pairs/day` = 每天 86,400 张卡的期望重复对数 = `C(86400,2)/2^b`。

| 方案 | 视觉熵 b | n50 | pairs/day（86,400 张/天） |
|---|---|---|---|
| GitHub 原版 5×5（15 图案 + ≈7.2 颜色） | 22.2 | 2,558 | 791 |
| 仅 5×5 图案 | 15.0 | 213 | 113,905 |
| 5×5 + 全部通道（兼容模式，§2.7） | 27.75 | 17,690 | 16.5 |
| 仅 8×8 图案（对照） | 32.0 | 77,163 | 0.87 |
| **推荐：7×7 + 全部通道** | **40.75** | **1,601,083** | **0.00202（约 1 次 / 495 天）** |
| 8×8 + 全部通道（升级选项） | 44.75 | 6,404,333 | 0.00013（约 1 次 / 7,927 天） |
| ID 文本（125 bit） | 125 | 7.68×10^18 | 8.8×10^-29 |

> 注意：这里的“碰撞”指**图案看起来一样**，不是 ID 一样。即使图案撞了，ID 文本仍然不同，验证页也能区分；40.75 bit 是为了让“看图案认卡”这个体验足够可靠。

### 2.6 为什么选用 7×7 而不是 8×8

- 7×7 有中心列，左右镜像后视觉重心稳定，更像 identicon；8×8 是偶数宽，镜像轴在格子之间，块更小（382px 时 8×8 的格宽只有 42px），在卡片上偏碎。
- 7×7 的 28 bit 已把 86,400 张/天的重复压到约 1 次/495 天；再加 4 bit（8×8）只把数字变成 1 次/7,927 天，收益递减。
- 8×8 留作“如果将来卡片放大到 600px 以上”的升级项：`N=8`、独立列 4、图案位 32，其他参数不变；位段整体后移 4 位即可。

### 2.7 5×5 兼容模式（如果设计上必须保持 GitHub 原版外形）

同一套通道、同一套颜色档位，只把网格换成 5×5（独立列 3、图案 15 bit）：

| 通道 | 名义 bit | 视觉保守 |
|---|---|---|
| 图案 5×5 镜像 | 15 | 15 |
| 前景 32 色相 / 4 饱和 / 4 亮度 | 9 | 7.75 |
| 底色 8 族 / 2 明度 | 4 | 3 |
| 外框 4 级 | 2 | 2 |
| **合计** | **30** | **27.75** |

结论：5×5 兼容模式可以做到 27.75 bit，比 GitHub 原版（22.2）好，但达不到“指纹”级别；**推荐只在 ≤96px 的缩略图/水印里用它**，卡片主图案仍用 7×7。

---

## 3. ID 构造：canonical 字节串 → 125 bit → 26 字符

### 3.1 总览

```
数据源字段 ──规范化(TLV)──► canonical 字节串
                                   │
                     SHA-256("PhotoAnchor/id/v3" ‖ 0x00 ‖ canonical)
                                   │
                          取前 16 字节（128 bit）→ 前 125 bit
                                   │
                     Crockford Base32：25 个字符（载荷）
                                   │
                     校验字符 = 载荷整数的值 mod 37
                                   │
                  "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-C"
```

### 3.2 字段表（v3 schema）

字段顺序、标签、精度全部写死。**标签值一旦发布就不能改**；新增数据源只能新增标签并升版本号。

| tag | 字段 | 格式 | 来源（建议） | 示例值 |
|---|---|---|---|---|
| `0x01` | `ts` | 十进制 Unix 秒（UTC，整数） | 本机时钟 / 时间源 | `1797093644` |
| `0x10` | `sh000001` | 定点小数 2 位 | 腾讯行情 `qt.gtimg.cn` | `3629.10` |
| `0x11` | `sz399001` | 定点小数 2 位 | 同上 | `10684.36` |
| `0x12` | `csi000300` | 定点小数 2 位 | 同上 | `3989.75` |
| `0x13` | `hkHSI` | 定点小数 2 位 | 同上 | `22227.41` |
| `0x14` | `ixic` | 定点小数 2 位 | 同上（纳斯达克） | `23587.96` |
| `0x20` | `btcusd` | 定点小数 2 位 | Coinbase / 其他现货 | `48128.51` |
| `0x21` | `usdcny` | 定点小数 4 位 | frankfurter / 行情 | `6.6806` |
| `0x22` | `xauusd` | 定点小数 2 位 | gold-api 等 | `3731.42` |
| `0x23` | `wtiusd` | 定点小数 2 位 | 外盘期货行情 | `77.20` |
| `0x30` | `drand_round` | 十进制整数 | `api.drand.sh/.../public/latest` | `34763426` |
| `0x31` | `drand_randomness` | 64 个小写 hex | 同上 | `73b278…dfb6` |
| `0x40` | `btc_height` | 十进制整数 | `blockstream.info/api/blocks/tip/height` | `979845` |
| `0x41` | `btc_block_hash` | 64 个小写 hex（可选） | blockstream | — |
| `0x50` | `nist_pulse` | 十进制整数 | `beacon.nist.gov/beacon/2.0/pulse/last` | `2060797` |
| `0x51` | `nist_output` | 128 个 hex（可选，512 bit） | 同上 | — |

**为什么 ts 用 Unix 秒而不是 ISO 字符串：** ISO 字符串带时区/格式差异（`2026-12-13T00:40:44+08:00` vs `2026-12-12T16:40:44Z`），不同实现很容易写出不同字节。Unix 秒只有一个整数表示，且天然按 UTC。

### 3.3 规范化（canonicalization）规则

1. **只允许 ASCII 可打印字符**（`0x20`–`0x7e`）；负载一律 UTF-8 编码（ASCII 时逐字节相同）。
2. 整数：十进制，无前导零、无 `+`、无千分位；负数用 `-` 前缀，`-0` 归一化为 `0`。
3. 定点小数：小数点 `.`、固定小数位数、**保留末尾 0**（`3629.10` 不能写成 `3629.1`）；不足补 0，超出按 **half-up** 四舍五入；禁止科学计数法；零写 `0.00` 而不是 `-0.00`。
4. **禁止用二进制浮点数取整**：`48177.305` 在 IEEE-754 里略小于 48177.305，`(48177.305).toFixed(2)` 在 JS 里得到 `"48177.30"`，而正确 half-up 应是 `"48177.31"`。规范化必须在十进制字符串上做（或使用十进制定点库）。示例里的 `48128.51`、`3731.42` 都是这么来的（gold-api 返回 `3731.419922` → 2 位 half-up → `3731.42`）。
5. 小写 hex 统一小写；64/128 位长度固定，不足视为非法。
6. **缺失 = 空负载**：字段仍然出现，`len = 0`（`tag + 00 00`）。这样字段位置稳定，不会因为“今天没取到黄金”而整体错位。
7. 字段按 tag 升序出现，**每个 tag 恰好一次**；未知 tag / 重复 tag / 顺序错误 → 整串非法。
8. 时间只进 `ts`；时区、本地时间、星期几只用于**显示**，绝不参与规范化。
9. 数据源的“取数时刻”如果也要参与，必须单独开 tag（例如 `0x02 ts_source`），不要混进值里。
10. 同一个 canonical 字节串永远得到同一个 ID；**同一秒同一组数据重复生成 = 同一张卡**（幂等，这是设计目标，不是 bug）。

### 3.4 canonical 字节串：带长度前缀的 TLV

**结构：**

```
canonical = ASCII("PhotoAnchor/canon/v3") ‖ 0x00 ‖ record*
record    = tag(1 byte) ‖ len(2 bytes, big-endian) ‖ payload(len bytes)
```

- `len` 用 2 字节大端，**长度前缀彻底消除分隔符歧义**（见下）。
- 负载是 ASCII/UTF-8 字节；`len` 是**字节数**，不是字符数。
- 没有结尾标记；解析到 EOF 为止。

**歧义演示（为什么不能只用 `|` 分隔）：**

```
朴素做法： id|value|at|raw ：
  ["1", "23"]  →  "1|23"
  ["12", "3"]  →  "12|3"        不同字段组合可能拼出同样文本
TLV 做法：
  ["1","23"]   →  ... 01 00 01 31 10 00 02 32 33
  ["12","3"]   →  ... 01 00 02 31 32 10 00 01 33   永远可区分
```

本文示例的 14 个字段，canonical 共 **222 字节**，逐字段 hex（可直接当实现对照）：

```
magic "PhotoAnchor/canon/v3\0"   50 68 6f 74 6f 41 6e 63 68 6f 72 2f 63 61 6e 6f 6e 2f 76 33 00
tag 0x01 len 10                  01 00 0a 31 37 39 37 30 39 33 36 34 34
tag 0x10 len 7                   10 00 07 33 36 32 39 2e 31 30
tag 0x11 len 8                   11 00 08 31 30 36 38 34 2e 33 36
tag 0x12 len 7                   12 00 07 33 39 38 39 2e 37 35
tag 0x13 len 8                   13 00 08 32 32 32 32 37 2e 34 31
tag 0x14 len 8                   14 00 08 32 33 35 38 37 2e 39 36
tag 0x20 len 8                   20 00 08 34 38 31 32 38 2e 35 31
tag 0x21 len 6                   21 00 06 36 2e 36 38 30 36
tag 0x22 len 7                   22 00 07 33 37 33 31 2e 34 32
tag 0x23 len 5                   23 00 05 37 37 2e 32 30
tag 0x30 len 8                   30 00 08 33 34 37 36 33 34 32 36
tag 0x31 len 64                  31 00 40 37 33 62 32 37 38 62 39 34 38 32 38 39 37 63 35 66 30 62 33 66 31 32 62 64 66 37 36 39 30 38 62 66 66 62 64 38 32 36 33 35 63 33 61 33 65 63 66 64 31 30 30 32 34 32 33 38 62 33 33 64 66 62 36
tag 0x40 len 6                   40 00 06 39 37 39 38 34 35
tag 0x50 len 7                   50 00 07 32 30 36 30 37 39 37
```

对应 canonical hex（222 字节，一行）：

```
50686f746f416e63686f722f63616e6f6e2f76330001000a31373937303933363434100007333632392e313011000831303638342e3336120007333938392e373513000832323232372e343114000832333538372e393620000834383132382e3531210006362e36383036220007333733312e343223000537372e323030000833343736333432363100403733623237386239343832383937633566306233663132626466373639303862666662643832363335633361336563666431303032343233386233336466623640000639373938343550000732303630373937
```

### 3.5 域分隔哈希

```
digest128 = SHA-256( ASCII("PhotoAnchor/id/v3") ‖ 0x00 ‖ canonical )[0..15]
```

**为什么加域分隔：** 同一个 canonical 如果被别的协议原样拿去哈希，可能产生“跨协议同 ID”。域分隔串把用途写死，`PhotoAnchor/id/v3` 与 `PhotoAnchor/glyph/v3` 永远不会互相冒充。注意域串和 canonical 之间也有 `0x00`，防止 `"…v3" + "A…"` 与 `"…v3A" + "…"` 拼接歧义。

若要用 HKDF（需要密钥/上下文时）：`PRK = HKDF-Extract(salt="PhotoAnchor/id/v3", ikm=canonical)`，`OKM = HKDF-Expand(PRK, info="", L=16)`。**它与上面的直接 SHA-256 结果不同**，二选一写进规格并锁定；本文参考实现用直接 SHA-256。

本文示例：

```
canonical 长度      222 bytes
digest128          c35284fc31ac9519f6296cd0885aaf7064d36ef4be56efff2db8c39794d479b7
```

### 3.6 125 bit 与 Crockford Base32

Crockford Base32 的字母表（已去掉 I/L/O/U，避免误读）：
`0123456789ABCDEFGHJKMNPQRSTVWXYZ`（32 个符号，每个 5 bit）。

- 16 字节 = 128 bit → 26 个字符（第 26 个字符只含 3 个有效 bit，另 2 bit 是补齐位）。
- 为了把 ID 展示成整齐的 `5-5-5-5-5` 五组、并让 1 位校验覆盖**全部**载荷，本方案取**前 125 bit（25 个字符）**作为载荷，第 26 个字符丢弃。
- 也就是说：**“128 bit 哈希 → 前 125 bit 进入 ID 文本”**。最后 3 bit 仍由哈希产生，只是显示层不用；若坚持展示全部 128 bit，则载荷 26 字符 + 校验 = 27 字符（分组 `6-6-7-7-C`），碰撞概率差别是 2^125 vs 2^128，可忽略。

本文示例：

```
digest128       c35284fc31ac9519f6296cd0885aaf7064d36ef4be56efff2db8c39794d479b7
Base32(128bit)  RD989Z1HNJAHKXH9DK88GPNFE0      ← 26 字符，最后 "0" 只含 3 bit
payload(125bit) RD989Z1HNJAHKXH9DK88GPNFE       ← 25 字符
check           "2"                              ← 见 §3.7
display         RD989-Z1HNJ-AHKXH-9DK88-GPNFE-2
```

**解码规则：**

1. 去掉空格和 `-`，转大写。
2. 数据部分（前 25 个符号）：`I`/`L` → `1`，`O` → `0`（Crockford 的容错规则）；只接受 32 符号表里的字符。
3. 第 26 个符号是校验字符，**不做 I/L/O→1/0 映射**，直接按 37 符号校验表查值。
4. 还原 125-bit 整数后重算校验；不一致即输入有误。

### 3.7 校验字符：载荷值 mod 37

Crockford 官方规范：校验符号 = **数字对 37 取模**（37 是大于 32 的最小素数），并额外提供 5 个只用于校验的符号 `* ~ $ = U`。来源：<https://www.crockford.com/base32.html>

```
checkValue = ( Σ v_k · 32^(24-k) ) mod 37     （v_k 是第 k 个 5-bit 符号值）
checkChar  = "0123456789ABCDEFGHJKMNPQRSTVWXYZ*~$=U"[checkValue]
```

- 37 个校验值 → 约 5.21 bit 的冗余，但它的职责是**检错**，不是熵。
- **检错能力（可证明）**：任一单字符替换，值变化 `δ·32^e`（δ∈±1..±31）。37 是素数、32 与 37 互素，故 `δ·32^e mod 37 ≠ 0` → **全部检出**。相邻换位的变化是 `δ·32^e·(1-32) = -31·δ·32^e`，`-31 mod 37 ≠ 0` → **全部检出**。
- 实测：25 个字符 × 31 种替换 = **775/775 全部检出**；相邻换位 **23/23 全部检出**。
- 代价：约 `(37-32)/37 ≈ 13.5%` 的卡片校验位会落在 `* ~ $ = U` 上（示例里的 `-U` 就是这种情况）。如果 UI 不允许这些符号，备选方案是“单符号 GF(32) 奇偶校验”（同样能检出所有单符号错误），但实现更复杂，本文不展开。

本文示例：`payload = RD989Z1HNJAHKXH9DK88GPNFE`，`mod37 = 2` → 校验字符 `"2"`。

### 3.8 展示分组与解析

```
RD989-Z1HNJ-AHKXH-9DK88-GPNFE-2
└─5─┘ └─5─┘ └─5─┘ └─5─┘ └─5─┘ └1┘
载荷 25 字符（125 bit）        校验
```

- 分组只是展示；解析时忽略 `-`。
- 建议 UI 把最后 1 位校验字符用不同颜色/分隔显示，避免用户把它当成载荷的一部分。
- 卡片/JSON 里同时存 `id`（带连字符）和 `check`，方便验证页直接比对。

### 3.9 碰撞概率与“熵从哪来”

**ID 的碰撞概率由 SHA-256 输出长度决定，而不是由输入熵决定。** 只要两个 canonical 字节串不同，哈希输出就可视为独立均匀，碰撞概率 ≈ `2^-125`：

- 生日 50%：`n50 ≈ 1.177·2^62.5 ≈ 7.68×10^18` 张；
- 86,400 张/天：`C(86400,2)/2^125 ≈ 8.8×10^-29`（可以当作 0）。

输入熵只决定“实际会出现多少种不同的 canonical”，不影响哈希碰撞：

| 输入 | 每天/每 round 的熵（估算） | 说明 |
|---|---|---|
| `ts`（秒） | 16.4 bit/天 | 一天 86,400 秒 |
| 指数收盘 | 每天 1 次，约 10 bit/天 | 5 个指数高度相关 |
| 24h 市场（BTC/USD、汇率、黄金、原油） | 连续值，2–4 位小数 | 同一秒内变化很小，主要贡献“不同秒不同值” |
| drand randomness | **256 bit / round（3 秒）** | 只要取到，单这一个源就保证 ≥128 bit 的哈希输入熵 |
| NIST pulse output | 512 bit / 60 秒 | 可选，同理 |
| BTC 区块高度 | 约 9 bit / 天（144 块） | 只当交叉校验，不指望它提供熵 |

结论：**有 drand 时，ID 的输入熵 ≥128 bit，125-bit 输出是满的；drand 失败时，`ts + 市场值` 仍能保证“不同秒不同 canonical”，而哈希碰撞依旧 ≈2^-125（因为 canonical 不同）。** 真正要担心的不是 ID 碰撞，而是“数据源取到的是不是同一时刻的值”——那是 task-1 数据源文档要解决的问题。

另外：如果同一秒、同一组数据被生成两次，ID 相同、图案相同，这是**幂等**，不是碰撞；卡片本来就应该“同样的输入 = 同样的卡”。

### 3.10 验证页算法（伪代码）

```
输入：proof.json（canonical、items、id、check、hash）
1. 用 items 按 §3.3/§3.4 重建 canonical；与 proof.canonical 逐字节比较
2. digest = SHA-256("PhotoAnchor/id/v3" ‖ 00 ‖ canonical)[0..16]
3. payload = Base32(digest)[0..25]；check = payload mod 37
4. 与 proof.id 的 25 位载荷、proof.check 比较
5. glyphSeed = SHA-256("PhotoAnchor/glyph/v3" ‖ 00 ‖ ASCII(payload+check))
6. 按 §2.4/§4 重绘图案，与 proof 里记录/展示的图案逐格比较（或比像素 SHA-256）
```

“第三方独立验证”的边界：任何人都能用同样的原始接口值重放第 1–6 步；值本身是否真实，要靠数据源签名（drand/NIST）或行情存档交叉核对——这超出本文范围。

---

## 4. 确定性渲染（Canvas 与 Pillow 逐像素一致）

### 4.1 常量表（v3）

| 常量 | 值 | 说明 |
|---|---|---|
| `SCHEME` | `PhotoAnchor/card/v3` | 版本号；任何参数/字段变化必须升版本 |
| `CANON_MAGIC` | `PhotoAnchor/canon/v3` | canonical 头 |
| `ID_DOMAIN` | `PhotoAnchor/id/v3` | 哈希域分隔 |
| `GLYPH_DOMAIN` | `PhotoAnchor/glyph/v3` | 图案种子域 |
| `N` | 7 | 网格 |
| `UNIQUE_COLS` | 4 | 独立列数 |
| `SAT` | `[58,68,78,88]` | 前景饱和度（%） |
| `LIG` | `[36,44,52,60]` | 前景亮度（%） |
| `BG_L` | `[96,90]` | 底色明度（%） |
| `BG_S` | 12 | 底色饱和度（%） |

### 4.2 整数几何（S = 图案正方形边长，单位 px）

```js
pad   = Math.floor(S * 0.08);
cell  = Math.floor((S - 2 * pad) / 7);
grid  = 7 * cell;
origin= Math.floor((S - grid) / 2);
unit  = Math.max(1, Math.floor(S / 120));      // 外框的“像素单位”
fw    = frameIdx * unit;                       // 外框粗细：0/1/2/3 级
GAP   = 2 * Math.max(1, Math.floor(S / 192));  // 单元格间隙（偶数）
off   = GAP / 2;
block = cell - GAP;                            // 每个块的边长
```

- 底色：`fillRect(0, 0, S, S, bg)`
- 外框（`fw > 0` 时，4 个矩形拼成一个空心方框，**不要用 stroke**，避免抗锯齿）：
  ```js
  x0   = origin - unit - fw;
  side = grid + 2 * (unit + fw);
  top:    (x0, x0, side, fw)
  bottom: (x0, x0 + side - fw, side, fw)
  left:   (x0, x0 + fw, fw, side - 2 * fw)
  right:  (x0 + side - fw, x0 + fw, fw, side - 2 * fw)
  ```
- 每个 `cells[r][c] === 1` 的块：
  ```js
  x = origin + c * cell + off;
  y = origin + r * cell + off;
  fillRect(x, y, block, block, fg);
  ```

**S = 382（卡片主图案，放在 450px 圆角面板内、四周各留 34px）时的实测值：**

```
pad=30  cell=46  grid=322  origin=30  unit=3  fw=3  GAP=2  off=1  block=44
外框：x0 = 30-3-3 = 24，side = 322+2*(3+3) = 334  → 占据 [24,357]²
```

**S = 240（小尺寸/水印）时：** `pad=19 cell=28 grid=196 origin=22 unit=2 fw=2 GAP=2 off=1 block=26`。

> 注意：`pad` 只是用来算 `cell`；真正的外边距是 `origin`（S=382 时是 30，S=450 时是 36）。这正是 GitHub/`identicon.js` 的取整方式，保证不同尺寸下图案比例稳定。

### 4.3 整数 HSL → RGB（JS 与 Python 必须逐位一致）

图案只用离散的 `(u, s, l)`：

- 前景：`u = hueIdx`（0..31，每档 11.25°），`s ∈ SAT`，`l ∈ LIG`；
- 底色：`u = 4*bgIdx`（0,4,…,28），`s = 12`，`l ∈ BG_L`。

令 `H = 11.25u°`，则 `H/60 = 3u/16`。用纯整数运算：

```js
q      = 3 * u;                       // 0..93
sector = (q / 16) | 0;                // 0..5
t      = q % 16;                      // 0..15
cNum   = s * (100 - Math.abs(2*l - 100));
mNum   = 200 * l - cNum;
term   = (sector & 1) ? (16 - t) : t;
maxN   = 16 * (2*cNum + mNum);
xN     = 2 * cNum * term + 16 * mNum;
zeroN  = 16 * mNum;
to8(n) = Math.max(0, Math.min(255, Math.floor((2 * 255 * n + 320000) / 640000)));  // round(255n/320000)
```

通道顺序：

| sector | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| (R,G,B) | (max,x,zero) | (x,max,zero) | (zero,max,x) | (zero,x,max) | (x,zero,max) | (max,zero,x) |

推导要点：`C = (1-|2L-1|)·S = cNum/10000`，`m = L - C/2 = mNum/20000`，`X = C·(sector 偶 ? t : 16-t)/16`；把三项都化成 `/320000` 的分母后，`round(255·n/320000)` 用整数除法一次完成。**不要用浮点 `Math.round`，也不要用 `colorsys` 默认的浮点实现**——不同语言在 0.5 边界上可能差 1。

Python 等价写法：

```python
def to8(n):
    return max(0, min(255, (2 * 255 * n + 320000) // 640000))

def hsl(u, s, l):
    q = 3 * u
    sector, t = divmod(q, 16)
    c_num = s * (100 - abs(2 * l - 100))
    m_num = 200 * l - c_num
    term = (16 - t) if (sector & 1) else t
    C = to8(16 * (2 * c_num + m_num))
    X = to8(2 * c_num * term + 16 * m_num)
    M = to8(16 * m_num)
    return [[C, X, M], [X, C, M], [M, C, X], [M, X, C], [X, M, C], [C, M, X]][sector]
```

**验证证据：** 32 档色相 × 4 档饱和 × 4 档亮度 = 512 种前景组合，整数公式与 Python `colorsys.hls_to_rgb` 的 8 位结果**最大差值 = 0**；底色 8×2 组合同样一致。

### 4.4 绘制顺序与像素规则

1. 建 `S×S` 的 RGBA 缓冲（`Uint8ClampedArray`/Pillow `RGB`），**alpha 全 255**；
2. 全屏填底色；
3. 画外框（4 个矩形，前景色）；
4. 画所有 `1` 块（前景色）；
5. 顺序 2→3→4 或 2→4→3 均可（外框与块不重叠，中间隔着 `unit` px）。

**硬性约束：**

- 所有坐标/尺寸必须是整数；**不要**出现 `cell = (450-68)/5 = 76.4` 这种小数（当前原型就是这么画的，`fillRect` 会自动抗锯齿，导致不同浏览器/不同语言像素不一致）。
- 不要用 `stroke`、`shadowBlur`、`globalAlpha`、圆角、渐变；
- 图案正方形内不要放文字/网格辅助线/噪点（它们不属于图案，会破坏像素比对）；
- 若卡面需要圆角面板：让**图案 = 382×382 的正方形**，圆角面板（450×450、r≈22）画在它外面一圈 34px 的“装饰环”里，验证时只比对 382×382 区域。
- 导出大图时**按目标尺寸重新渲染**（同一套整数公式），不要用 CSS 缩放后截图；`devicePixelRatio > 1` 时按物理像素尺寸渲染。

### 4.5 Canvas 推荐写法（putImageData，最稳）

```js
// draw() 见 §5；put(x,y,w,h,rgb) 是“填充矩形”的回调
const S = 382;
const buf = new Uint8ClampedArray(S * S * 4);
draw(S, cells, fg, bg, frameIdx, (x, y, w, h, c) => {
  for (let j = y; j < y + h; j++) {
    for (let i = x; i < x + w; i++) {
      const o = (j * S + i) * 4;
      buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; buf[o + 3] = 255;
    }
  }
});
ctx.putImageData(new ImageData(buf, S, S), 0, 0);
```

如果非要用 `fillRect`：只传整数坐标，并且**不要** `Math.ceil`（会重叠 1px）；但 `putImageData` 能绕开浏览器色彩管理/抗锯齿差异，是跨语言复现的首选。

### 4.6 Pillow 逐像素复现

```python
from PIL import Image, ImageDraw

def paint(S, cells, fg, bg, frame_idx):
    pad = int(S * 0.08)
    cell = (S - 2 * pad) // 7
    grid = 7 * cell
    origin = (S - grid) // 2
    unit = max(1, S // 120)
    fw = frame_idx * unit
    gap = 2 * max(1, S // 192)
    off, block = gap // 2, cell - gap

    im = Image.new("RGB", (S, S), tuple(bg))
    dr = ImageDraw.Draw(im)

    def rect(x, y, w, h, c):
        # Pillow 的 rectangle 是闭区间；JS 的 fillRect 是 [x, x+w)
        dr.rectangle([x, y, x + w - 1, y + h - 1], fill=tuple(c))

    if fw > 0:
        x0 = origin - unit - fw
        side = grid + 2 * (unit + fw)
        rect(x0, x0, side, fw, fg)
        rect(x0, x0 + side - fw, side, fw, fg)
        rect(x0, x0 + fw, fw, side - 2 * fw, fg)
        rect(x0 + side - fw, x0 + fw, fw, side - 2 * fw, fg)

    for r in range(7):
        for c in range(7):
            if cells[r][c]:
                rect(origin + c * cell + off, origin + r * cell + off, block, block, fg)
    return im
```

### 4.7 一致性证据

本文示例（§5 的数据）：

| 尺寸 | JS 像素数组 SHA-256 | Pillow 像素数组 SHA-256 | 结果 |
|---|---|---|---|
| 382×382 | `60c9a1951d7eeb70d4bcac9c6f5d5f8d17965446259119662b5e086d0c214f56` | 同左 | 逐字节相同 |
| 240×240 | `bf06fa44fa2605108c2284d8fd2adab125705c96520a43bddaa07d46bf42246b` | 同左 | 逐字节相同 |

注意：这里比的是**解压后的 RGBA 像素数组**，不是 PNG 文件哈希（PNG 编码器不同，文件哈希必然不同；像素哈希才是“确定性”的正确判据）。

### 4.8 确定性坑清单

- ❌ 用 `Math.random()` / `crypto.getRandomValues()`（全流程禁止）；
- ❌ 用 `Date.prototype.toLocaleString`、`Intl`、`getTimezoneOffset` 参与哈希；
- ❌ 用浮点数 `toFixed()` 做定点（见 §3.3 的 48177.305 例子）；
- ❌ 用 `ctx.stroke()` 画格子边（抗锯齿）；
- ❌ 让浏览器缩放/DPR 改变图案（按物理像素重绘）；
- ❌ 用 CSS `transform: scale()` 后的截图做验证；
- ❌ 对官方 GitHub identicon PNG 做逐像素比对（它有 1px 描边溢出）；
- ✅ 时间只取一次 `Math.floor(Date.now()/1000)`，之后全部用这个整数；
- ✅ 所有颜色用 §4.3 的整数公式；
- ✅ 验证时比“格子矩阵”或“像素 SHA-256”，不比 PNG 文件。

---

## 5. 参考实现（Node 直接可跑）

> 单文件、零依赖（只用 Node 自带 `crypto`）。`draw()` 在 Node 里用空回调即可（图案矩阵已经打印）；浏览器里把最后一个回调换成 `ctx.fillRect` 即可。
> 去掉注释/空行约 40 行；示例输入就是本文的示例快照（写于 2026-12-12 16:40:44 UTC = 北京时间 2026-12-13 00:40:44）。

```js
const crypto = require('crypto');
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', CHK = '0123456789ABCDEFGHJKMNPQRSTVWXYZ*~$=U';
const sha = b => crypto.createHash('sha256').update(b).digest();
const F = [ [0x01,'1797093644'],[0x10,'3629.10'],[0x11,'10684.36'],[0x12,'3989.75'],
  [0x13,'22227.41'],[0x14,'23587.96'],[0x20,'48128.51'],[0x21,'6.6806'],
  [0x22,'3731.42'],[0x23,'77.20'],[0x30,'34763426'],
  [0x31,'73b278b9482897c5f0b3f12bdf76908bffbd82635c3a3ecfd10024238b33dfb6'],
  [0x40,'979845'],[0x50,'2060797'] ];
const canon = Buffer.concat([Buffer.from('PhotoAnchor/canon/v3\0'), ...F.map(([t, v]) => {
  const b = Buffer.from(v), h = Buffer.alloc(3); h[0] = t; h.writeUInt16BE(b.length, 1);
  return Buffer.concat([h, b]); })]);
const digest = sha(Buffer.concat([Buffer.from('PhotoAnchor/id/v3\0'), canon]));
const b32 = b => { let o = '', a = 0, n = 0;
  for (const x of b) { a = (a << 8) | x; n += 8; while (n >= 5) { o += B32[(a >>> (n - 5)) & 31]; n -= 5; } }
  return n ? o + B32[(a << (5 - n)) & 31] : o; };
const payload = b32(digest.subarray(0, 16)).slice(0, 25);              // 125 bit
const check = CHK[payload.split('').reduce((r, c) => (r * 32 + B32.indexOf(c)) % 37, 0)];
const full = payload + check;
const shown = [0, 5, 10, 15, 20].map(i => payload.slice(i, i + 5)).join('-') + '-' + check;
const g = sha(Buffer.concat([Buffer.from('PhotoAnchor/glyph/v3\0'), Buffer.from(full)]));
const bit = i => (g[i >> 3] >> (7 - (i & 7))) & 1, read = (s, n) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | bit(s + i); return v; };
const cells = Array.from({ length: 7 }, (_, r) => Array.from({ length: 7 }, (_, c) => c < 4 ? read(r * 4 + c, 1) : 0));
for (let r = 0; r < 7; r++) for (let c = 4; c < 7; c++) cells[r][c] = cells[r][6 - c];
const filled = cells.flat().reduce((a, b) => a + b, 0);
if (filled === 0) cells[3][3] = 1; if (filled === 49) cells[3][3] = 0;
const SAT = [58, 68, 78, 88], LIG = [36, 44, 52, 60], BG = [96, 90];
const rnd = (n, d) => Math.floor((2 * n + d) / (2 * d));
function hsl(u, s, l) {
  const q = 3 * u, sec = (q / 16) | 0, t = q % 16;
  const c = s * (100 - Math.abs(2 * l - 100)), m = 200 * l - c, x = (sec & 1) ? 16 - t : t;
  const v = n => Math.max(0, Math.min(255, rnd(255 * n, 320000)));
  const C = v(16 * (2 * c + m)), X = v(2 * c * x + 16 * m), M = v(16 * m);
  return [[C, X, M], [X, C, M], [M, C, X], [M, X, C], [X, M, C], [C, M, X]][sec];
}
const fg = hsl(read(28, 5), SAT[read(33, 2)], LIG[read(35, 2)]);
const bg = hsl(read(37, 3) * 4, 12, BG[read(40, 1)]), frameIdx = read(41, 2);
function draw(S, cells, fg, bg, frameIdx, put) {
  const pad = Math.floor(S * 0.08), cell = Math.floor((S - 2 * pad) / 7), grid = 7 * cell, o = Math.floor((S - grid) / 2);
  const u = Math.max(1, Math.floor(S / 120)), fw = frameIdx * u;
  const gap = 2 * Math.max(1, Math.floor(S / 192)), off = gap / 2;
  put(0, 0, S, S, bg);
  if (fw > 0) { const x = o - u - fw, side = grid + 2 * (u + fw);
    put(x, x, side, fw, fg); put(x, x + side - fw, side, fw, fg);
    put(x, x + fw, fw, side - 2 * fw, fg); put(x + side - fw, x + fw, fw, side - 2 * fw, fg); }
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++)
    if (cells[r][c]) put(o + c * cell + off, o + r * cell + off, cell - gap, cell - gap, fg);
}
console.log('canonical bytes', canon.length);
console.log('digest         ', digest.toString('hex'));
console.log('ID             ', shown);
console.log('payload        ', payload, ' check', check);
console.log('glyph params   ', JSON.stringify({ hue: read(28,5), sat: read(33,2), light: read(35,2), bgHue: read(37,3), bgTone: read(40,1), frame: frameIdx }));
console.log('fg / bg        ', fg, bg);
console.log('grid (1=fg)    ');
cells.forEach(r => console.log('  ', r.map(v => v ? '1' : '0').join(' ')));
// 浏览器：draw(382, cells, fg, bg, frameIdx, (x,y,w,h,c)=>{ctx.fillStyle=`rgb(${c})`;ctx.fillRect(x,y,w,h)});
```

**实际运行结果（Node v22.23.2）：**

```
canonical bytes 222
digest          c35284fc31ac9519f6296cd0885aaf7064d36ef4be56efff2db8c39794d479b7
ID              RD989-Z1HNJ-AHKXH-9DK88-GPNFE-2
payload         RD989Z1HNJAHKXH9DK88GPNFE  check 2
glyph params    {"hue":26,"sat":2,"light":0,"bgHue":0,"bgTone":0,"frame":1}
fg / bg         [ 146, 20, 163 ] [ 246, 244, 244 ]
grid (1=fg)
   1 1 0 0 0 1 1
   0 1 0 0 0 1 0
   0 0 1 1 1 0 0
   1 1 0 0 0 1 1
   1 1 0 0 0 1 1
   0 0 0 1 0 0 0
   0 0 1 1 1 0 0
```

图案（`█` = 前景块，`·` = 底色；方块之间有 2px 间隙，这里用空格示意）：

```
█ █ · · · █ █
· █ · · · █ ·
· · █ █ █ · ·
█ █ · · · █ █
█ █ · · · █ █
· · · █ · · ·
· · █ █ █ · ·
```

图案的视觉参数：`hueIdx=26`（292.5°）、`satIdx=2`（78%）、`lightIdx=0`（36%）→ 前景 `rgb(146,20,163)`；`bgHue=0`、底色明度档 0（96%）、S=12% → 底色 `rgb(246,244,244)`；`frameIdx=1` → 外框 3px（S=382 时）；填充 21/49 格。

---

## 6. 测试向量与验收清单

### 6.1 测试向量（v3，示例快照）

| # | 变更 | digest（前 16 字节） | ID 展示 | 校验 |
|---|---|---|---|---|
| V0 | 基准（§5） | `c35284fc31ac9519f6296cd0885aaf70` | `RD989-Z1HNJ-AHKXH-9DK88-GPNFE-2` | `2` |
| V1 | `ts + 1`（`1797093645`） | `3a2b5ae034ecbef86105a8137cb27e71` | `78NNN-R1MXJ-ZFGR8-5N09Q-SCKYE-J` | `J` |
| V2 | `xauusd` 缺失（`0x22` 空负载） | `9ffb40ebaf9f9f6837d2036efc1e807f` | `KZXM1-TXFKY-FPGDY-J0DQF-R7M0F-C` | `C` |
| V3 | `wtiusd = -5.00` | `785af07f7e072dbb14576185058e6f91` | `F1DF0-ZVY0W-PVP52-QC62G-B3KFJ-U` | `U` |

- V0 → V1 只改了 `ts` 一个十进制位，128 bit 里有 **60 bit** 翻转（符合雪崩）；
- V2 证明“缺测字段保留 `len=0` 记录”仍可稳定复算；
- V3 证明负数、以及校验字符落在 `U`（特殊符号）时也正常工作。

### 6.2 验收清单

- [ ] 同一份 canonical 跑两次 → ID/图案完全相同；
- [ ] `Math.random` / `getRandomValues` 在算法链路里不存在；
- [ ] 颜色全部由 §4.3 整数公式得到（512 种组合与 `colorsys` 最大差 0）；
- [ ] 图案矩阵来自 ID 文本（25 载荷 + 校验），不依赖生成时的内存状态；
- [ ] 7×7 矩阵左右镜像：`cells[r][c] === cells[r][6-c]`；
- [ ] JS 渲染 S=382 / 240 的 RGBA 像素 SHA-256 与 Pillow 完全一致；
- [ ] 校验字符：25 个符号的 775 种单字符替换全部检出；相邻换位全部检出；
- [ ] 单字符改 canonical → digest 雪崩（约 50% bit 翻转）；
- [ ] 卡片上不出现 `I/L/O/U` 作为载荷符号（Crockford 表已排除）；
- [ ] 时间只取一次 Unix 秒；时区/星期只用于显示；
- [ ] 卡面文案里的“来源 + 取数时刻”与实际字段一致（可复算）。

---

## 7. 与仓库当前原型 `assets/cardcore.js` 的差异（迁移清单）

当前 `assets/cardcore.js`（`PhotoAnchor/card/v2`）已经能把卡片跑通，但它的 ID/图案规格与本设计不一致。建议按 v3 一次性升级：

| 项 | 当前原型 | v3 设计 |
|---|---|---|
| scheme | `PhotoAnchor/card/v2` | `PhotoAnchor/card/v3` |
| canonical | `SCHEME\ntime=ISO\nid|value|at|raw\n…`，`|`/`\n` 无转义 | TLV（tag + u16 长度 + 负载），UTF-8，字段按 tag 升序 |
| 哈希 | `SHA-256(canon)` | `SHA-256("PhotoAnchor/id/v3"‖0x00‖canon)` |
| 载荷 | `crockford(h[0:16])[:25]`（125 bit） | 同 25 字符，但来自域分隔哈希（125 bit） |
| 校验 | `CROCK[h[16] & 31]`（5 bit 哈希字节，无检错保证） | `payload mod 37`（37 符号表；全部单字符错误可检出） |
| 展示 | 5-5-5-5-5-1 | 不变 |
| 网格 | 5×5，15 bit | 7×7，28 bit |
| 颜色 | 色相 8 bit，饱和固定 0.62，亮度 3 bit（0.40–0.645），底色 4 选 1 | 色相 5 bit（32 档），饱和 2 bit，亮度 2 bit，底色 8×2，外框 2 bit |
| 几何 | `cell=(450-68)/5=76.4`，`fillRect(..., Math.ceil(cell))`（小数坐标 + 抗锯齿） | 全整数公式 + 2px 单元格间隙 + 可选外框 |
| 绘制 | `ctx.fillRect` 直接画 | 纯像素缓冲 + `putImageData`（图案 382×382） |
| 圆角面板 | 450×450、r=22，图案直接铺满 | 图案 382×382 居中，圆角面板是外面 34px 的装饰环 |
| 视觉熵（宣称） | 注释写“~28 bit”（按名义算） | 名义 43 bit / 视觉 40.75 bit（可复核） |

**最小改动顺序：**

1. 在 `cardcore.js` 里加 `canon(fields)`（TLV）、`idv3(canon)`、`check37(payload)`、`glyph(full)`；
2. 把卡片绘制换成 7×7 的 `draw(S, cells, fg, bg, frameIdx, put)`，图案区域 382×382；
3. 保留 `PHOTOANCHOR` 的 PNG `tEXt` 方案，proof 里存 `canonical`、`id`、`check`、`digest`、`items`；
4. 验证页按 §3.10 重算；
5. 旧 v2 的卡不迁移（或保留只读展示），v3 重新发卡。

---

## 附录 A：官方 GitHub identicon 实测原始数据

抓取方式：`https://identicons.github.com/<login>.png`，Pillow 统计；14 个样本。

| login | fg RGB | H | S | L | 填充数 |
|---|---|---|---|---|---|
| akashs | (216,123,142) | 347.7 | 54.4 | 66.5 | 10 |
| brynary | (108,106,198) | 241.3 | 44.7 | 59.6 | 10 |
| defunkt | (185,143,222) | 271.9 | 54.5 | 71.6 | 15 |
| dhh | (199,118,105) | 8.3 | 45.6 | 59.6 | 9 |
| ezmobius | (117,216,82) | 104.3 | 63.2 | 58.4 | 11 |
| ivey | (202,92,146) | 330.5 | 50.9 | 57.6 | 14 |
| jasonlong | (131,214,167) | 146.0 | 50.3 | 67.6 | 22 |
| mbleigh | (217,115,224) | 296.1 | 63.7 | 66.5 | 7 |
| mojombo | (212,108,129) | 347.9 | 54.7 | 62.7 | 17 |
| pjhyett | (199,199,86) | 60.0 | 50.2 | 55.9 | 16 |
| schacon | (218,156,202) | 315.5 | 45.6 | 73.3 | 12 |
| sferik | (193,101,221) | 286.0 | 63.8 | 63.1 | 9 |
| tenderlove | (120,120,216) | 240.0 | 55.2 | 65.9 | 12 |
| wycats | (139,229,136) | 118.1 | 64.1 | 71.6 | 10 |

统计：尺寸 420×420（14/14）；颜色数 2（14/14）；背景 `(240,240,240)`（14/14）；左右镜像（14/14）；H 8.3–347.9，S 44.7–64.1，L 55.9–73.3。

## 附录 B：参考链接

1. GitHub Blog, *Identicons!*（2013-08-14）— <https://github.blog/news-insights/company-news/identicons/>
2. Stewart Lord, `identicon.js` v2.3.3 — <https://github.com/stewartlord/identicon.js>
3. Pydenticon 算法文档 — <https://pydenticon.readthedocs.io/en/0.3/algorithm.html>
4. Jdenticon 源码（iconGenerator / configuration）— <https://github.com/dmester/jdenticon>
5. Don Park, 原始 Identicon（canvas 实现）— <https://github.com/donpark/identicon>
6. Crockford, *Base 32*（校验符号 mod 37）— <https://www.crockford.com/base32.html>
7. 官方 identicon PNG 端点示例 — <https://identicons.github.com/jasonlong.png>

---

*文档版本：v3 设计稿 · 参考实现与像素哈希已在 Node v22.23.2 + Python 3.12 / Pillow 12.3.0 下复核。*
