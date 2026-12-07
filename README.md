# 珊瑚记 · Cornotes
个人信息记录工具的高保真移动端 Web 原型。当前恢复基线为 V1.2.23，产品与交互规范见 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)，开发续接见 [RECOVERY.md](RECOVERY.md)、[HANDOVER.md](HANDOVER.md)、[AGENTS.md](AGENTS.md)。已知问题与下一步见 [BUGS.md](BUGS.md)、[ROADMAP.md](ROADMAP.md)。资源见 [ASSETS.md](ASSETS.md)。

- index.html：当前独立 HTML 原型。
- marine-preview.html：海洋生物模型展示页。
- main：持续维护的开发基准；历史恢复点参见 RECOVERY。
- 本仓库为公开 Web 原型仓库，不等于微信小程序完整工程。不要把任何真实用户数据、微信密钥、云端凭据或私有开发包提交到此处。

当前增量版本 V1.2.32（恢复基线不变）。[版本记录](CHANGELOG.md) · [源码级历史回归](tests/history-smoke.cjs)，运行 `node tests/history-smoke.cjs`。Web 预览与微信工程分别维护。

最新独立网页验收版：[web-preview](web-preview/README.md)（连续记录列表、横竖多图排版和长按操作，保留原型基准）。
