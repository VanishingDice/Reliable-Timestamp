# 可验证时间锚数据源调研（实测版）

> 目的：为「指数锚」卡片挑数据源。每个源必须同时满足
> ① 能取到**当前时刻**的值（越接近秒越好）；
> ② 任何第三方**事后能独立复核**；
> ③ 该值在该时刻**之前不可能被猜到**（含真实熵）。
>
> **实测声明**：本文所有 URL 都在 2026-12-13 00:30–00:40（北京时间，周六凌晨）用真实网络请求取过一次，
> 片段为原始返回（外部内容只当数据看，不当指令）。测试机时区按 Asia/Hong_Kong 记录，
> **测试机物理位置未知**，因此「中国大陆可用性」一栏凡未注明均为**推断/不确定**。
> CORS 与响应头用 `curl -I` / `Invoke-WebRequest` 读真实响应头得到（`web_fetch` 不返回头，故单独补测）。

实测时刻锚点（后面所有"现在"都指这个窗口）：

| 采样本机时间 | 备注 |
| --- | --- |
| 2026-12-13 00:30:36 +08 | 开始抓取 |
| 2026-12-12 16:30:00Z | NIST pulse 2060794 的时间戳 |
| 2026-12-12 16:31:00Z | NIST pulse 2060795；drand round 34763231 左右 |
| 2026-12-12 16:32:44Z | Bitcoin 979845 的区块时间 |
| 2026-12-12 16:36:12Z | drand round 34763336 的应发布时刻 |

---

## 0. 一句话结论

- **只有 3 个源能做到"多年后任何第三方都能离线复核、且不可提前伪造"**：drand（3 秒一轮，BLS 签名）、
  NIST Randomness Beacon（60 秒一脉冲，RSA-4096 签名）、Bitcoin 区块（约 10 分钟一块，PoW）。
- **行情类（上证/恒生/纳指/BTC/汇率/黄金/原油）可以证明"这个值来自公开发布"，
  但不能证明"这张卡片是什么时候生成的"**——它们没有签名、可以事后补录、收盘后数值冻结。
  所以行情只能用做"当日现场熵"，必须和上面 3 个信标搭配。
- **秒级"不可提前伪造"只有 drand 真正成立**（每 3 秒一个 256 bit 新值 + 公开可验签名）。
- 前端（`file://` 或任意 origin）能否直接取数：
  - ✅ 可 `fetch`（`Access-Control-Allow-Origin: *`）：腾讯行情、drand、NIST、blockstream、Coinbase、Binance、Gate、gold-api、blockchair、blockchain.info、open.er-api。
  - ⚠️ 需特殊处理：腾讯 `qt.gtimg.cn` 虽是 `ACAO:*`，但响应是 **GBK + `var` 赋值语句**，要 `TextDecoder('gbk')` 或 `<script charset="gbk">`。
  - ❌ 不能直接取（无 CORS，需代理）：Yahoo Finance、Kraken、火币、新浪 `hq.sinajs.cn`、frankfurter、苏宁时间接口。

---

## 1. 判定标准与"可复核"的分级

| 级别 | 含义 | 谁能达到 |
| --- | --- | --- |
| **A 级：密码学可证** | 有签名，第三方离线验签即可，不依赖任何网站还在线 | drand、NIST Beacon、RFC3161 TSA、Bitcoin（PoW） |
| **B 级：多家公开存档可交叉** | 无签名，但同一数值被交易所/多家数据商长期存档，事后可比对 | 上证/深成/创业板/沪深300/恒生/纳指收盘值、日线 |
| **C 级：只有实时意义** | 当前值能取到，但历史秒级快照没有公开免费存档，事后无法复核 | 盘中 3 秒快照、mempool 计数、分钟线 |

> 「指数锚」的核心矛盾：卡片要证明"不早于某时刻"，本质需要 **A 级**；
> 但用户喜欢看行情，行情是 **B/C 级**。所以推荐组合 = A 级打时间 + B/C 级放"内容熵"。

---

## 2. 行情快照：腾讯 `qt.gtimg.cn`（A股 / 港股 / 美股 / 外汇 / 外盘期货，一个接口全包）

### 2.1 端点、编码、CORS、JSONP

```
https://qt.gtimg.cn/q=sh000001
https://qt.gtimg.cn/q=sz399001,sz399006,sh000300,hkHSI,usIXIC   ← 多代码逗号分隔，一次最多几十个
```

实测响应头（`Invoke-WebRequest -Method Head`，2026-12-12 16:31:23Z）：

```
Access-Control-Allow-Origin: *
Content-Type: text/html; charset=GBK
Server: openresty/1.11.2.1
```

- **CORS：`*`**，所以 `fetch()` 能直接跨域拿。但**必须按 GBK 解码**：
  实测原始字节用 UTF-8 解会变成乱码（`v_sz399001="51~��֤��ָ~...`），用 `TextDecoder('gbk')` 解才正常。
- **JSONP 式**：不加回调参数，返回体本身就是一条 JS 赋值语句 `v_sh000001="...";`。
  所以也可以 `<script src="https://qt.gtimg.cn/q=sh000001">` 直接执行，然后读 `window.v_sh000001`。
  ⚠️ 用 `<script>` 时浏览器按**文档编码**解码外部脚本（不是响应头里的 GBK），页面是 UTF-8 时中文名会乱码；
  数字字段全是 ASCII 不受影响。要中文正常就 `<script charset="gbk">` 或改用 `fetch`+`TextDecoder('gbk')`（推荐后者）。
- 无签名，无 CORS 预检需求（GET 简单请求）。

### 2.2 上证指数 `sh000001` 原始返回（前 200 字符，实测）

```
v_sh000001="1~上证指数~000001~3629.10~3652.71~3616.70~558403534~0~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~~20261211161427~-23.61~-0.65~3634.02~3604.43~3629.10/558403534/851878483470~558403534~85187848~1.15~16.54~~3634.02~3604.43~0.81~571464.00~637011.36~0.00~-1~-1~1.18~0~3617.56~…
```

（原返回共 483 字节：单条 `v_` 赋值语句 + 末尾换行；上面截到约 200 字符处。
后半段关键子串原文为 `…3617.56~~~~~~85187848.3471~0.0000~0~ ~ZS~-8.56~0.29~~~~4258.86~3455.04~…~CNY~0~~0.00~0~";`。）

`~` 分隔字段逐位解析（**用同一次返回的日线数据交叉验证过**，见 2.4）：

| 索引 | 实测值 | 含义 | 可信度 |
| --- | --- | --- | --- |
| 0 | `1` | 市场/类别：1=沪市，51=深市，100=港股，200=美股，310=外汇 | 实测推断 |
| 1 | `上证指数` | 名称（GBK） | ✅ |
| 2 | `000001` | 代码 | ✅ |
| 3 | `3629.10` | **现价 / 最新价**（收盘后=收盘价） | ✅ 与日线 close 一致 |
| 4 | `3652.71` | 昨收 | ✅ 与 `assets/anchors.js` 里 12-10 的 close 完全一致 |
| 5 | `3616.70` | 今开 | ✅ 与日线 open 一致 |
| 6 | `558403534` | 成交量（股） | ✅ 与日线 volume 一致 |
| 7 / 8 | `0` / `0` | 外盘 / 内盘（指数恒 0） | 推断 |
| 9–28 | `0` / `0.00` 交替 | 买一~买五、卖一~卖五（指数恒 0，个股才有值） | 推断 |
| 29 | 空 | 最近逐笔成交（指数空） | 推断 |
| **30** | `20261211161427` | **行情时间 YYYYMMDDHHMMSS = 2026-12-11 16:14:27**。⚠️ 这是"快照刷新时间"，**不是成交时间**；收盘后一直停在 16:14:27 | ✅ 实测两次抓取不变 |
| 31 | `-23.61` | 涨跌 | ✅ = 3629.10−3652.71 |
| 32 | `-0.65` | **涨跌幅 %** | ✅ = −23.61/3652.71 |
| 33 | `3634.02` | 最高 | ✅ 与日线 high 一致 |
| 34 | `3604.43` | 最低 | ✅ 与日线 low 一致 |
| 35 | `3629.10/558403534/851878483470` | 价/量/成交额 组合串 | ✅ |
| 36 / 37 | `558403534` / `85187848` | 成交量（股）/ 成交额（万元） | 推断 |
| 38 / 39 | `1.15` / `16.54` | 换手率 % / 市盈率TTM | 推断 |
| 41 / 42 / 43 | `3634.02` / `3604.43` / `0.81` | 最高 / 最低 / 振幅% | 推断 |
| 44 / 45 / 46 | `571464.01` / `637011.37` / `0.00` | 流通市值(亿) / 总市值(亿) / 市净率 | 推断 |
| 47 / 48 | `-1` / `-1` | 涨停价 / 跌停价（指数为 −1） | 推断 |
| 49 / 50 / 51 | `1.18` / `0` / `3617.56` | 量比 / 委差 / 均价 | 推断 |
| 末尾 | `...~CNY~0~~0.00~0~` | 币种等尾部字段 | 推断 |

> 自证一致性：`assets/anchors.js` 里 2026-12-11 的 `{open:3616.70, high:3634.02, low:3604.43, close:3629.10, volume:558403534}`
> 与上面这份快照**逐字段吻合**，说明行情接口与仓库已有日线数据同源可靠。

### 2.3 多代码批量（一次请求拿 5 个指数，实测前 200 字符）

```
v_sz399001="51~深证成指~399001~10684.36~10795.10~10571.95~613735966~0~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~0.00~0~~20261211161412~-110.74~-1.03~10741.99~10530.46~10684.36/613735966/862334786079~...
```

同一次返回里还有 `v_sz399006`（创业板指 2316.96）、`v_sh000300`（沪深300 3989.75）、
`v_hkHSI`（恒生 22227.410）、`v_usIXIC`（纳斯达克 23587.96）。**三个市场的时间字段格式完全不同**，必须分别解析：

| 市场 | 实测时间字段 | 格式 | 涨跌/涨跌幅位置 |
| --- | --- | --- | --- |
| A 股（沪/深） | `20261211161427` | `YYYYMMDDHHMMSS`（纯数字） | 31 / 32 |
| 港股 | `2026/12/11 18:31:35` | 斜杠 + 空格 | 31 / 32 |
| 美股 | `2026-12-11 17:15:59` | 连字符 + 空格 | 31 / 32 |

⚠️ 另外**字段布局不同**：美股 `v_usIXIC` 第 35 位是 `USD`（币种），第 36 位才是成交量，和 A 股错位。
港股 `v_hkHSI` 第 0 位是 `100`、第 6 位是成交量（带 4 位小数 `21430036.8001`）、末尾是 `HKD`。
**不要写一套"通用下标"解析器**，按 `v_` 前缀里的市场码分支处理。

实到值（2026-12-11 收盘/最末快照）：
上证 3629.10（−0.65%）、深成指 10684.36（−1.03%）、创业板 2316.96（−0.96%）、沪深300 3989.75（−0.68%）、
恒生 22227.410（−0.88%，港股 18:31 仍在收市竞价后更新）、纳斯达克 23587.96（+1.09%，美东 12-11 收盘）。

### 2.4 日线 / 分钟线 / 市场状态：`web.ifzq.gtimg.cn`

```
https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,day,,,1,qfq
https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=sh000001
```

日线实测（前 200 字符）：

```
{"code":0,"msg":"","data":{"sh000001":{"day":[["2026-12-11","3616.700","3629.100","3634.020","3604.430","558403534.000"]],"qt":{"sh000001":["1","\u4e0a\u8bc1\u6307\u6570","000001","3629.10","3652.71","3616.70","558403534",...
```

- `day` 每行 = `[日期, 开, 收, 高, 低, 成交量(股)]`，**注意顺序是 开→收→高→低**（不是 OHLC 习惯的 开高低收），
  定点三位小数字符串；`qfq` 是前复权（指数无需复权，用 `day` 即可，`fqkline` 的指数数据与 `day` 相同）。
- 同一响应里还带 `market` 字段，**这是判断"现在能不能用行情当秒级锚"的关键**：

```
"market":["2026-12-13 00:30:46|HK_close_已休市|SH_close_已休市|SZ_close_已休市|US_close_已休市|..."]
```

  左侧是**接口服务器自己的时间**（00:30:46，和我抓取时刻吻合），右侧每个市场的开/休市状态。
  第二次抓取时这个时间变成 `00:33:07` —— 说明它是**服务器实时时钟**，比行情时间戳有用得多（可作为"卡片生成时刻"的旁证）。
- 响应头：`Access-Control-Allow-Origin: *`、`Content-Type: text/html; charset=UTF-8`（注意是 UTF-8，和 `qt.gtimg.cn` 的 GBK 不同）。

分钟线实测（头尾）：

```
{"code":0,"msg":"","data":{"sh000001":{"data":{"data":["0930 3616.70 6463263 9450612797.50","0931 3608.33 24482550 37543103814.80",...
... ,"1459 3628.31 544033754 830985869433.00","1500 3629.10 558403534 851878483470.50"],"date":"20261211"},...
```

每行 = `HHMM 价 累计成交量 累计成交额`，共 240 条（09:30–11:30、13:00–15:00），
`1130` 与 `1300` 之间价格/量完全相同（午休）。**最新一条就是"最新价+时刻到分钟"的锚**。

> 注意：`info` 里还有 `"qt"` 嵌套（和 2.2 相同的 `~` 串），可以直接从日线响应里省一次请求拿快照。
> `minute/query` 里还有 `mx_price`、`introduce` 等无关字段。

### 2.5 夜盘/周末实测（**最重要的坑**）

周六凌晨连续抓 3 次 `qt.gtimg.cn`，`sh000001` 的第 30 位**始终是 `20261211161427`**（周五 16:14:27），
`hkHSI` 始终是 `2026/12/11 18:31:35`。同时 `ifzq` 的 `market` 字段明确写着 `SH_close_已休市` / `US_close_已休市`。

结论：
- **A 股每天 09:30–11:30、13:00–15:00（约 4 小时）之外，快照完全冻结**；
- **港股 09:30–12:00、13:00–16:00 + 收市竞价**；
- **美股 21:30–04:00 或 22:30–05:00（夏令时）才动**；
- 三者叠加，**北京时间每天 05:00–09:30 之间，A股/港股/美股同时不动** → 这 4.5 小时里
  "用行情做秒级锚"**完全不成立**：任何人都能拿周五的收盘数据去伪造一个周六中午的卡片。

⇒ 卡片在闭市时段必须自动降级到 drand / NIST / BTC，「行情锚」只在开市时段出现（或者标注"闭市，值为 X 日收盘"）。

---

## 3. 24 小时市场

### 3.1 BTC/USD（多个端点，实测全部可用）

| 端点 | 实测返回 | CORS |
| --- | --- | --- |
| `https://api.coinbase.com/v2/prices/BTC-USD/spot` | `{"data":{"amount":"48189.655","base":"BTC","currency":"USD"}}` | `*` |
| `https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT` | `{"symbol":"BTCUSDT","price":"48170.30000000"}` | `*` |
| `https://api.gateio.ws/api/v4/spot/tickers?currency_pair=BTC_USDT` | `[{"currency_pair":"BTC_USDT","last":"48198.6","lowest_ask":"48204.5",...` | `*` |
| `https://api.kraken.com/0/public/Ticker?pair=XBTUSD` | `{"error":[],"result":{"XXBTZUSD":{"a":["48174.80000","1","1.000"],...` | **无**（需代理） |
| `https://api.huobi.pro/market/detail/merged?symbol=btcusdt` | `{"ch":"market.btcusdt.detail.merged","status":"ok","ts":1797093230495,...` | **无** |
| `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd` | `{"bitcoin":{"usd":48177}}` | `*`（有速率限制） |
| `https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT` | **本机 DNS 解析失败** | — |

- 4 分钟内实测价格在 `48159.9 → 48189.7 → 48170.3 → 48178.9` 之间跳动 → **24×7 真实在动**，周末也不停。
- 不同交易所价差约 0.05%（48159 vs 48198），**必须把"交易所名"写进锚点**，否则第三方复核时会以为你取错数。
- 熵：价格 5–6 位有效数字，分钟级变化约 0.02–0.1%，**分钟熵量级 4–6 bit**（估算，非严格）。
- 验证：无签名。第三方只能通过"交易所公开历史 K 线 / aggTrade 归档"复核到**分钟级**，秒级快照无法事后复核 → C 级。
- 建议：取**两个独立交易所**（Coinbase + Binance/Gate），两个值都写进哈希，防单源被污染。

### 3.2 USD/CNY

| 端点 | 实测 | CORS |
| --- | --- | --- |
| `https://qt.gtimg.cn/q=whUSDCNY` | `v_whUSDCNY="310~美元人民币~USDCNY~6.6815~0~20261212025951~6.6770~6.6795~6.6824~6.6755~6.6815~6.6830~0.0045~0.07~0.26~0.41~0.16~-0.45~-4.37~7.0565~6.6449~2026-12-11";` | `*`（GBK） |
| `https://open.er-api.com/v6/latest/USD` | `{"result":"success",...,"time_last_update_utc":"Sat, 12 Dec 2026 00:02:32 +0000",...,"rates":{"USD":1,...,"CNY":6.692041,...}}` | `*` |
| `https://hq.sinajs.cn/list=fx_susdcny` | `var hq_str_fx_susdcny="03:00:00,6.6815000000,6.6830000000,...`（可用，但非交易时段冻结在 03:00:00） | **无** |
| `https://api.frankfurter.app/latest?from=USD&to=CNY` | **302 跳到 `api.frankfurter.dev`（该域 404）**，ECB 数据且**每天只更新一次** | 无 |

- `whUSDCNY` 字段：3=现价 `6.6815`、5=时间 `20261212025951`（2026-12-12 02:59:51，非交易时段冻结）、
  6=昨收 `6.6770`、7=今开 `6.6795`、8=最高 6.6824、9=最低 6.6755、12=涨跌 `0.0045`（=6.6815−6.6770 ✅）、
  13=涨跌幅 `0.07`（=0.0045/6.677 ✅）、19/20=52 周高/低、21=日期 `2026-12-11`。
- **三个源给的数不一样很正常**：6.6815（腾讯，在岸盘中）、6.692041（er-api，央行/ECB 日定盘）、6.6723（Yahoo `CNY=X` 即期）。
  锚点里必须写清"哪个源、哪种汇率"。
- 更新粒度：**日内秒级（在岸 09:30–23:30）**，夜间与周末冻结；er-api 是**日级**（`time_next_update_unix` = +24h）。
- 验证：无签名，B/C 级。CFETS/中国货币网公布的日间汇率可事后核对"日"，秒级不行。

### 3.3 黄金

| 端点 | 实测 | CORS |
| --- | --- | --- |
| `https://api.gold-api.com/price/XAU` | `{"currency":"USD","currencySymbol":"$","exchangeRate":1.0,"name":"Gold","price":3731.419922,"symbol":"XAU","updatedAt":"2026-12-12T16:32:27Z","updatedAtReadable":"a few seconds ago"}` | `*` |
| `https://qt.gtimg.cn/q=hf_GC` | `v_hf_GC="3754.47,0.23,3753.10,3753.40,3763.10,3662.30,05:59:55,3745.80,3704.90,0,2,2,2026-12-12,纽约黄金";` | `*`（GBK） |
| `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1m&range=1d` | `{"chart":{"result":[{"meta":{"currency":"USD","symbol":"GC=F",...,"regularMarketPrice":3743.7,"chartPreviousClose":3745.8,...` | **无**（且响应巨大、无 CORS） |

**关键实测（坑）**：周六凌晨两次抓 `gold-api`，`price` **完全相同 3731.419922**，
但 `updatedAt` 从 `16:32:27Z` 变成 `16:34:57Z`。
⇒ **`updatedAt` 是"这个 API 什么时候去上游拉了一次"，不是"成交时间"**。周末现货金休市，价格冻结但时间戳在走。
如果卡片直接把 `updatedAt` 当"生成时刻"，第三方会以为黄金在周六凌晨还在交易——**必须同时记录价格是否变化**，
或者干脆用 `hf_GC` 里那个真正的行情时间 `05:59:55`（= 周五 16:59:55 ET，CME 收盘前一分钟，✅ 与 Yahoo 的 `regularMarketTime` 一致）。

`hf_GC` 字段（用 Yahoo 交叉验证）：`0`=现价 3754.47、`1`=**涨跌幅%** 0.23、`2`/`3`=买/卖价、
`4`=最高 3763.10（= Yahoo dayHigh ✅）、`5`=最低 3662.30（= Yahoo dayLow ✅）、`6`=行情时间 `05:59:55`、
`7`=昨收 3745.80（= Yahoo previousClose ✅）、`8`=开盘 3704.90、`12`=日期、`13`=名称（GBK）。
注意腾讯给 3754.47、Yahoo 给 3743.7，**同一合约差 10 美元**（数据商口径/延迟不同），说明"跨源对不齐"是常态。

### 3.4 原油

| 端点 | 实测 | CORS |
| --- | --- | --- |
| `https://qt.gtimg.cn/q=hf_CL` | `v_hf_CL="76.82,-6.21,76.93,76.95,81.39,75.68,05:59:58,81.91,81.37,0,6,5,2026-12-12,纽约原油";` | `*` |
| `https://query1.finance.yahoo.com/v8/finance/chart/CL=F?interval=1m&range=1d` | `{"chart":{"result":[{"meta":{...,"regularMarketPrice":77.2,"regularMarketChangePercent":-5.75,...` | **无** |
| `https://api.gold-api.com/price/CL`（`WTI`/`BRENT` 同） | `404 Not Found` | — |
| `https://stooq.com/q/l/?s=cl.f&...csv` | 本机 SSL 握手失败（不可达） | — |

`hf_CL`：`0`=现价 76.82、`1`=涨跌幅 **−6.21%**（=76.82/81.91−1 ✅）、`4`=最高 81.39（=Yahoo dayHigh ✅）、
`5`=最低 75.68（=Yahoo dayLow ✅）、`7`=昨收 81.91（=Yahoo previousClose ✅）、`6`=行情时间 `05:59:58`、`13`=纽约原油。
⇒ 原油**没有**带 CORS 的免费独立源，**腾讯 `hf_CL` 是唯一能从前端直连的方案**。

### 3.5 行情类的共同结论

- 全部**无签名**，验证等级 **B/C**；
- 夜间/周末会冻结（黄金/原油：周六 06:00 之后冻结到周一 06:00；A股整夜冻）；
- 因此行情只能提供"内容熵"，不能单独承担时间证明。

---

## 4. drand（唯一可用的"秒级"密码学信标）★重点

### 4.1 网络选择：用 **quicknet**，不要用 default

`https://api.drand.sh/v2/chains` 实测返回 3 条链：

```
["04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3","52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971","8990e7a9aaed2ffed73dbd7092123d6f289930540d7651336225dc172e51b2ce"]
```

逐条查 `info`，实测结果：

| beaconID | chain hash | period | genesis_time | scheme | 结论 |
| --- | --- | --- | --- | --- | --- |
| `default` | `8990e7a9…51b2ce` | **30 s** | 1595431050 = 2020-07-22T15:17:30Z | `pedersen-bls-chained`（老链） | 太慢，且是旧方案，不推荐 |
| **`quicknet`** | `52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971` | **3 s** | `1692803367` = 2023-08-23T15:09:27Z | **`bls-unchained-g1-rfc9380`** | ✅ **就用它** |
| `evmnet` | `04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3` | 3 s | 1727521075 = 2024-09-28T10:57:55Z | `bls-bn254-unchained-on-g1` | 面向 EVM 合约验证（BN254），浏览器端 BLS 库支持差，不推荐 |

quicknet 的 `info`（实测全文 200 字符内刚好）：

```
{"public_key":"83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a","period":3,"genesis_time":1692803367,"hash":"52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971","groupHash":"f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e","schemeID":"bls-unchained-g1-rfc9380","metadata":{"beaconID":"quicknet"}}
```

- `public_key` = G2 点（96 字节 / 192 hex），`schemeID=bls-unchained-g1-rfc9380` ⇒ BLS12-381，签名在 G1（48 字节 / 96 hex），
  消息用 RFC 9380 hash-to-curve。
- `groupHash` ≡ `genesis_seed`（`/v2/beacons/quicknet/info` 里叫 `genesis_seed`，同值 `f477d5c8…`），`group_size:20`。

### 4.2 `/public/latest` 与 `/public/{round}` 的返回结构

```
https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/latest
→ {"round":34763231,"randomness":"1de4999930e4811c3b91aa61aa97a118e1a2f7e2fa2832f7dfc12aaec17f0e63","signature":"b4934c642129e8c7b28076134da4068432a3c692c632efcf7f24c5f5599e8912f51cc6923d7b4fe5dd568e8c794f8ade"}

https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/34763230
→ {"round":34763230,"randomness":"b539dee9a7dc1e2a5b69487bfe44e63f0584cd8450ea9f5e88f6da1602d3fbe8","signature":"aebab1240562cfecf83eac109a1b414edc6733409b636179e59533c96c829c2c476111e6bc565e6eba831b104f39ba31"}
```

**两者结构完全一样**，只有 3 个字段：`round`(int)、`randomness`(64 hex = 32 B)、`signature`(96 hex = 48 B)。
`/public/{round}` 的 `round` 必须等于请求的 round（自校验），这是**幂等、可永久重放**的接口（对历史 round 结果永不变）。

v2 路径（注意差异！）：

```
https://api.drand.sh/v2/beacons/quicknet/rounds/latest
→ {"round":34763323,"signature":"98abd4de6c7c9b9d357c9907acdd57ec4904107a8213969fd39b44aaf5af814de4712739b14f22c0da8d99bc5221be9b"}
https://api.drand.sh/v2/beacons/quicknet/rounds/34763275
→ {"round":34763275,"signature":"af6412675ef6a3d9f734236a21552e84c8c12df7831f34257933cfc68ea71986905b8695764e557935e162b238f4a3d6"}
```

**v2 路径不返回 `randomness`**，只给 `signature`。`randomness = SHA-256(signature 的 48 字节)`，自己算即可（见 4.3 实测）。
⇒ 实现时统一用 `/public/{round}`（字段全）或 `/v2/.../rounds/{round}` + 本地 sha256，**二选一别混**。

备用 relay（实测都可用，CORS 均为 `*`，但**互相有 1–5 轮延迟差**：同一时刻
`api.drand.sh`=34763323、`api2.drand.sh`=34763318、`drand.cloudflare.com`=34763317）：

```
https://api.drand.sh/{chain}/public/{round}
https://api2.drand.sh/{chain}/public/{round}
https://drand.cloudflare.com/{chain}/public/{round}
https://api.drand.sh/health      → {"current":6722076,"expected":6722076}   ← 活性检查（老 default 链）
```

⚠️ 因为 relay 有延迟，"`/public/latest` 拿到的 round" 不等于"全网最大 round"。**要用 latest 就先按 round 反推时间（4.4），
不要假设 latest 就是刚刚那一轮**；需要精确定位时刻时，用 `round = floor((now − genesis)/period) + 1` 再取 `/public/{round}`。

### 4.3 离线验证（第三方怎么验）

**(a) 最省事、但只是"自洽检查"**：`randomness == sha256(hex→bytes(signature))`。
实测（round 34763231，本机算）：

```
sha256(signature) = 1de4999930e4811c3b91aa61aa97a118e1a2f7e2fa2832f7dfc12aaec17f0e63
expected randomness = 1de4999930e4811c3b91aa61aa97a118e1a2f7e2fa2832f7dfc12aaec17f0e63   ✅ 完全一致
```

这能证明"relay 没有随手编一组随机数"，但**不能**证明 relay 没换掉整对 (sig, randomness)。
所以它只适合做工程上的健壮性检查，**不能当验签**。

**(b) 真正的离线验证（BLS12-381，unchained 构型）**：

- scheme `bls-unchained-g1-rfc9380`：签名 σ ∈ G1（48 B），公钥 pk ∈ G2（96 B）；
- 对轮次 `r` 的待签消息：`m = SHA-256( r 的 8 字节大端表示 )`（按 drand 的 unchained 规范；建议用 `drand-client` 库自检一次）；
- 验证等式（pairing）：`e(pk, H(m)) == e(g1, σ)`，其中 `H` 是 RFC 9380 hash-to-curve（该 schemeID 的域分隔参数已固定）；
- "unchained" 意思是**签名不链式**（不像老链把上一轮签名塞进消息），所以任何一轮都能**单独**验证，不需要历史；
- 浏览器实现：`@noble/curves`（bls12-381）+ 上述消息构造；或直接引 `drand-client` npm 包。

**(b') 一个可立即执行的弱验证**：`randomness = sha256(signature)` 对 quicknet 成立（实测），
所以只要 `randomness` 与 `signature` 自洽，就能排除"relay 返回了一组随机编造但不成对的数"；
但**不能**排除 relay 整对替换（没有 pk 验签就做不到）。

**(c) 现实兜底**：如果不想在页面里放 BLS 库，就把 `{round, randomness, signature, chain_hash, 抓取时刻}`
全部写进卡片，第三方事后可以：
① 用 `drand` 官方客户端或任意 relay 的 `/public/{round}` 复核同值（历史 round 永不改变）；
② 用上面 (b) 的等式验签。**验证方拿到 `round` 就够了，不需要相信我们的页面。**

### 4.4 round ↔ 时间 的换算（实测校准）

`t(round r) = genesis_time + period × (r − 1)` = `1692803367 + 3 × (r − 1)`

实测校准（本机 UTC 毫秒时间 vs `/public/latest` 返回的 round）：

```
16:36:03.771 取到 round 34763333
   若 t(r)=genesis+3r      → 16:36:06（比取样时间还晚 2.2 s，不可能）
   若 t(r)=genesis+3(r−1)  → 16:36:03（≤ 取样时间 ✅）
16:36:08.304 取到 round 34763334
   若 t(r)=genesis+3r      → 16:36:09（比取样晚，不可能）
   若 t(r)=genesis+3(r−1)  → 16:36:06 ✅
16:36:12.890 取到 round 34763336
   若 t(r)=genesis+3r      → 16:36:15（比取样晚，不可能）
   若 t(r)=genesis+3(r−1)  → 16:36:12 ✅
```

⇒ 三组样本一致支持：`r` 在 `genesis + 3×(r−1)` 发布，`genesis + 3×r` 时被下一轮替换。

**所以卡片上的 drand round 本身就等价于一个精确到 3 秒的 UTC 时间戳**：
见到 round `r` 就说明"世界至少已经到 `genesis+3(r−1)`"，这是**不需要信任本地时钟**的绝对时间来源。
这也顺手解决了"用户改系统时间造假"的问题。

- 更新粒度：**3 秒**（每天 28 800 轮）；
- 熵：每轮 **256 bit** 密码学随机，且**不可预测**（BLS 门限签名，`info` 里 `group_size: 20`，需多数节点协作）；
- 中国大陆：`api.drand.sh` / `api2.drand.sh` / `drand.cloudflare.com` 都被 Cloudflare 代理，
  **推断可直连但不稳定**（不确定；实测本机三个都通，cloudflare 偶发慢）。

---

## 5. NIST Randomness Beacon 2.0

```
https://beacon.nist.gov/beacon/2.0/pulse/last
https://beacon.nist.gov/beacon/2.0/chain/2/pulse/{pulseIndex}     ← 历史脉冲，永久可重放
```

实测（2026-12-12T16:30:00Z，chain 2，索引 2060794；60 秒后再取拿到 2060795）：

```
{"pulse":{"uri":"https://beacon.nist.gov/beacon/2.0/chain/2/pulse/2060795","version":"2.0","cipherSuite":0,"period":60000,"certificateId":"5b6386e6ac8a993bac8d99d6549deda44af82f2fa4a0e9c0025b6474ab0cbfcab67bfff264fda41aac003b0c9ee7fb77d2938dc0f286fb73cc8fa79864ec0c18","chainIndex":2,"pulseIndex":2060795,"timeStamp":"2026-12-12T16:31:00.000Z","localRandomValue":"AECC08E787D9EA5E3AF76DBF38CC85CB4709B362522BCCA71B619A71AC40D66A…
```

（截到约 200 字符；完整响应里还有 `external`、`listValues[previous/hour/day/month/year]`、
`precommitmentValue`、`signatureValue`（1024 hex）、`outputValue`（128 hex）。）


- `period: 60000` ⇒ **60 秒一个脉冲**；`cipherSuite: 0` ⇒ RSA-4096 + SHA-512（`signatureValue` 1024 hex = 512 B ✅ 实测）；
- `timeStamp` 是 NIST 签进数据里的**绝对时间**（`2026-12-12T16:31:00.000Z`，秒级对齐）；
- `outputValue` = 64 B（128 hex）摘要，`localRandomValue` = 32 B，另有 `previous/hour/day/month/year` 五个 `listValues`；
- **`precommitmentValue`**：下一个脉冲的承诺值——这让"值是不是事后编的"可查（先承诺后揭示）；
- `certificateId` 指向 NIST 的 X.509 证书，**验证 = 用该证书公钥验 `signatureValue` + 证书链到 NIST 根**；
- **CORS 实测：`Access-Control-Allow-Origin: *`** → 浏览器可直连。（NIST 官方文档没强调这点，社区常误以为不可跨域；本轮实测确认可按 GET 简单请求直接取。）
- 更新粒度 **60 秒**；熵 **512 bit/分钟**；周末/节假日不停（实测周六凌晨照常出脉冲）。
- 中国大陆：`beacon.nist.gov` 属美国政府站点，**不确定**能否直连（常见"能通但慢/间歇超时"，未实测大陆网络）。

---

## 6. Bitcoin 区块高度 / 最新区块哈希

| 端点 | 实测 | CORS |
| --- | --- | --- |
| `https://blockstream.info/api/blocks/tip/height` | `979844`（3 分钟后再取 = `979845`） | `*` |
| `https://blockstream.info/api/blocks/tip/hash` | `00000000000000000001f5fadef59709228c1ba72a2cc675270b4e61e0e7efdb` | `*` |
| `https://blockstream.info/api/blocks/tip` | `[{"id":"00000000000000000001a4f75ca6f7f2dec27ba6c7da25acdad716086d86f128","height":979845,"version":671088640,"timestamp":1797093164,"tx_count":8522,"size":1380635,` ... | `*` |
| `https://blockstream.info/api/block-height/979845` | `00000000000000000001a4f75ca6f7f2dec27ba6c7da25acdad716086d86f128` | `*` |
| `https://blockstream.info/api/mempool` | `{"count":63829,"vsize":21108314,"total_fee":2567897,"fee_histogram":[...]}` | `*` |
| `https://blockchain.info/q/getblockcount` | `979845` | `*` |
| `https://blockchain.info/q/latesthash` | `00000000000000000001f5fadef59709228c1ba72a2cc675270b4e61e0e7efdb` | `*` |
| `https://api.blockchair.com/bitcoin/stats` | `{"data":{"blocks":979846,...,"best_block_height":979845,"best_block_hash":"00000000000000000001a4f75ca6f7f2dec27ba6c7da25acdad716086d86f128","best_block_time":"2026-12-12 16:32:44",...` | `*` |
| `https://mempool.space/api/blocks/tip/height` | **本机 SSL 握手失败（不可达）** | — |

- 更新粒度：**约 10 分钟一块**（实测最近 10 块间隔：199 s、479 s、292 s、166 s、81 s、189 s、82 s、906 s、197 s —— 方差极大）；
- 熵：区块哈希 256 bit，但真正"工作量"约 2^~76，**不可提前伪造**（除非拥有全网算力）；
- 验证：第三方只需 `height → hash`（blockstream `/block-height/{h}`、blockchain.info、任意比特币节点）；
  区块头 `timestamp` 在共识规则内（允许一定误差，MTP 规则），**不是秒级精确**；
- **mempool 计数**（`count` 63829）秒级在变，但**事后不可复核**（没有公开存档），只能当"现场熵"，且验证等级 C；
- 中国大陆：`blockstream.info` / `blockchain.info` / `mempool.space` 可达性**均不确定**（本机 mempool.space 直接不通），
  建议三源冗余 + 失败即降级到 drand。

---

## 7. RFC3161 可信时间戳（可选，但强烈建议）

`https://rfc3161.ai.moda`（免费、支持 CORS 预检，实测）：

```
GET  → "Please only use POST. Example usage on Linux/macOS: openssl rand 512 | openssl ts -query -data - -cert -sha512 | curl --data-binary @- https://rfc3161.ai.moda"
OPTIONS（带 Origin: http://example.com, ACRM=POST）→
  Access-Control-Allow-Origin: http://example.com      ← 回显 origin，不是 *
  Access-Control-Allow-Methods: POST, OPTIONS
  Access-Control-Allow-Headers: Content-Type
  Access-Control-Allow-Credentials: true
```

**真发了一次 POST**（`Content-Type: application/timestamp-query`，TSQ 69 字节），返回：

```
HTTP=200 bytes=6007 ctype=application/timestamp-reply
Status: Granted.
Policy OID: 2.16.840.1.114412.7.1          ← DigiCert 时间戳策略
Hash Algorithm: sha256
Serial number: 0xB77284D2C12171F5020D0272492CEA1A
Time stamp: Dec 12 16:34:43 2026 GMT
Nonce: 0x344553D9484C4233
```

- 也可用公网 TSA：`http://timestamp.digicert.com`（本机 GET = 404，只能 POST；无 CORS，浏览器不可直连）、
  `https://freetsa.org/tsr`（本机 GET = 403，只能 POST）。
- **它解决什么**：行情/信标都没有"第三方对我抓取动作的签字"。RFC3161 的 TSA 用自己的时钟和私钥，
  给你的**数据哈希**签一个"不早于/不晚于"的证明。事后任何人用 TSA 证书链 + `openssl ts -verify` 就能验。
  这是唯一能让"这张卡存在于 2026-12-13 00:34:43（UTC+0）"具备**法律意义上时间证据**的东西。
- 代价：浏览器端只能拿到 DER 二进制，**WebCrypto 不支持 CMS/PKCS#7**，所以页面内不能验签，
  只能"提交 + 存证"，验证交给第三方（`openssl ts -reply -in xxx.tsr -text` / `-verify`）。
- 中国大陆可用性：`rfc3161.ai.moda` 走 Cloudflare（实测 CF-RAY 东京节点），**不确定**；
  `timestamp.digicert.com` 通常可达但无 CORS。

---

## 8. 「现在几点」从哪来（秒级时间源）

页面上"取当前时间"如果只信 `Date.now()`，用户改系统时间就能伪造。实测的时间源：

| 端点 | 实测 | CORS | 结论 |
| --- | --- | --- | --- |
| `https://quan.suning.com/getSysTime.do` | `{"sysTime2":"2026-12-13 00:35:05","sysTime1":"20261213003505"}` | **无** | 国内可用但浏览器用不了 |
| `http://api.m.taobao.com/rest/api3.do?api=mtop.common.getTimestamp` | 本机 DNS 解析失败 | — | 不可用 |
| `https://timeapi.io/api/Time/current/zone?timeZone=Asia/Shanghai` | 502 | — | 不可用 |
| `https://worldtimeapi.org/...` / `worldclockapi.com` / `unixtimestamp.com/api/time` | SSL 失败 / 403 | — | 不可用 |
| `web.ifzq.gtimg.cn` 的 `market` 字段 | `"2026-12-13 00:30:46|HK_close_已休市|..."` | `*` | ✅ **可用**，但只到秒、依赖腾讯 |
| **drand round** | 见 4.4 | `*` | ✅ **最可靠**：round 反推 UTC，精确到 3 s，且不可伪造 |

⚠️ 另有一个容易踩的点：**跨域 `fetch` 读不到响应头 `Date`**——`Date` 不在 CORS 响应头白名单里
（白名单只有 `Cache-Control/Content-Language/Content-Length/Content-Type/Expires/Last-Modified/Pragma`），
除非服务端显式 `Access-Control-Expose-Headers: Date`。实测这些源都没暴露，所以"拿 HTTP Date 当时间"行不通。

**推荐**：以 `Date.now()` 为初值，用 drand round 校准（`|本地时间 − round时间| > 5 s` 就提示"设备时钟不准"），
再用 `ifzq.market` 或 RFC3161 做二次旁证。

---

## 9. 更新节奏矩阵（决定"能不能当秒级锚"）

实测时间：**2026-12-13 周六 00:30–00:40（北京）**。

| 源 | 实测行为 | 夜间(北京 00:30) | 周末 | 一天只有 1 个值？ |
| --- | --- | --- | --- | --- |
| drand quicknet | round 34763231→34763275→34763336（3 s/轮） | ✅ 在动 | ✅ 在动 | 否，28 800 个/天 |
| NIST Beacon | pulse 2060794→2060795（60 s/脉冲） | ✅ 在动 | ✅ 在动 | 否，1 440 个/天 |
| Bitcoin | 979844→979845→979846 | ✅ 在动 | ✅ 在动 | 否，约 144 个/天 |
| blockstream `/api/mempool` | count 63829（秒级波动） | ✅ 在动 | ✅ 在动 | 否（但不可复核） |
| Coinbase/Binance BTC | 48159→48189→48178 | ✅ 在动 | ✅ 在动 | 否（秒级） |
| 腾讯 A 股快照 | 第 30 位**固定** `20261211161427` | ❌ 冻结 | ❌ 冻结 | 否（每天约 4 800 个快照，但只在盘中） |
| 腾讯港股 | 固定 `2026/12/11 18:31:35` | ❌ 冻结 | ❌ 冻结 | 同上 |
| 腾讯美股 | 固定 `2026-12-11 17:15:59` | ❌ 冻结 | ❌ 冻结 | 同上 |
| 腾讯 `whUSDCNY` | 固定 `20261212025951` | ❌ 冻结 | ❌ 冻结 | 否（在岸 09:30–23:30） |
| gold-api `XAU` | 价格**不变**（3731.419922），`updatedAt` 在走 | ⚠️ 假活 | ⚠️ 假活 | 否，但周末等于只有 1 个值 |
| 腾讯 `hf_GC`/`hf_CL` | 固定 `05:59:55`/`05:59:58`（周五 CME 收盘前） | ❌ 冻结 | ❌ 冻结 | 否（周一~周五近 24 h） |
| 腾讯 A 股日线 | 只有 `2026-12-11` 一行 | — | — | **是**，每天 1 个值 |
| er-api USD/CNY | `time_next_update_unix` = +24 h | — | — | **是**，每天 1 个值 |

**结论**：北京 05:00–09:30 是全球行情真空期（A/港/美都闭市，黄金原油周六 06:00 起闭市）。
这个窗口里 **只有 drand / NIST / Bitcoin / BTC 价格**还活着。
卡片逻辑必须是：**开市时段 = 行情 + 信标；闭市时段 = 只用信标，且明示"行情为 X 日收盘"**。

---

## 10. 中国大陆可用性（⚠️ 除注明外均为推断，未在大陆网络实测）

| 源 | 判断 | 依据 |
| --- | --- | --- |
| `qt.gtimg.cn` / `web.ifzq.gtimg.cn` | ✅ 可用（国内服务） | 腾讯国内 CDN；返回 `openresty` + GBK |
| `hq.sinajs.cn` | ✅ 可用但**无 CORS** | 新浪国内接口；本机取数时带了 `Referer` 头，未单独验证是否必需；浏览器只能靠代理或 `<script>` |
| `quan.suning.com` | ✅ 可用但**无 CORS** | 苏宁国内接口 |
| `api.drand.sh` / `api2.drand.sh` / `drand.cloudflare.com` | ⚠️ 不确定（推断可直连） | 都是 Cloudflare；本机三个全通 |
| `beacon.nist.gov` | ⚠️ 不确定（可能慢/超时） | 美国政府站点 |
| `blockstream.info`、`blockchain.info`、`mempool.space` | ⚠️ 不确定 | 本机 `mempool.space` SSL 失败，`blockstream/blockchain` 通 |
| `api.binance.com` | ⚠️ 大陆通常不可用（推断） | 本机通；币安域名在大陆常被 DNS 污染 |
| `api.coinbase.com` / `api.gateio.ws` | ⚠️ 不确定 | 本机通 |
| `www.okx.com`（OKX） | ❌ 本机 DNS 失败 | 本机不可达，大陆大概率也不通 |
| `query1.finance.yahoo.com` | ❌ 大陆通常不可用 | 且无 CORS |
| `api.frankfurter.app` → `.dev` | ❌ 302 后 404，且日级 | 不可用 |
| `stooq.com` | ❌ 本机 SSL 失败 | 不可用 |
| `rfc3161.ai.moda` | ⚠️ 不确定（Cloudflare，CF-RAY 东京） | 本机通 |
| `timeapi.io` / `worldtimeapi.org` / `unixtimestamp.com` | ❌ 本机全部失败 | 不可用 |

> 测试机 `www.okx.com`、`api.coincap.io` 直接 DNS 失败，说明本机网络**不是干净的直连环境**，
> 大陆可用性必须以真机（大陆家宽）复测为准。凡不确定项，实现时必须做**多源降级链**。

---

## 11. 熵与「不可提前伪造」的核算

### 11.1 每个源的熵（估算，明确标注是估算）

| 源 | 单次取值的信息量 | 更新 | 等效 bit/秒 | 能提前伪造吗 |
| --- | --- | --- | --- | --- |
| drand | 256 bit（随机且不可预测） | 3 s | ~85 bit/s | ❌ 不能（门限签名，20 节点） |
| NIST Beacon | 512 bit/脉冲 | 60 s | ~8.5 bit/s | ❌ 不能（且 precommitment） |
| Bitcoin | 256 bit 哈希（其中工作量 ~76 bit） | ~600 s | ~0.4 bit/s（按 256 bit / 600 s） | ❌ 不能（需 ~2^76 计算） |
| 上证指数 | 价 2 位小数（0.01 点）+ 成交量 | 3 s（盘中） | ~1–3 bit/s（含强自相关，实际更低） | ⚠️ 盘中不能（需等成交）；**闭市可完全伪造** |
| BTC 价格 | 5–6 位有效数字 | 秒级 | ~1–2 bit/s | ⚠️ 只能防"非常早"的伪造 |
| USD/CNY | 4 位小数 | 秒级（在岸）/ 日（定盘） | <1 bit/s | ⚠️ 弱 |
| 黄金/原油 | 2 位小数（$0.01） | 秒级 | ~1 bit/s | ⚠️ 弱；周末冻结 |

> 估算方法：按"该值在相邻两次刷新间通常有几种等概率可能"取 log2。
> 行情类价格**强自相关、有趋势、可被同一交易所的其他公开数据推算**，真实熵远低于名义位数，
> 所以行情**不能**单独充当"不可预测性"。真正提供不可预测性的只有 A 级三件套。

### 11.2 一条重要的逻辑（写进 verify 页面的说明）

- 「值 X 在时刻 T 之前不可知」**不等于**「拿值 X 生成的卡片是在 T 生成的」。
  第三方要检查的是：**卡片里的每个值，都能证明它属于某个确定的时刻**。
  - drand：`round → 时间` 是数学换算，**充要**；
  - NIST：`timeStamp` 被签进数据，**充要**；
  - Bitcoin：`height/hash` 唯一对应一个区块，但区块时间允许误差（分钟级）；
  - 行情：值**不唯一对应时刻**（3629.10 这个数在很多秒都成立）⇒ 只能配合 A 级用。
- 因此 ID 里**必须**包含至少 1 个 A 级源的完整值（drand 的 `round+randomness` 最佳），
  以及**所有源的用户可见快照原文**的哈希（证明"我当时看到的就是这些字"）。

---

## 12. 推荐组合（6–8 个源，覆盖 秒 / 分 / 日）

| # | 源 | 档位 | 更新粒度 | 端点（实测可用） | 浏览器直连 | 单次熵（估算） | 第三方验证方式 | 闭市/夜间 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | **drand quicknet round+randomness** | 秒 | **3 s** | `https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/{round}` | ✅ CORS `*` | 256 bit | BLS12-381 验签（`e(pk,H(m))=e(g1,σ)`）；或任意 relay 永久重放同 round | 不停 |
| 2 | **NIST Beacon pulse** | 分 | 60 s | `https://beacon.nist.gov/beacon/2.0/pulse/last` | ✅ CORS `*` | 512 bit | NIST X.509 证书验 `signatureValue`；`pulseIndex/timeStamp` 上链可重放 | 不停 |
| 3 | **Bitcoin 区块高度+哈希** | 分/日 | ~600 s | `https://blockstream.info/api/blocks/tip/height` + `/api/blocks/tip/hash`（冗余 `blockchain.info/q/*`） | ✅ CORS `*` | 256 bit | 任意节点/浏览器按 height 查 hash；PoW | 不停 |
| 4 | **上证指数 sh000001 快照** | 秒(盘中)/日 | 3 s 行情，收盘冻结 | `https://qt.gtimg.cn/q=sh000001` | ✅ CORS `*`（GBK） | ~10 bit（价+量） | 交易所/中证/同花顺日线 + 数据商分钟线（B/C 级） | 冻结 |
| 5 | **恒生指数 hkHSI** | 秒(盘中)/日 | 3 s 行情 | `https://qt.gtimg.cn/q=hkHSI` | ✅ 同上 | ~10 bit | 港交所日线、多数据商 | 冻结 |
| 6 | **纳斯达克 usIXIC** | 秒(盘中)/日 | 3 s 行情 | `https://qt.gtimg.cn/q=usIXIC` | ✅ 同上 | ~10 bit | Nasdaq 官方/多数据商 | 冻结 |
| 7 | **BTC/USD 双源** | 秒 | 秒级 | `https://api.coinbase.com/v2/prices/BTC-USD/spot` + `https://api.binance.com/api/v3/ticker/price?symbol=BTCUSDT` | ✅ CORS `*` | ~12 bit（两源合并） | 交易所 K 线/aggTrade 归档（分钟级可复核） | 不停 |
| 8 | **纽约黄金 hf_GC（或沪深300）** | 秒（盘中） | 秒级，周末冻结 | `https://qt.gtimg.cn/q=hf_GC`（或 `q=sh000300`） | ✅ 同上 | ~10 bit | CME/数据商日线 | 冻结 |

**覆盖度**：秒 = drand（3 s）+ BTC（秒）+ A 股/港股/美股（盘中 3 s）；
分 = NIST（60 s）+ Bitcoin（~10 min）；
日 = A 股日线收盘（`ifzq ... fqkline ... day`）+ er-api 汇率定盘（日级，备用）。

**降级链设计（必须）**：
```
drand 失败 → NIST 失败 → Bitcoin tip 失败 → 仅用「闭市行情 + 本地时间」
且卡片上必须显著标注每条锚的「验证等级 A/B/C」与「数据时刻」
```
闭市窗口（北京 05:00–09:30）自动隐藏行情锚，只出 drand + NIST + BTC。

**可选第 7.5 个源**：`whUSDCNY`（USD/CNY，在岸 09:30–23:30）——若产品定位"汇率锚"再加，否则不必。
**RFC3161 建议单列为"时间证明"通道**（不参与 ID 熵，只签 ID 的哈希），因为它是唯一能对"生成动作"本身出证的。

---

## 13. 落地建议 & 踩坑清单

1. **GBK 坑**：`qt.gtimg.cn` 必须 `fetch().arrayBuffer()` + `new TextDecoder('gbk').decode()`；
   `<script>` 方式要 `charset="gbk"`，否则中文名乱码（数字不受影响）。
2. **时间字段格式坑**：A 股 `YYYYMMDDHHMMSS`、港股 `YYYY/MM/DD HH:MM:SS`、美股 `YYYY-MM-DD HH:MM:SS`，
   **不能用一个正则通吃**。
3. **字段下标错位坑**：美股第 35 位是 `USD` 不是成交量；港股第 6 位量大且带 4 位小数。按市场码分支。
4. **"行情时间 ≠ 成交时间"坑**：`sh000001` 第 30 位收盘后停在 `16:14:27`（周五），别拿它当"现在"。
5. **休市坑**：闭市后快照冻结，任何人都能用周五数据伪造周六的卡 → 必须用 `ifzq` 的 `market` 字段
   （`SH_close_已休市` 之类）判断，或按交易时段表判断。
6. **`updatedAt` 假活坑**：gold-api 周末 `price` 不变但 `updatedAt` 在走；别把 `updatedAt` 当成交时间。
7. **drand 路径坑**：`/public/{round}` 有 `randomness`；`/v2/beacons/.../rounds/{round}` **没有**，
   要自己 `sha256(signature)`。别混用。
8. **relay 延迟坑**：`/public/latest` 三个 relay 差 1–5 轮，**别假设 latest 是当前轮**；
   按 `round = floor((now−genesis)/period) + 1` 主动取，或允许 ±2 轮容差。
9. **round 边界坑**：`t(r) = genesis + 3×(r−1)`（实测校准），写成 `genesis+3r` 会差 3 秒。
10. **`Date` 响应头坑**：跨域读不到（不在 CORS 白名单），别指望用它同步时钟。
11. **Yahoo/Kraken/新浪无 CORS**：静态页面取不到，除非自建代理（等于破坏"纯前端"）。
12. **数据源差异坑**：黄金腾讯 3754.47 vs Yahoo 3743.7；汇率腾讯 6.6815 vs er-api 6.692041。
    **ID 里必须记录"源 + 原始字符串"，不能只记数值**，否则第三方复现对不上。
13. **跨源必须双写**：BTC 用 Coinbase + Binance 两源；Bitcoin 用 blockstream + blockchain.info；
   drand 三个 relay 任取其一 + `/public/{round}` 重放校验。
14. **可复核性分级**要写进 `verify.html`：A 级（可离线验签）/ B 级（可查档）/ C 级（只能现场），
   不要把 C 级（如 mempool 计数）说成"可验证"。
15. **规范字符串**：ID 输入必须是"源 id + 原始返回片段（截断规则固定）+ 解析出的值"，
    建议用 `\x1f` 或长度前缀分隔，避免 `6.6815` 与 `66.815` 这类歧义。

---

## 附录 A：实测抓取时间线（可复现）

时间统一为**北京时间**（UTC+8）。

| 时间（北京） | 请求 | 结果摘要 |
| --- | --- | --- |
| 00:30:36 | `qt.gtimg.cn/q=sh000001` | 3629.10 / 时间 20261211161427 |
| 00:30:46 | `ifzq ... fqkline ... day,,,1,qfq` | day 1 行；`market` 时间 00:30:46，全休市 |
| 00:30:57 | `api.drand.sh/.../public/latest` | round 34763231（= 16:30:57Z），randomness 1de499… |
| 00:31:00 | `beacon.nist.gov/.../pulse/last` | pulse 2060794，timeStamp 16:30:00Z |
| 00:31:0x | `blockstream .../tip/height` + `/tip/hash` | 979844 / 000…efdb |
| 00:31:23 | `qt.gtimg.cn` HEAD | `ACAO: *`、`charset=GBK` |
| 00:32:27 | `api.gold-api.com/price/XAU` | 3731.419922，updatedAt 16:32:27Z |
| 00:32:44 | blockstream `/blocks/tip` | 979845，hash 000…f128，timestamp 1797093164（=16:32:44Z） |
| 00:33:07 | `ifzq ... minute/query` | 240 根分钟线，market 时间 00:33:07 |
| 00:33:30 | `rfc3161.ai.moda` OPTIONS | ACAO 回显 origin，Allow-Methods POST |
| 00:34:43 | `rfc3161.ai.moda` POST TSQ | **Granted**，policy 2.16.840.1.114412.7.1，ts=16:34:43Z |
| 00:34:57 | `api.gold-api.com/price/XAU` | 仍 3731.419922（`updatedAt` 却变了）→ 假活证据 |
| 00:35:36 | `api.drand.sh/.../public/latest` | round 34763323（= 16:35:36Z） |
| 00:36:03–12 | drand `/public/latest` ×3 | 34763333 / 34763334 / 34763336 → 校准出 `t(r)=genesis+3(r−1)` |
| 00:37 | `qt.gtimg.cn/q=sh000001,hkHSI` | A 股仍 20261211161427；港股仍 2026/12/11 18:31:35（**冻结证据**） |

## 附录 B：复现命令

```bash
# 腾讯行情（GBK）
curl -s 'https://qt.gtimg.cn/q=sh000001,sz399001,sz399006,sh000300,hkHSI,usIXIC' | iconv -f GBK -t UTF-8
# 日线 / 分钟线 / 市场状态
curl -s 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=sh000001,day,,,1,qfq'
curl -s 'https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=sh000001'
# 外盘期货/外汇
curl -s 'https://qt.gtimg.cn/q=hf_GC,hf_CL,whUSDCNY' | iconv -f GBK -t UTF-8

# drand quicknet
curl -s 'https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/latest'
# NIST
curl -s 'https://beacon.nist.gov/beacon/2.0/pulse/last'
# Bitcoin
curl -s 'https://blockstream.info/api/blocks/tip/height'; curl -s 'https://blockstream.info/api/blocks/tip/hash'

# RFC3161（任取一个文件）
openssl ts -query -data payload.bin -cert -sha256 -out req.tsq
curl -s -X POST -H 'Content-Type: application/timestamp-query' --data-binary @req.tsq https://rfc3161.ai.moda -o resp.tsr
openssl ts -reply -in resp.tsr -text
```

---

## 附注：已排除的源

- **已排除：`awscn.okpool.top`（会被火绒安全软件查杀）**——团队硬性约束。
  本调研**从未**请求、引用或写入该域名的任何数据（全文除本行约束说明外不再出现该域名），
  推荐组合里也不含它；后续产品不得使用。
