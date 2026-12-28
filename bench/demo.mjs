export const exampleQuery = '离线重试后为什么会重复扣库存？请定位幂等键的处理。';
export const secondQuery = '导出 CSV 为什么在 Windows Excel 打开会乱码？';

export function demo() {
  const events=[
    ['user','给小店的订单系统增加离线下单和对账导出。'],
    ['user','@pin 不能改变现有订单 API，必须兼容旧版客户端。'],
    ['user','@set retries=5'],
    ['assistant','在订单页添加了队列状态。把过期缓存的清理移到启动阶段。'],
    ['tool','src/queue.ts:81 离线重试会重新生成幂等键 request_id，而非沿用入队时的键。'],
    ['assistant','库存日志显示订单 A17 只有一次点击，却生成了两条扣减记录。'],
    ['tool','tests/offline.spec.ts FAIL duplicate debit on reconnect (A17)'],
    ['user','@set retries=2'],
    ['assistant','对账表新增日期、订单号和实付金额。'],
    ['tool','src/export.ts:52 CSV 编码使用 UTF-8，省略了 BOM。Windows Excel 将文件识别为本地编码。'],
    ['assistant','CSV 中的货币符号和汉字在导出预览里正常，打开文件后才乱码。'],
    ['tool','tests/export.spec.ts passed on Linux. No Windows runner.'],
    ['user','先看一下页面排版。'],
    ['assistant','移动端把订单时间放在金额下方，宽屏显示六列。'],
    ['tool',Array.from({length:72},(_,i)=>`render · screen ${i%18+1} · layout snapshot ok · viewport 1280×800`).join('\n')],
    ['assistant','核对了图标尺寸和间距，商品详情页的导航已恢复。'],
    ['user','接下来回到上次留下的问题。']
  ];
  return events.map(([role,text])=>({role,text}));
}

export function asText(messages) {
  return messages.map(({role,text})=>role+': '+text).join('\n');
}
