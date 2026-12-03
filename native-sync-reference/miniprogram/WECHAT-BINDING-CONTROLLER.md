# 小程序绑定入口控制器候选（未接页面）

core/wechat-binding-controller.ts 复用现有 baasSession.current/run。
它只处理真实会话下的申请码、查询、过期和解绑，不在本地存储或日志保存码，
不向 transport 传账号 ID、scope、OpenID，也不根据临时结果推断绑定成功。

原生页面尚未交接。收到真实小程序主页（而非 GitHub 的 Web 原型）后，
接入生产验证通过的服务器方法以及页面生命周期：

- onShow 查询一次，显示申请码须由用户明确操作，状态未知不能显示「未绑定」。
- 页面根据 expiresAt 刷新倒计时，定时只读取快照，隐藏前调用 clear、
  取消页面定时器并清空页面 data，返回前台再查。不要把码写入 storage、URL、日志或遥测。
- 「已在公众号发送」由用户点击刷新，只有服务端确认 bound: true 才显示已绑定。
- 用户确认解绑后才调用 unlink；请求失败只提示刷新核实，不显示已解除。
- 切换账号或退出时立即清空视图，并忽略旧请求返回，传输接口只能从当前可信会话取得授权。
  整个页面替换和真实绑定入口暂未实现或在微信开发者工具验证。

传输协议候选：issue() -> { code, expiresAt } / null（已绑定），
status() -> { bound: boolean }，unlink() -> { status: 'unbound' }。
接口名不是生产云函数名，不能从此文档猜测线上连接方式。
生产仍依赖经过验证的微信触发类型、原子兑换和服务端权限。执行
sh miniprogram/build-wechat-binding-controller.sh 跑控制器测试，
含真实交接代码 baasSession 的登出竞态模拟，不代表已接真实微信 UI。
