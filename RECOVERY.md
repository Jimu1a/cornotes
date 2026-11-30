# 跨对话恢复
仓库：https://github.com/conconconcong/cornotes
默认开发分支：main
原型源代码恢复点：V1.2.23 / 519f1bb77242d89cf3262dcf08fa5e6c045751ce
该 commit 不可变，可用 git checkout 或 git show 获取原型。交接文档在其后的 main 提交中。若 main 后续更新，以最新有效 commit 为主，历史恢复点只用于比较，不回退覆盖。
## 新对话第一条指令
继续开发「珊瑚记 · Cornotes」。直接连接 GitHub https://github.com/conconconcong/cornotes，读取 main 最新源码以及 AGENTS.md、HANDOVER.md、RECOVERY.md、ASSETS.md、DESIGN_SYSTEM.md、BUGS.md、ROADMAP.md。原型迁移基准 V1.2.23 (519f1bb77242d89cf3262dcf08fa5e6c045751ce)。不要重新设计，不要依赖历史聊天；先检查真实源码与资源是否完整，并核对当前验收状态。继续修复连续历史珊瑚、海洋生物模型、图片瀑布流及移动端体验，每轮把真实修改、验证状态和交接文档提交 GitHub。微信小程序工程另行核对，不得将 HTML 预览误作已完成小程序。
## 恢复检查
git clone https://github.com/conconconcong/cornotes.git
git log -8 --oneline
检查 index.html 与 marine-preview.html 非空及相关资源；用静态 HTTP 服务预览并在手机浏览器测试。原始 GitHub 文件或 clone 可绕开内容接口的大文件限制。保持仓库现有 Pages 配置，发布后单独验证预览链接和版本。

## V1.2.24 恢复补充
main 当前版本见 index.html title 与 CHANGELOG.md。迁移分支 cornotes-recovery-20261130.1 固定于 11866de92bf8851083bd4aebbe4c46ed2cd721a3。大 HTML 若 contents 或 raw 接口失败，可读取递归 Git tree 确认 blob SHA，再用 Git blob 接口恢复完整正文。验证脚本：node tests/history-smoke.cjs。真实浏览器验收仍需进行；不要将模拟 Canvas 测试当作设备验收。
