// ==UserScript==
// @name         B 站资源下载器 · 本地助手
// @namespace    bili-resource-downloader
// @version      0.3.1
// @match        https://yukinoside.github.io/BiliResourceDownloader-web/*
// @match        http://localhost:5173/*
// @match        http://127.0.0.1:5173/*
// @match        http://localhost:4173/*
// @match        http://127.0.0.1:4173/*
// @run-at       document-start
// @connect      api.bilibili.com
// @connect      api.live.bilibili.com
// @connect      bilibili.com
// @connect      b23.tv
// @connect      hdslb.com
// @connect      biliimg.com
// @connect      bilivideo.com
// @connect      bilivideo.cn
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @noframes
// ==/UserScript==
;(() => {
  const local = /^http:\/\/(localhost|127\.0\.0\.1):(5173|4173)$/.test(location.origin)
  const pages =
    location.origin === 'https://yukinoside.github.io' &&
    location.pathname.startsWith('/BiliResourceDownloader-web/')
  if (!local && !pages) return
  const paths = new Set([
    '/x/web-interface/view',
    '/x/web-interface/card',
    '/x/web-interface/nav',
    '/x/web-interface/wbi/search/type',
    '/x/polymer/web-dynamic/v1/detail',
    '/x/garb/v2/user/suit/benefit',
    '/x/garb/v2/mall/home/search',
    '/x/emote/package',
    '/x/emote/setting/panel',
    '/x/vas/dlc_act/act/basic',
    '/x/vas/dlc_act/asset_bag',
    '/x/vas/dlc_act/lottery_home_detail',
  ])
  const live = new Set([
    '/room/v1/Room/get_info',
    '/live_user/v1/Master/info',
    '/xlive/web-ucenter/v2/emoticon/GetEmoticons',
  ])
  const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window
  const active = new Map()
  pageWindow.addEventListener('message', (event) => {
    const msg = event.data
    if (
      event.origin !== location.origin ||
      (event.source !== pageWindow && event.source !== window) ||
      msg?.channel !== 'bili-downloader-request' ||
      typeof msg.id !== 'string'
    )
      return
    if (msg.cancel === true) {
      const request = active.get(msg.id)
      active.delete(msg.id)
      request?.abort()
      return
    }
    let finished = false
    const reply = (data, error) => {
      finished = true
      active.delete(msg.id)
      pageWindow.postMessage(
        { channel: 'bili-downloader-response', id: msg.id, data, error },
        location.origin,
      )
    }
    if (msg.url === 'ping') return reply(true)
    try {
      const u = new URL(msg.url)
      const media = /\.(hdslb\.com|biliimg\.com|bilivideo\.(com|cn))$/.test(
        u.hostname,
      )
      const short =
        u.hostname === 'b23.tv' && /^\/[a-z0-9]+\/?$/i.test(u.pathname)
      const api =
        (u.hostname === 'api.bilibili.com' && paths.has(u.pathname)) ||
        (u.hostname === 'api.live.bilibili.com' && live.has(u.pathname))
      if (
        u.protocol !== 'https:' ||
        u.port ||
        u.username ||
        u.password ||
        !(api || media || short)
      )
        throw Error()
      const headers = { Referer: 'https://www.bilibili.com/' }
      const offset = msg.offset
      if (media && Number.isSafeInteger(offset) && offset >= 0) {
        headers.Range = 'bytes=' + offset + '-' + (offset + 4194303)
      }
      const handle = GM_xmlhttpRequest({
        method: 'GET',
        url: u.href,
        anonymous: !api,
        timeout: 60000,
        headers,
        responseType: media ? 'arraybuffer' : 'text',
        onload: (r) => {
          if (headers.Range && r.status === 206) {
            const range = /^content-range:\s*bytes (\d+)-(\d+)\/(\d+)/im.exec(
              r.responseHeaders,
            )
            if (
              !range ||
              Number(range[1]) !== offset ||
              Number(range[2]) - offset + 1 !== r.response.byteLength ||
              Number(range[2]) >= Number(range[3])
            ) {
              return reply(null, '资源分段响应无效')
            }
            return reply({ bytes: r.response, total: Number(range[3]) })
          }
          if (headers.Range && offset > 0) return reply(null, '资源分段中断')
          if (r.status !== 200) return reply(null, '请求失败 HTTP ' + r.status)
          if (short) return reply(r.finalUrl)
          if (media) return reply(r.response)
          try {
            const result = JSON.parse(r.responseText)
            if (u.pathname === '/x/web-interface/nav')
              result.data = {
                wbi_img: result.data?.wbi_img,
                isLogin: result.data?.isLogin,
                uname: result.data?.uname,
              }
            reply(result)
          } catch {
            reply(null, '接口未返回有效 JSON')
          }
        },
        onerror: (err) =>
          reply(
            null,
            `网络错误（${u.hostname}）${err?.error ? ' · ' + err.error : ''}，请检查脚本授权或网络`,
          ),
        ontimeout: () => reply(null, '请求超时'),
      })
      if (!finished && handle) active.set(msg.id, handle)
    } catch {
      reply(null, '脚本拒绝此请求')
    }
  })
  pageWindow.postMessage({ channel: 'bili-downloader-ready' }, location.origin)
})()
