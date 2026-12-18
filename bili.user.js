// ==UserScript==
// @name         Pixel Box · 本地助手
// @namespace    pixel-box
// @version      0.3.3
// @match        https://yukinoside.github.io/pixel-box/*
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
  const local = /^http:\/\/(localhost|127\.0\.0\.1):(5173|4173)$/.test(
    location.origin,
  )
  const pages =
    location.origin === 'https://yukinoside.github.io' &&
    location.pathname.startsWith('/pixel-box/')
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
      if (finished) return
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
      const offset = msg.offset
      const video = media && /\.(mp4|webm|flv)$/i.test(u.pathname)
      let handle
      active.set(msg.id, {
        abort() {
          finished = true
          handle?.abort()
        },
      })

      function send(desktop) {
        const headers = desktop
          ? { 'User-Agent': '111' }
          : { Referer: 'https://www.bilibili.com/' }
        if (media && Number.isSafeInteger(offset) && offset >= 0) {
          headers.Range = 'bytes=' + offset + '-' + (offset + 4194303)
        }
        let settled = false
        function complete(data, error) {
          if (finished || settled) return
          settled = true
          if (error && video && !desktop) return send(true)
          reply(data, error)
        }
        try {
          const current = GM_xmlhttpRequest({
            method: 'GET',
            url: u.href,
            anonymous: !api,
            // Both video attempts share the page bridge's 65 second timeout.
            timeout: video ? 30000 : 60000,
            headers,
            responseType: media ? 'arraybuffer' : 'text',
            onload: (r) => {
              if (
                video &&
                (!r.response?.byteLength ||
                  /^content-type:\s*(text\/|application\/(json|xml))/im.test(
                    r.responseHeaders,
                  ))
              ) {
                return complete(
                  null,
                  r.status === 200
                    ? '未收到有效视频数据'
                    : '请求失败 HTTP ' + r.status,
                )
              }
              if (headers.Range && r.status === 206) {
                const range =
                  /^content-range:\s*bytes (\d+)-(\d+)\/(\d+)/im.exec(
                    r.responseHeaders,
                  )
                if (
                  !range ||
                  Number(range[1]) !== offset ||
                  Number(range[2]) - offset + 1 !== r.response.byteLength ||
                  Number(range[2]) >= Number(range[3])
                ) {
                  return complete(null, '资源分段响应无效')
                }
                return complete({ bytes: r.response, total: Number(range[3]) })
              }
              if (headers.Range && offset > 0)
                return complete(null, '资源分段中断')
              if (r.status !== 200)
                return complete(null, '请求失败 HTTP ' + r.status)
              if (short) return complete(r.finalUrl)
              if (media) return complete(r.response)
              try {
                const result = JSON.parse(r.responseText)
                if (u.pathname === '/x/web-interface/nav')
                  result.data = {
                    wbi_img: result.data?.wbi_img,
                    isLogin: result.data?.isLogin,
                    uname: result.data?.uname,
                  }
                complete(result)
              } catch {
                complete(null, '接口未返回有效 JSON')
              }
            },
            onerror: (err) =>
              complete(
                null,
                `网络错误（${u.hostname}）${err?.error ? ' · ' + err.error : ''}，请检查脚本授权或网络`,
              ),
            ontimeout: () => complete(null, '请求超时'),
          })
          if (!settled) handle = current
        } catch (error) {
          complete(null, error?.message || '助手无法发起请求')
        }
      }
      send(false)
    } catch {
      reply(null, '脚本拒绝此请求')
    }
  })
  pageWindow.postMessage({ channel: 'bili-downloader-ready' }, location.origin)
})()
