# wechat-digest 项目规则

## 一句话生成日报（推荐入口）

用户说「继续生成 <日期...> 公众号日报，全文模式」等指令时，**不要再手工逐步调用 fetch.mjs / gen-digest.mjs，也不要把验证码丢回给用户点**。直接运行一键编排器：

```bash
node run-digest.mjs 2026-11-19 2026-11-20 2026-11-21 --full
```

- 出现「全文模式」→ 加 `--full`；出现「不 push / 只本地」→ 加 `--no-push`；出现「不要播客 / 只文字」→ 加 `--no-podcast`
- 阶段：`fetch → captcha → digest → podcast → build → push → done`。`podcast` 会自动生成口播稿（`make-script.mjs`）→ 云希男声 mp3（`make-audio.mjs`，`audio/wechat-digest-<日期>.mp3`）→ RSS（`make-feed.mjs`，`site/feed.xml`，只保留最近 90 期）；播客失败不阻塞日报入库，错误在 DONE JSON 的 `podcast.errors`
- 播客订阅地址：`https://shjames.github.io/wechat-digest/feed.xml`；手机浏览器直接听：`https://shjames.github.io/wechat-digest/podcast.html`（由 `make-feed.mjs` 生成；部署时由 GitHub Actions 跑 `make-feed.mjs` + `build-site.mjs`，`audio/` 随仓库提交上线）
- API 配置：`api-env.mjs` 统一读取，优先级 `进程环境变量` > （可选）`api-config.json` > **`~/.workbuddy/models.json`**（WorkBuddy 自定义模型配置，取 `deepseek-flash` 的 `url`/`apiKey`）> `~/.claude/settings.json` 的 `env`。**不要依赖 `~/.claude/settings.json`**（cc-switch 切换 provider 会清掉其中 `ANTHROPIC_*`）；也不需要在项目里存 token 副本
- stdout 是 JSON：`DONE` 完成；`ERROR` 报错；`NEEDS_CAPTCHA_VISION`（退出码 10）表示需要你看图点验证码
- 验证码处理（全自动，见 `.workbuddy/skills/wechat-digest/SKILL.md`）：
  1. 用视觉能力打开输出里的 `screenshot` 截图，识别提示词对应的图片与「确定」按钮中心点
  2. `node captcha-solver.mjs click-seq "x,y x,y"`（坐标 = 截图像素坐标 / `scale`）
  3. `node captcha-solver.mjs verify` → `passed: true` 后
  4. `node run-digest.mjs --resume` 继续，直到 `DONE`
- 任务状态可用 `node run-digest.mjs --status` 查看，`--reset` 清空
- 完整工作流说明：`.workbuddy/skills/wechat-digest/SKILL.md`

## Git push 约定

本机（Windows + Git Bash / PowerShell）执行 git push 时，必须使用带 `-C` 参数指定项目路径的形式：

```
git -C C:\Users\suzhiquan\privateProject\wechat-digest push
```

**原因**：2026-08-25 在普通 `cd` 进目录后执行 `git push`，连续报 `Interrupted system call`（exit 126）；改用 `git -C <绝对路径> push` 后一次成功。

**执行要点**：
- 所有 git push / 提交操作优先用 `git -C "完整项目路径" <命令>`，不要先 `cd` 再执行
- push 失败时先换用 `-C` 形式重试，不要反复重试相同命令
- 若报 `could not read Username for 'https://github.com': terminal prompts disabled`（GCM 当前直接退出失效），改用 wincred helper：
  `git -c credential.helper= -c credential.helper=wincred -C "C:/Users/suzhiquan/privateProject/wechat-digest" push origin main`
