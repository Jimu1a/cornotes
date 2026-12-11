# 私有图片归档接线

本目录是公开的同步模块交接。部署须使用完整原生工程，并从私有环境读取生产配置。

- 在 model.ts 的 Block 中声明可选 attachmentId，并导出匹配 oa-、64 位十六进制摘要和 -media 后缀的 officialAttachmentId。小程序归并云端数据时保留该引用，切勿把下载后的本机路径写回笔记。
- 首页的图片流和详情渲染前，依据当前知晓云会话，通过 media.peek 获取已缓存文件路径。图片分类预取有限的可见记录。点击图片时调用 media.open，确认会话仍相同后，通过已有的 wx.previewImage 打开。旧记录在点击时按需读取。
- cornotes_wechat_media 表编号仅通过原生联调构建的 CORNOTES_BAAS_OFFICIAL_MEDIA_TABLE_ID 提供。云函数启用图片存储时使用同一生产附件表，不改动旧同步表、收件结构和现有触发器。
- 重建云函数时使用 node scripts/build-minapp-binding.mjs --inbox-sync 生成公共逻辑，再在私有环境使用既有生产 appId、身份摘要密钥及表编号初始化。生产候选与回退包均保留在忽略目录。部署前后分别核对云函数版本、真实收件、成功归档、同账号真机预览和双账号拒绝访问。
- 运行 npm run test:all。首次生产图片验收前仍需实测知晓云字段长度、读回行权限和原生设备图片显示。

知晓云生产发布候选分别执行 `node scripts/build.mjs --baas-release-candidate` 和 `node scripts/check-release.mjs --baas-release-candidate`。输出到忽略目录 dist-baas-release。完整工程如需重建该路径，请在原生工程的忽略规则中包含 dist-baas-release。发布检查验证知晓云 SDK 和原生项目、关闭诊断、私有附件和历史同步配置均符合要求。
