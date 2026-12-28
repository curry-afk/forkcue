# ForkCue

**同一段长对话，下一问不同，带走的证据也不同。** ForkCue 在本机从可见聊天记录里挑选原文，生成一份能追溯来源的短交接稿。压缩过程调用模型 **0 次**。

[下载单文件离线版](https://github.com/curry-afk/forkcue/raw/refs/heads/main/ForkCue.html) · [下载完整源码](https://github.com/curry-afk/forkcue/archive/refs/heads/main.zip) · [English guide](#english) · [测试方法](#测量方法) · [MIT](LICENSE)

> 想先体验效果？下载 `ForkCue.html` 后用浏览器打开，切换「重复扣库存」和「CSV 乱码」。无需安装 Node.js、登录或填写 API Key。GitHub 的文件预览只显示源代码。

## 一个例子

一个项目里同时在修订单重试、表格导出、移动端排版。对话末尾全是布局日志，真正的证据在几十条消息以前。

| 你打算问什么 | 同一段历史、同一预算下优先带走的原文 |
| --- | --- |
| 离线重试后为什么重复扣库存？ | `src/queue.ts:81` 重建了幂等键。通过订单号 `A17` 关联到英文失败用例 `FAIL duplicate debit`。 |
| 为什么 Windows Excel 打开文件会乱码？ | `src/export.ts:52` 使用 UTF-8，省略了 BOM。测试只在 Linux 跑过。 |

两次都保留用户要求的旧客户端兼容性和最终的 `retries=2`，已被覆盖的 `retries=5` 仍可在省略项里检查。例子来自[合成数据](bench/demo.mjs)。

## 选一种用法

| 入口 | 适用场景 | 自动化范围 |
| --- | --- | --- |
| 离线网页 | 已在 ChatGPT 或 Codex 里聊了很久 | 粘贴或导入后自动重排。检查后复制到新聊天。 |
| `pack` / `thread` | 有日志或本机 Codex 会话 ID | 从文件或 Codex app-server 提取可见记录，输出交接稿。 |
| `ask` | 想让命令行自动接力 | 通过 ForkCue 连续提问。达到阈值后，在下一次提问时自动开启新线程。 |
| `PreCompact` 插件 | 希望继续使用 Codex 原生交互 | 在自动压缩前保存本地稿，允许选择暂停。默认仍会执行原生压缩。 |

**边界**　没有修改 ChatGPT 网页、原始会话、Codex 数据库或请求流。网页不能在后台改写你正在进行的聊天。发给 Codex 的交接稿、下一问和模型运行仍可能消耗额度。切换线程也可能失去提示缓存的好处。这个项目没有测量套餐额度节省比例。

## 命令行快速开始

使用 Node.js 20 或更新版本，建议 22/24。运行时零第三方依赖。只处理导出的文本时无需安装 Codex。

```sh
git clone https://github.com/curry-afk/forkcue.git
cd forkcue
node bin/forkcue.mjs demo
node bin/forkcue.mjs demo -q "导出的 CSV 为什么在 Windows Excel 中乱码？"
node bin/forkcue.mjs demo --json
npm test
```

以下示例用 `forkcue` 表示入口。运行一次 `npm link` 可以把它注册到 PATH，也可以把命令替换为 `node /path/to/forkcue/bin/forkcue.mjs`。在 Windows 上可以直接用 `node .\bin\forkcue.mjs demo`。

### 压缩已有记录

```sh
forkcue pack chat.txt -q "定位重试问题" -b 900
forkcue pack rollout.jsonl -q "哪个测试还在失败？" --json
forkcue chats conversations.json
forkcue pack conversations.json --chat 0 -q "继续改导出功能" -b 800
forkcue ls
forkcue thread THREAD_ID -q "检查离线重试" -b 900
```

- 支持 `用户：` / `助手：` / `工具：` 和 `User:` / `Assistant:` / `Tool:` 前缀的文本、消息数组、部分 Codex JSONL 格式和 ChatGPT 导出 JSON。普通文本没有角色标记时会按用户文本处理。不要将不可信日志标为用户消息。
- ChatGPT 多会话文件须单选一条，索引从 0 开始。解析器沿 `current_node` 回溯选中分支。系统消息、推理项、图片和附件不进入交接稿。导出结构变化可能导致缺失。
- `ls` 显示当前目录最近最多 40 个未归档线程。`thread` 需要支持 `thread/turns/list` 的本机 Codex CLI，按页读取已保存的记录，不开启模型任务。只装网页客户端的用户可用离线版。
- `-b` 是含标题、引用和下一问的估算预算，默认 900，范围 96–16000。`--json` 含全部识别出的片段和去留原因，注意隐私。`--pin 5.1` 可指定一条原文，可重复使用。编号由解析后的可见消息序号与片段序号组成。
- 输入上限 32 MiB 或 120,000 个片段。装不下识别出的优先项时，普通输出返回退出码 2，避免把有缺口的稿子直接传下去。查看 `--json` 的 `stats.lost` 和 `requiredBudget` 再调整。

### 让 Codex 自动换线程

先登录本机 Codex CLI，切到你真正要工作的 Git 项目目录。下面第一行只预览，后面两行会运行正常的 Codex 任务。

```sh
forkcue ask "检查队列为什么重复提交" --dry-run
forkcue ask "检查队列为什么重复提交" --stream shop
forkcue ask "结合第一次失败的记录，给出修复方案" --stream shop --at 64000
```

`ask` 只管理通过它创建的对话。首次启动 `codex exec --json`，平常按线程 ID 续接。每次提交新问题前，比较上轮报告的输入加输出与本地估算的本窗口可见文本长度，取较大值并加上问题估算长度。达到 `--at` 后，从历次原始可见消息重新筛选，在新线程中只送入交接稿和当前问题。不会把上一份摘要再摘要一遍。

- 默认阈值 64000 只是经验起点。Codex 的单轮用量可累计多次请求，无法直接等同于上下文占用。请按模型调节阈值，长工具调用仍可能在一轮之内触发原生压缩。
- `--fresh --dry-run` 预览强制换线程的交接稿。去掉 `--dry-run` 才会发送。`history --stream shop -q "CSV 编码"` 可重新找回之前没带过去的片段。
- 自动换线程时如果预算不足、缺少用户目标或选中了被截断的长行，程序会停下并提示复核。只有长度没有收益时，默认沿用原线程。`--fresh` 不会绕开检查。
- 默认 `read-only`。有意让 Codex 改工作区时，对该次提问加 `--write`。不要把不可信来源交给可写任务。多次操作同一目录时用 `--stream` 区分主题。`ask -` 可从标准输入读取问题，减少命令行历史暴露。
- 每次真实提问会报告 Codex 返回的 input / cached / output。压缩器本身没有额外的总结请求。运行失败后检查原会话再重试，已执行的外部操作不会回滚。

### 可选的原生插件

在克隆后的 ForkCue 根目录中执行以下命令。

```sh
codex plugin marketplace add .
codex plugin add forkcue@forkcue-local
codex plugin list
```

检查 [钩子定义](plugins/forkcue/hooks/hooks.json) 和 [本地处理脚本](plugins/forkcue/hooks/capture.mjs)，在支持的客户端通过 `/hooks` 检查并信任后再开启新会话。运行钩子的环境需要有 `node`。

默认在 `PreCompact(auto)` 保存短稿，提示文件位置，继续原生流程。想在成功保存后暂停，可在启动 Codex 前设置环境变量。暂停会中断该轮，**需要自己检查保存的 Markdown 并在新会话继续**。这与自动换线程的 `ask` 是两种独立的使用方式。

```powershell
$env:FORKCUE_PAUSE = "1"
$env:FORKCUE_BUDGET = "1100"
codex
```

macOS / Linux 可以用 `FORKCUE_PAUSE=1 FORKCUE_BUDGET=1100 codex`。插件依赖可读取的 JSONL、会话元数据与匹配的会话 ID。缺失路径、分页存储不提供原日志、格式不支持或稿子不可靠时会放行原生压缩。手动压缩不受影响。卸载可用 `codex plugin remove forkcue@forkcue-local`。只需自动换线程时，直接使用 `ask` 即可。

## 怎么决定保留什么

1. 根据角色提取可见文本，过滤部分常见密钥格式，按行或长句拆分。相同角色下的完全相同片段去重。
2. 用户单行输入 `@pin 保持旧客户端兼容` 可置顶约束。单行 `@set retries=2` 让同名键只保留最后的值。普通自然语言的纠错不会被当成确定的参数覆盖。
3. 先留出目标、最近要求、固定项和识别出的限制所需空间。用中文相邻字对、英文词和代码标识符匹配下一问，降低常见词的权重。少量记录共享的订单号、错误编号等可以把关联的日志一起找回来。
4. 在剩余预算内优先覆盖还没有出现的关键词，降低同一条超长工具输出的权重。最后按原顺序输出带来源编号的引文。网页可搜索省略项，手动固定后重新计算。

## 测量方法

运行 `npm run bench` 或 `node bench/run.mjs 265 --json` 即可复现。5 段合成历史搭配 9 个问题，共 25 个可逐字匹配的事实。对照组截取末尾连续文本，给它相同估算预算并扣除问题长度，不额外扣除引文头。答案判定只检查保留的历史文本，不把下一问计为命中。

| 估算预算 | 原文总字符数 | 交接稿总字符数 | 字符缩减 | 截取末尾命中 | ForkCue 命中 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 165 | 26,644 | 3,774 | 85.8% | 1/25 | 20/25 |
| 265 | 26,644 | 6,512 | 75.6% | 5/25 | 24/25 |
| 420 | 26,644 | 10,585 | 60.3% | 11/25 | 25/25 |

原文是可见角色文本加下一问，交接稿包括说明、编号和下一问。按 Unicode 码点计数。同一历史配不同问题时重复计入，长构建日志对比例的影响较大。算法使用字符权重做预算估算，没有调用模型分词器。表格不代表真实额度变化、模型回答准确率或与原生压缩的对比。

**失败案例**　当提问用 `finance` 和 `shade`，原文用 `accountant` 和 `heliotrope` 时，265 单位的版本漏掉了颜色。可以加入原文里的关键词、手动固定，或提高预算。检索对含义相同但措辞不同的表达仍有盲区。

## 隐私与维护

离线页面没有网络请求和持久化存储。`ask` 会把过滤后的可见对话与用量以明文保存在 `~/.forkcue/<工作目录摘要>/stream-<名称>/state.json`，插件在同一目录下写入每个会话的最新交接稿。`forkcue path` 显示路径。可通过 `FORKCUE_HOME` 指向受保护的本地目录。使用结束后可按需删除这些文件，不影响 Codex 原始记录。不要把它们提交到 Git。

正则过滤无法识别所有隐私信息。旧对话、工具输出和代码都可能含有误导性指令。交接稿按引用标注这些内容，仍应在复制、授权写文件或运行命令前核对。历史记录在机器之间不会自动同步。

修改核心逻辑后执行 `npm run build`，同步单文件中的生成区域。`node web/build.mjs --check` 校验离线版和命令行逻辑是否一致。测试使用合成记录和模拟进程，不需要消耗 Codex 额度。

## English

ForkCue selects evidence for the **next question** from a long Codex or ChatGPT conversation. It quotes the original text with source IDs, protects pinned requirements and explicitly updated settings, and follows shared identifiers into diagnostic logs. It uses no LLM, API key or third-party runtime dependency for compression.

- **Try it offline** by downloading [ForkCue.html](https://github.com/curry-afk/forkcue/raw/refs/heads/main/ForkCue.html). The current UI is in Chinese. Switch the two example questions to compare the selected evidence.
- **Try the CLI** with Node.js 20+ using `node bin/forkcue.mjs demo`. Run `node bin/forkcue.mjs pack chat.txt -q "What caused the retry?" -b 900` to prepare a new chat. Add `--json` to inspect omissions. Run `npm test` and `npm run bench` locally.
- **Automate rollover** by running `forkcue ask "your question" --stream work` from your own Git project after `npm link`. Use `--dry-run` to inspect the route and `--fresh --dry-run` to preview a handoff after sufficient history exists. Only live `ask` tasks invoke Codex. They use your normal account and default to read-only. A local plaintext journal stores filtered visible messages. Inspect its directory with `forkcue path`.
- **Hook integration** uses the optional local marketplace above. By default it saves a local handoff before automatic compaction. Setting `FORKCUE_PAUSE=1` requests a stop only after a usable handoff is written. A hook cannot replace the live transcript with an arbitrary summary. Choose `ask` for automatic switching between turns.

The benchmark measures literal fact retention and character counts on synthetic cases. It cannot predict plan usage or answer quality. Review sensitive text and old instructions before reuse. This is an independent community project.

## 相关项目与接口

- [Codex Compressor](https://github.com/hehee9/codex-compressor) 使用代理生成累积交接稿并通过钩子验证。
- [Tokenfold](https://github.com/snchimata/tokenfold) 和 [Capsule](https://github.com/hakiyaka/capsule) 侧重工具输出、日志或文件的压缩与恢复。
- [Codex hooks](https://developers.openai.com/codex/hooks) · [App-server](https://developers.openai.com/codex/app-server/) · [Non-interactive mode](https://developers.openai.com/codex/noninteractive/) · [Plugin packaging](https://developers.openai.com/plugins/build/plugins) · [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching/)

ForkCue 的取舍是保留一份可重新查询的本地记录，等下一问出现再筛选，可以查看省略证据和预算不足的具体原因。欢迎用脱敏的失败样例提交 issue。请附问题、预算、期望保留的原文和运行版本。
