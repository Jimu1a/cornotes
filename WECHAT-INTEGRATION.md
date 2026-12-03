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

## 适配层候选（本地）

`native-sync-reference/server/` 增加可独立构建的知晓云收件函数入口与 8 项本地模拟测试。默认不写入；诊断模式只记录平台外层调用来源与 V2 消息结构是否匹配。生产真实 eventType、收件表访问权限及写入仍待验证；本地通过不代表部署、公众号正式接入或生产同步完成。详见 [适配与验收说明](native-sync-reference/server/MINAPP-WECHAT-RUNTIME.md)。

## 收件候选与上线门槛

本分支只保存参考源码、测试和交接，不是完整原生小程序，也不会触发部署。网页 `main` 无需改动。账号绑定页默认不连接云端。

候选拆成 [收件入口](native-sync-reference/server/MINAPP-WECHAT-RUNTIME.md)、
[绑定逻辑](native-sync-reference/server/MINAPP-WECHAT-BINDING.md)、
[小程序绑定页](native-sync-reference/miniprogram/WECHAT-BINDING-PAGE.md)、
[绑定账号文字收件](native-sync-reference/server/MINAPP-WECHAT-ACCOUNT-ROUTE.md)、
[图片私有暂存](native-sync-reference/server/MINAPP-WECHAT-IMAGE-STAGE.md)。
六组本地模拟测试共 39 项。图片暂存不是永久保存，也没有访问真实微信媒体或对象存储。

按顺序完成：

1. **真实回调**：先在隔离环境确认公众号消息确实触发云函数，核实平台实际传入的外层触发来源；诊断不写库，不记录消息正文、用户标识或凭据。参见[知晓云函数事件格式](https://doc.minapp.com/cloud-function/node-sdk/start/code-format.html)和[微信消息触发器 V2](https://doc.minapp.com/support/guide/trigger-v2-guideline.html)。
2. **数据权限与持久化**：确认绑定表已创建，收件表和同步表禁止跨账号读写。把候选的绑定、收件和去重接到服务端实际事务或具备等价原子保证的存储，不能用先查后写代替。图片接真实 MediaId 下载及私有持久存储；仅授权所有者访问。
3. **接入原生小程序**：把绑定页和收件导入接到实际发布的原生工程和已登录会话。使用测试构建，不改网页原型，不把密钥或部署配置放入仓库。
4. **验收后发布**：账号 A 从公众号发文字和图片，小程序能看到且重开仍在；重复送达只留一条。账号 B 看不到，解绑后不会再写入 A。完成这次双账号联调后，再部署云函数和发布小程序。
