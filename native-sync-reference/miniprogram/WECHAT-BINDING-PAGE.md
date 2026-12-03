# 微信原生绑定页候选（未接现网）

目录 pages/wechat-binding/ 内含 Page 注册、WXML、WXSS 和页面 JSON。
默认无云函数名和配置；没有已挂接的真实会话及经验证的 transport 时，不发送请求。

完整原生工程接入时，在已有注册结构中加入页面路径 pages/wechat-binding/page，
并由「我的」配置进入该页面。不要用这几个文件替换整个 app.json、既有主页或视觉。
应用侧为此页面创建专用 controller，只有生产收件/兑换和权限验收后才从
getWechatBindingMount() 返回 { session, controller }；未就绪返回 null。
挂载的 session 必须是创建 controller 时使用的同一真实 baasSession 对象。
账号退出或切换前应用应同步调用当前页的 onWechatBindingSessionChanged，
确保立即清空；每秒可见倒计时也会检测会话变化，不进行轮询请求。
必须将先前独立的控制器候选一同应用。

验证码只进入可见的页 data，不进入存储、链接、日志或应用写入的剪贴板。
隐藏或卸载会清空显示、停止计时，并丢弃迟到请求。解绑弹窗确认保留当前会话对象，
切号、重新登录或离开页面后旧弹窗结果不能触发解绑。

执行 sh miniprogram/build-wechat-binding-page.sh 可复测。使用 Node 模拟 Page 与 wx，
并验证 WXML 事件绑定/页面结构；尚未在微信开发者工具或真机打开，未对生产做任何操作。
