# 微信接入交接

更新日期：2026-12-03。

公开仓库的 main 是 Web 原型。原生微信小程序在本地工作区的 staring-miniprogram 目录，包含 project.config.json、miniprogram/、server/ 和各自的测试。该原生工程的本地基线提交为 a549e57，知晓云相关改动仍在本地工作树。

## 已验证

- 知晓云免费版生产环境保留了原有的 cornotes_sync_ops、cornotes_wechat_inbox 和 cornotes_wechat_message 触发器。
- 已在生产后台创建并复查 cornotes_sync_ops.operation_id 的唯一索引 operation_id_1，以及 cornotes_wechat_inbox.message_key 的唯一索引 message_key_1。
- 本地同步会在上传失败后尝试拉取远端记录，并保留未上传的编辑。npm run test:all 通过，共 38 项小程序测试和 11 项公众号接收服务测试，包含这项回归测试。

## 未完成

- 私有 cornotes_wechat_bindings 建表表单已选择禁止客户端新增，并清空默认行权限。控制台提交后仍停留在表单，表尚未确认创建。继续前先复查实际表列表及提交响应。
- 核对原有收件表和同步表的访问权限。用两个独立账号验证越权读取与写入在服务端被拒绝。
- 选择并验证现有免费环境可用的媒体存储与授权机制，再部署账户绑定、去重重试、消息导入和回复流程。
- 在原生小程序完成绑定入口及生产同步联调。现有普通发布构建不启用知晓云 SDK，联调候选构建必须核对身份、表与权限后再使用。
- 云函数、小程序发布、真实跨设备同步和媒体持久化均未完成验收，当前不能上线。
