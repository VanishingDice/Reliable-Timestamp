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

## 目录

```
index.html            卡片生成器（纯前端）
verify.html           验证页
assets/cardcore.js    核心算法：SHA-256 / 规范化 / ID / identicon / PNG tEXt
research/             数据源与算法调研
tools/shot.mjs        无头 Chrome 截图 / 导出成品 PNG（开发用）
demo/card.png         示例卡片（含 PNG tEXt 证明，可直接拖进验证页）
```

## 开发

```bash
# 用无头 Chrome 拍一张卡片（需要本机有 Chrome/Edge）
node tools/shot.mjs "file:///<项目路径>/index.html?shot=1" demo/card.png 1080 1560

# 导出带 tEXt 证明的真实 PNG
node tools/shot.mjs "file:///<项目路径>/index.html?shot=1" demo/card.png 1080 1560 export
```

`?shot=1` 会隐藏页面外壳，只留 1080×1560 的卡片画布。

## 待办

- [ ] 页脚换成真实仓库地址
- [ ] 卡片角落加二维码，扫码直达 `verify.html?p=<id>`
- [ ] 接 RFC3161（`rfc3161.ai.moda` 实测可用）给「生成动作」本身出证
- [ ] 闭市时段自动隐藏行情行，只留 A 级信标
- [ ] 历史卡片归档与检索（按 ID 查）
