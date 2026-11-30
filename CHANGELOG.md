# Cornotes 版本记录

## V1.2.24 · 2026-11-30
- Web 原型增量更新：历史主干接缝采用与原冠相同的截面宽度及色层；旧记录节点在窄屏分配间距，媒体解码前后预留稳定尺寸；历史详情返回按实际深度及旋转角恢复锚点。
- 历史滑动轴判定和 Web 单指 pointer capture/cancel 处理改进；普通模式、初始冠体、分组导航、内嵌资源和独立生物展示页未重做。
- 完整 index.html 与 marine-preview.html 正文均通过 Git blob 读取；index.html 内含 225 个资源键。普通 contents 接口为空、raw 接口报大小错误；当前执行环境 git clone DNS 不可达。未运行真实浏览器。
- 源码级回归：`node tests/history-smoke.cjs`。以 mock Canvas 执行实际 colony-scene 模块，4 个宽度（280/320/375/430）× 6 个历史数量（0/1/20/21/100/500），24 组通过；初始最多20条、全历史 ID 可访问、上下边界、历史点击命中、旋转后锚点恢复与媒体尺寸稳定；500 条每帧历史行数不超过8（非 FPS 测量）。完整 inline script 语法检查通过。
- 未验收：真实手机触控/惯性、重力感应、浏览器绘制效果、实际 FPS/内存、混合记录业务流程、切组/详情 UI 实测、瀑布流、生物模型审美、Pages 新部署。微信真实工程仍未确认；不要把 Web 预览误作小程序。
- 恢复基准分支 cornotes-recovery-20261130.1 保留不动，main 为继续开发入口。改动文件：index.html、tests/history-smoke.cjs、交接文档及 CHANGELOG.md；本条所属 Git commit 即对应版本的可追溯提交。

## V1.2.23 · 迁移基准
完整历史连续主干、滚动惯性、有限媒体缓存；原始恢复点见 RECOVERY.md。早期功能见 HANDOVER.md。
