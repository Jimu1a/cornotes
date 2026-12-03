# 知晓云公众号收件入口候选（未部署）

本目录可独立构建、验证收件适配层，不等同于完整原生小程序。运行
`sh build-minapp-wechat.sh`（Node 22+、npm、首次构建需获取固定版本 esbuild）。
产物 `../.ingest-dist/server/cornotes-wechat-cloud.js` 使用 Node.js 12
目标语法、`exports.main(event, callback)` 和全局 `BaaS`，仅供审查。
默认禁用，无真实 AppID、环境凭据或云端改动；不要提交生成目录或私有配置。

## 上线前一次性检查

1. 不替换现有生产函数。由具备云后台权限的操作者把单文件用于独立诊断函数，
   只在该诊断副本内把 `configured.mode` 改为 `probe`，由隔离环境的微信消息
   V2 触发器引发一次真实日志。对照该触发器的执行记录核对外层 `eventType`，
   以及 `hasWeChatMessageSubject` 与 `hasObjectPayload` 都为 true。
   诊断不触表、不校验发件人、不记 request、微信消息内容、AppID、账号或凭据。
   不能用小程序 SDK 调用或控制台手工构造事件作为微信来源证据。
2. 核实 `cornotes_wechat_inbox` 禁止客户端写入、无公共/匿名读取或写入权限，
   且私有行权限不会把消息归入普通用户；确认真实环境为
   `message_key` 的唯一索引、`msg_type` 和 `body` 三个字段配置正确。
   用两个无管理员权限的测试账号确认不能读取收件表的原始消息。只有此步验证
   后才在**私有环境副本**配置 `privateAclVerified: true`。
3. 隔离环境配置真实来源和公众号 AppID，进入 live；不猜 `eventType`。
   先测真实文字、图片各一条、重复投递、错误来源和错误公众号。
   接收端仅确认私有收件行持久化，不代表已经图片迁移、绑定到用户或同步到小程序。
   存储错误保持失败；部分写入（例如字段类型冲突）不能记为成功，若已生成残缺行，
   先在后台人工核对并修复，再验证重试，不自动覆盖或删除。
4. 单独完成绑定表、一次性绑定和双账号隔离、媒体私有永久存储及跨设备验收。
   诊断完成后停用隔离日志触发器，再考虑生产发布。

文档：[云函数入口及事件格式](https://doc.minapp.com/cloud-function/node-sdk/start/code-format.html)、
[微信消息触发器 V2](https://doc.minapp.com/support/guide/trigger-v2-guideline.html)、
[数据表操作](https://doc.minapp.com/js-sdk/schema/)。
