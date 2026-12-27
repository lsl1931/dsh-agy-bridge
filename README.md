<p align="center">
  <img src="https://raw.githubusercontent.com/lsl1931/dsh-agy-bridge/main/icon.svg" width="72" height="72" alt="AGY 模式图标">
</p>

<h1 align="center">dsh-agy-bridge</h1>

<p align="center">给 DeepSeek Harness 的输入框加一个「AGY 模式」开关：打开后，你的需求先被总结成任务说明，再交给本机 <code>agy</code> CLI 去执行。</p>

---

## 这是干什么的

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（简称 DSH）是你现在用的这个桌面应用。它默认用自己的模型（DeepSeek）回答你、直接改文件、跑命令。

**AGY 模式**是一个开关：打开后，DSH 不再自己动手，而是：

1. 先用两三句话把你的需求**总结成一份任务说明**（你能在对话里看到这份总结）；
2. 调用 `agy` 工具，把这份说明交给本机的 **agy CLI**（Google Antigravity 的终端 agent）；
3. `agy` 在你当前会话的工作目录里干活，把最终答复交回来，DSH 再汇报给你。

关掉开关，就完全恢复成原来的 DSH，`agy` 工具连工具列表都不会出现，模型不可能误调。

适合这些场景：想让 Gemini 系模型（Antigravity 额度）去跑长任务、做一次交叉验证，或者把耗时的整块活儿甩给另一个 agent，而聊天界面仍然是同一个。

## 界面在哪

在输入框左下角、`完全权限` 的右边，一个 `▣ AGY ⬤─` 的小控件：

- **左半是开关**：点一下开 / 关。开着时图标和文字变成强调色，开关轨道填充、旋钮靠右；关着时是描边、旋钮靠左。
- **右半是箭头**：点开设置面板。

面板里可以：

| 行 | 作用 |
|---|---|
| **调用 AGY CLI** | 与芯片同一个开关，带一行说明 |
| **模型** | 读取 `agy models` 的真实列表（如 Gemini 4 Hydrogen High / XHigh / Medium / Low），选中的 id 会作为 `--model` 传给 agy |
| **思考强度** | `--effort` 的取值（low / medium / high / xhigh / max），或「默认」 |
| **套餐额度** | 读取 `agy usage`，用进度条 + 「剩余 xx%」+ 重置时间显示，可手动刷新 |

## 开关是「按会话」的

- 在会话 A 打开，**只影响 A**；会话 B 仍然走 DSH 自己的对话，提示词和工具列表都不受影响。
- `agy` 执行时用的工作目录，是**当前会话自己的工作目录**（会话里 `cd` 过也跟着走）。
- 开关状态存在内存里，重启 DSH 后回到配置的默认值（默认关闭）。

## 工作原理

```
你在输入框点开关
   └─ 浏览器端 → POST /api/agy-mode/set（带 sessionId）
        └─ Host 端记下「这个会话开着」

你发一条需求
   └─ Host 给该会话的模型注入一段提示词：「先总结需求，再调用 agy 工具」
        └─ 模型输出总结 + 调用 agy(request=任务说明)
             └─ Host 执行 agy --print=<任务说明> --output-format json
                  └─ 取回 envelope 里的 answer → 工具结果 → 模型汇报给你
```

两端怎么分工：

| 端 | 文件 | 做什么 |
|---|---|---|
| Host | [`index.js`](index.js) | 按会话的开关状态、`/api/agy-mode/*` 通道、每个 Agent 的提示词段与 `agy` 工具、调用 agy 并解析结果、`agy models` / `agy usage` 缓存 |
| 浏览器 | [`client.js`](client.js) | 输入框里的开关芯片、弹出面板、中英文文案、进度条 |

## 安装

### 前置条件

- 本机装了 **agy CLI**（Google Antigravity）并已登录：在终端执行 `agy -p "hi"` 能正常回答。
  Windows 上默认从 `%LOCALAPPDATA%\agy\bin\agy.exe` 找，找不到再看 PATH。
- 使用 **DSH 桌面版**（这个插件依赖 DSH 的插件系统与 Web 界面）。

### 方式一：插件管理器（推荐）

1. 下载或克隆本仓库到本地；
2. 打开 DSH，**设置 → 插件 → 添加插件**，选择这个仓库目录；
3. 刷新页面（浏览器端模块需要重新加载）。

### 方式二：命令行

直接从 GitHub 装（本仓库没有构建步骤，装完就是源码）：

```bash
dsh plugin --profile desktop add github:lsl1931/dsh-agy-bridge
# 想固定到某一版：github:lsl1931/dsh-agy-bridge#<commit>
```

也可以从 npm 安装：

```bash
dsh plugin --profile desktop add dsh-agy-bridge
```

或者装本地目录：

```bash
dsh plugin --profile desktop add <本仓库的绝对路径>
```

> 只改 `client.js` 时页面通常会自动热更新；改了 `index.js`（Host 半）需要**重启 DSH** 才会生效。

## 配置

插件行写在 profile 的 `cordis.patch.yml` 里，默认值如下：

```yaml
- id: agy-mode
  name: 'dsh-agy-bridge'
  config:
    enabled: false                # 没有自己状态的会话默认开关值
    model: ''                     # '' = 用 agy 自己的默认模型
    effort: ''                    # '' | low | medium | high | xhigh | max
    autoApprove: true             # 传 --dangerously-skip-permissions
    executablePath: ''            # agy 的绝对路径；'' = 自动查找
    promptTimeoutSeconds: 900     # 传给 agy 的 --print-timeout
    toolTimeoutMs: 960000         # 整个工具调用的硬上限
```

> `autoApprove: true` 会让 agy **自动批准它自己的所有工具调用**（改文件、跑命令）。如果你不希望这样，把它设为 `false`，改由 agy 自己的权限设置决定；无头模式下拿不到审批的动作会被 agy 软拒绝，插件会把这件事报给你，而不是假装成功。

## 兼容性

- 兼容目标：**Windows + DSH 桌面版 0.4.0-rc.1**（已核对 0.4 升级指南及运行时 Host/Client 接口、工具注册与卸载）。
- agy CLI 侧沿用此前在 **agy 1.5.29** 上验证的调用方式；实际执行前请确认 `agy` 已登录（`agy models` 能正常返回）。
- 插件声明的 DSH 兼容范围写在 `package.json` 的 `engines.dsh`：`^0.4.0-rc.1`。
- 插件只用公开的 Cordis 服务（`connection` / `tools` / `systemPrompt` / `subprocess` / `workingDirectory` / `agents`），没有依赖 npm 包，也没有 build 步骤。

## 已知限制

- 开关状态不落盘，重启回到默认（关闭）。
- 一次工具调用只对应一次 agy 运行：**没有把 agy 的输出实时流进对话**，也没有用 `--continue` 把多轮串起来。
- 任务说明通过命令行参数传给 agy，长度限制 12000 字符（超出会让模型精简）。
- 模型列表和额度来自 agy 的文本输出，agy 若改格式需要同步调整解析。
- 面板首次打开时，`agy models` 约 2 秒、`agy usage` 约 4 秒；插件会在页面加载后后台预热缓存，所以通常是秒开。

## 开发与测试

```bash
node --check index.js
node --check client.js
node test/host-smoke.mjs
```

`host-smoke.mjs` 用一个假的 Cordis 上下文跑真实的 `apply()`，会**真实调用 agy**（一条很短的 prompt，外加 `models` / `usage`，消耗一点额度）。它覆盖：

- RPC 的 `state` / `snapshot` / `set` 三个端点与错误返回；
- **按会话隔离**：两个 agent 各自一个开关，互不影响；
- 每个 agent 的提示词段随开关切换，`agy` 工具仅在开关打开时注册、关闭时卸载；
- `agy --print=<任务>` 的调用、envelope 解析与最终答复；
- `agy models` / `agy usage` 的解析。

## 为什么这么写（踩过的坑）

这些不是风格偏好，是实测出来的：

- **必须关闭子进程 stdin**：`agy --print` 在 stdin 是管道时会一直挂着，`--print-timeout` 都管不住。
- **prompt 用 `--print=<任务>` 融合形式且放最后**：agy 的 Go flag 解析会把 `--print` 后面的 token 当成 prompt，以 `-` 或 `/` 开头的任务说明会被误当成参数或斜杠命令。
- **不能只看退出码**：无头模式下没有审批，agy 会「软拒绝」某个动作并仍然 exit 0，只在 stderr 提示一句。
- **第三方插件不要用 `connection.rpc.handle`**：在较新的 DSH 里，它的 disposer 会去 Connection 自己的 fiber 上取 `webServer`，第三方 channel 会在子 fiber 里抛出然后静默消失。改用 `connection.fetch.register('/api/<namespace>/<endpoint>')` 加标准 envelope。
- **弹出面板必须配毛玻璃**：宿主菜单面 `--dsw-specific-menu` 本身就是半透明（0.7 / 0.64），不配 `--dsw-menu-backdrop-filter` 的话文字会透过来。
- **提示词段与工具要注册在 agent 自己的上下文**（`agent.ctx.inject(['systemPrompt','tools'], scope => …)`），否则一个会话开开关会影响所有会话。
- **0.4 的工具可见性要自己随开关注册/卸载**：DSH 0.4 的 `tools.register(tool)` 只接收工具定义，旧版第二个参数 `{ when }` 会被忽略；只注册一次会让关闭状态的会话也看到 `agy` 工具。现在开关变化时动态注册或卸载该 Agent 的工具，`execute` 内仍保留开关复查，防止切换瞬间的已声明调用漏过。

## 目录结构

```
dsh-agy-bridge/
├── index.js              # Host 半：状态、RPC、提示词、agy 工具、CLI 调用
├── client.js             # 浏览器半：开关芯片 + 面板
├── cordis.patch.yml      # bundle 补丁（默认配置）
├── package.json          # dsh.bundle + dsh.client 声明
├── locale/{zh,en}.json   # 插件管理器里的标题/简介
├── icon.svg              # 插件图标
├── test/host-smoke.mjs   # Host 半集成测试（真实调用 agy）
└── README.md
```

## 致谢

- 社区插件 [dsh-minimax-quota](https://github.com/boldandigital/dsh-minimax-quota)：本插件的槽位/RPC/打包契约参考了它。
- [agy-mcp](https://github.com/Boulea7/agy-mcp)、[antigravity-for-claude-code](https://github.com/yuting0624/antigravity-for-claude-code)：agy CLI 的非交互式调用方式与坑，参考了他们的实践。
- [antigravity-cli#76](https://github.com/google-antigravity/antigravity-cli/issues/76)、[#318](https://github.com/google-antigravity/antigravity-cli/issues/318)：非 TTY 输出与 stdin 挂死问题。

## License

[MIT](LICENSE)
