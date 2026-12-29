/* Service worker do Rota Perferro — cache para uso no celular + ícones do app.
 *
 * Por que os ícones ficam aqui: o editor deste projeto só grava arquivo de texto,
 * então os PNG do aplicativo (que o Android usa na instalação e na tela de
 * abertura) são guardados em base64 e entregues por este worker.
 * O ícone vetorial (public/icons/app-icon.svg) é o principal do manifest.
 *
 * Regras de segurança do projeto:
 * - NUNCA cacheia /api nem /backend (dado de cliente e login sempre vão à rede).
 * - NUNCA cacheia requisição de outro domínio (o backend fica fora deste worker).
 * - Navegação: rede primeiro; cache em caso de falha de conexão ou do servidor.
 */
// ACHADO NA RODADA DE TESTES DE CELULAR (19/11/2026)
//
// O cache era "cache primeiro": o JS e o CSS vinham do cache e só depois iam à
// rede. Consequência para o técnico: publicava-se a correção e o celular dele
// continuava rodando o arquivo antigo — inclusive botões que já tinham sido
// corrigidos apareciam pequenos, porque o CSS era o velho. Foi exatamente o
// que o teste automático viu enquanto o navegador limpo via a versão nova.
//
// Agora:
//  - HTML (navegação): rede primeiro e cópia completa da tela como reserva.
//  - JS/CSS/assets com hash no nome: cache primeiro (o nome muda a cada build,
//    então cache nunca serve arquivo velho).
//  - resto: rede primeiro.
//
const CACHE = 'rota-perferro-v5'
const CACHE_ANTERIOR = 'rota-perferro-v4'
const ASSET_COM_HASH = /^\/assets\/.+-[a-z0-9_-]{6,}\.(?:m?js|css|woff2?)$/i
const PRAZO_NAVEGACAO = 10_000

// PNG do aplicativo (base64 -> bytes na entrega)
const PNG_ICONS = {
  '/icons/icon-192.png':
    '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',
  '/icons/icon-512.png':
    'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIABAMAAAAGVsnJAAAAElBMVEWY0WqBw02AxEtLcDoTGSYSGSauJjU8AAAN6UlEQVR42u2d' +
    'PXfjuBWG79VOMSfFAOA0SWWTLtNk/F/yr7NOujQxpSmSNDsE4CZb7OqmkG19kZAsQQRIvCz2HNs7EvHwve+9+CT/lcq+FgQAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJDx9Smn' +
    'mxGvxToiIjKGrCkNgHjdWUeWiIgarkch8Cmn9qvWdo743hFRy1Q7XRQAr9puRURmEwTyPAqBfABYvWl/I+71N898V5ACxDxv2m+3' +
    'v2s13VwC2aRB3x21n9ZLdfPv/enPmQjg8z+Xh+0n+t9P9LkQBfi2I6LKHvy6VYWEgHzpHNHiqLlr78oA4JcrIr47bu1SigAgXzoi' +
    'und9ybGINOh/XxFVfWpf+xtnwiwUIGrZZwBERFSGB1ghuutv6q1LgSwAeLuixcCjLsEERVkaLvu5AAVYeesC9rigmz8Ab1eLQKS7' +
    '2QNQq94SYJwrAwAiXxaSSgA5FEL+d6eTCSCLELAcyvV67gBEOQ4I4MZZMIcQEJfy2ycwM6RnrgD/W/DPPHsPOJXnZO4A0lpAegBy' +
    'ogYwNHsFhP/MJfQGgzlg7qXwiSRw87mx9AoIP2Gefyl8wgIUFQ5g7mlQVDgEal+4BxRQCKW1gLyWyfV1hXjmCjjRPjP/ELBhAH7u' +
    'AFzaOjADDwia4ELNvg4IS4Bp/h6QtgzKHcDtLSDvOmAEC8hbAUzz9wCd2ALyzgIjWEByD5DEFpC1B4xhAVmHwBgWkB5AIM4VFeAB' +
    'oWejS0iDoa6wo8IBFG6CrHQRAAZbyaO0P2MFNJ7KVsA4AkieBjlpHZyzAnik7882Dda+DAAubRLMVwEjJcF8AYxTB+cMYCwTzLQ3' +
    'uLgrJgvopEkwAwCcNAlmMCwuKevgHDzApKyDM1CAcNIkmGsaNFw2AFZUjgf018GFp0HjqaAQ0GdmhpkC4J6HvdC6cAWM6IGRTXCz' +
    'A+zavnzj9UQBWLOJXvsRBDphHRwZgBhZEl19HuiIdXBcAMJduylhm8rIuTLWv6frCkc2Qf/Wfmp/XrJy52JL1xWOC0BU64jIGE0k' +
    'z0/+4g1/o1pAxBDwvzgiI52rDFnq3KM+zwg4qQXEAyBf/kZkWiLqOq7FrZ/qMw+FPZDKuBYQ70hN/2+3aT8RkX3546/i+E/u9IGY' +
    '7A+OSmr48xQ9QNSKuHv/cb0yJM/LS3xgZAXEAuA6oi87zZWlIWrPIqAPxgL0JAGwJV4REZmqNm8EpF2dzoYHfX/Wk1SAqBUpIqoa' +
    'I840jSaSpSZp/cmOjeznCjPREBAiIW7EWiJrbVUTyXdN6yf/wTNARhwPjQnAd8Qrqt/3wFnfaFp/17Ruvf2Q6w1EgFhrbc4KcKT2' +
    'joUWu7intSfqWhO+cXb3e2WQ7m09G2OMtS5TAKJWJIv9hspLQ50h6pYnVM2nkqD1xlhrrTVGRSfwKZoFvByeiiq2aVtD9Ez34ZJQ' +
    '7/WEDv9X8UY6Z8UR12x07FcOxAHA697zgGzTEp18T4D+ER5kUZ1dblC0VDWxCcQB4AZOQrEbW2h1qIOzmwf5cDzUGtsttz929uEu' +
    'Rw8YXOu0sYX1kz/TwQ/nhKzpnpd7tJ69ZAjgVMW7Dhkh7xR/Bx1oZ7qnQ2d5invgfKQscOqefiwD/r3je/tzQk61Tz0wVX4ecFqV' +
    '7QUvTHGqXfbBjHre+lgTI9IOx642vT0hq3vbT/SkaHoAaD0cu9s0sNsXFtMtBz4qpgvEAdCdQ2B4cIB76kDh7mnoo2K6wIhzg4NG' +
    'yO+1zc7YgB9uP3fOZQbgvPt5/j7w5N5Df5ssnWqH/UT8JBVANGiE+rBXIOo5BDXi23dGBbB+4t6KUFUHFiDcra6qO/IMgRMV4U4S' +
    '8N3fw0k1Xh4YeYHEc78RHvSBRZ1KK/HevjP2CpG2zwjfegOvB6gKt6tTAGSqAAYqwg2A2r0GwPLkx0SLgUi9wQ9VhDLogq8B0F7f' +
    '+8pWAQOpgHc4+h9ntE6mC6AvFWxGhpmEiNyXf5zxISs1XQDUM2nKm/8Yd1YATFwBfZOmYoho/fNSkberswC4KQOQ9rAc0EzGkLTf' +
    'rXo67yPYTRgASfv9kIDpWiJpzY/IxeepK9FyeWm12h3g9z9aIq9ovXwe+U5GrwO25cCOD4jqXl84eHb7rZpyCBDR+mm1JeDsiqqP' +
    'jZpO2gQ3BNqlfquI+ActPjjvKVkBMBcSMJv5blFu6IWTN78iTY5e5oTPVIs1RCSrRaL2J9409SyVsay5G9pBGuoP6hkAoNaZmixZ' +
    'umDlQ5x58pQhQETUWakM/XJB/ER6BJGWytpfL/+n/yX6z8vH/90fPn/ORwFXjdNLu7dLql6OGoSR6oArw3FnOeWieazLyQK93lYZ' +
    'Y5dTA6Cj3RBry5XhdlohEHOzMxttuXmcFgCJt9u3dkRGXPV4SlRurh7wGgcVhacHY4Xdp1h37GJ90KZdxlaaVpMJAY622/d9oaCR' +
    'l+Z+OnVAtGu7X4LVS6Nv7wGxAFzngtuZsZ05E1aL5vaZNxIAdRWAxbvYF3c77WKpHicTAlcVAvX76rh6T9hBApFsNxIAvqZzvqjd' +
    '11cJHLxilW1VT0UBVwBonPGv0X64AtDYW6eCaLvGLjeBr3ea1GJT+R0Ncxj/cD8JANpcHgB+G+3Hq2CVb6aQBa4ohRqlieht0YQ7' +
    'roxeHqO77i0KoUtN4Oudf432XhMgYlV96828Oi8AF1YCi7dtYm4T/j1jnWyr+wkogKorAmAr/r5lwDc1wngh4C+5yYfD02OlbyG4' +
    '7jHC/BQgF8RktT0xRoX6vmpxZISxzpqJB0B/vaAP8L7kVd6Cv3czBMvNKsJ4AD4eA9z0OGf/jA8fVYQ6OwD7yz3PMsA7v9PCNwD9' +
    'i2APjXAR66SNiADYfOyevu5ulHby7oIDEeb3hkc4vxAg+lgMLL7trXk/2blVLzupQEc7bysmAPURG1w87vWfttPjQ1vCWO0MlXuV' +
    'owLY/+UD7d/bUC5bBQzOe7NU71EQ79TNqIOi50tg8aj8GeZ/VBO/RgF/8zkq4HwJLBq133vcWUEf2AthbPV4v19AX33FnRlS543U' +
    'LZq7g96zk51ieLhxxlamcsS1yxQAu+bpPP0fNsCd9wXGclXRVSd23hQAKb5fXdB+Uf/a/mBDS0aNWIp68nJkAGwfTs3oVc3x898r' +
    'f04cOxT52OnYU2PGN+HwbPran/CKPje4V7AdP7+H3vb73Y2S4icNgFVgNqd6rPsPXXb9RdEUARDLa7Lue/ym37/314mO2f5brBBh' +
    'Wxk+XubFdaXF9bZfxCXzgFsskTGWH8zBAhdjjDn3zHF7N3EAZMRVpnLvBwAaw0aTHcxg/jeaUwjQ62K/Sl6P/zOsSWwogbsPd4wy' +
    'B0BkyJKpqvfaJtT8vTqQaNyTdW+3TM5syztzono78ECJfWZgGgDnV618cF6E0IgEclgl5uxlXcPZAEjaNchgqawc9x91WQo4Snu2' +
    'LAX4owNJnZT1tjl3UhKzBiDBifESFCBUNgB3bHlS1Ov22JatgP7BEFeQAnq2TReVBZxNKoAM3jma1gLSv3g54XhoHgpQhQNIHQHJ' +
    'AfR64EWrTqfqAe6s7tFsAciABUgxCkhtAakB+NIBDFQBxXjAkAXoYhQwEAHFKCC9BaQOAVc2AFGFA0hfBSQG4EsHMGgBhaTBHCwg' +
    '6dygW1PZIRAYDCljcnS4CjBFKCBkAa4EAJxBEkwKwBUOQDLoCKRVQMACyiiEckiCKQEEOwK6BA8YjgAuIQSCHQEpIQQ6yuJKBiD0' +
    'urgiTDAUAZrnDyBYBhlXgAIcle0BvsuiCsjvXOGNB86/DgiukGZVgAIkF7klGhQ93iSxmwRKMMFQEjB+9gASb5LIwQRDf4x2SlS+' +
    'AILjoQs1fwUEx0O5gBAIjofWfvYAspgVzbYUHrUOTFQIBcsg1jx/BYQigN3sQyBsAXUBWSCUBHjUMihDExzZA5MACM4JNX7+ACiP' +
    'SbGk4wGBjgDPXgHBJGA8zT8EQkmgpvmHAEtGEZBEAcMeqOuxIyAFgMBggDdUQAjklAOSKCCQBMaPgAQKCBwau7hjKkABkk0ZnJsH' +
    'pBBAVr3BxlEJADgrAaRQgB10AE0leIDLSgAZecCjT/K1CbJAfxp8UEkEkEIBvQ1d1GkEkEABum+zHD+OeHBMYgX0RkCTKAByMcGH' +
    'VAGQpBA63g1Q1U6XA4CO6p2dN2+WEQIHwz7VozJUEgBl9mY/qnQGmKoOeLnfKYcfGuUTtj/JeIBS78epL+paWJcGgN0Db14/0lTa' +
    'GqLSAJDyD9YSkTGSuv1pALCym9eOWE7d/kRjgmxsX0IsB0AWTc+pLwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAApy5X' +
    'OgBdOAC7ivIxnybafHGRFDBVANEmFZEFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcr7+D8vBGf6W9ZI8AAAAAElFTkSuQmCC',
  '/icons/apple-touch-icon-180.png':
    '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' +
    'AElFTkSuQmCC',
}

function pngResponse(pathname) {
  const b64 = PNG_ICONS[pathname]
  if (!b64) return null
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400',
    },
  })
}

async function buscarComPrazo(request, lerCorpo = false) {
  const controle = new AbortController()
  const timer = setTimeout(() => controle.abort(), PRAZO_NAVEGACAO)
  try {
    const resposta = await fetch(request, { signal: controle.signal })
    if (lerCorpo && resposta.ok && resposta.headers.get('Content-Type')?.includes('text/html')) {
      await resposta.clone().text()
    }
    return resposta
  } finally {
    clearTimeout(timer)
  }
}

async function buscarNoCache(request, aceitar = Boolean) {
  const url = new URL(typeof request === 'string' ? request : request.url, self.location.origin)
  // Os nomes com hash identificam bytes imutáveis, inclusive se o servidor envia Vary: Origin.
  const ignoreVary = ASSET_COM_HASH.test(url.pathname)
  for (const cacheName of [CACHE, CACHE_ANTERIOR]) {
    const resposta = await caches.match(request, { cacheName, ignoreVary }).catch(() => undefined)
    if (aceitar(resposta)) return resposta
  }
}

function arquivosDoApp(html) {
  if (!/<div\b[^>]*\bid=["']root["']/i.test(html)) return []
  const arquivos = new Set()
  for (const [, referencia] of html.matchAll(
    /<(?:script|link)\b[^>]*\s(?:src|href)=["']([^"']+)["']/gi,
  )) {
    const url = new URL(referencia, self.location.origin)
    if (
      url.origin === self.location.origin &&
      ASSET_COM_HASH.test(url.pathname) &&
      /\.(?:m?js|css)$/i.test(url.pathname)
    ) {
      arquivos.add(url.href)
    }
  }
  return [...arquivos]
}

function temCodigo(arquivos) {
  return arquivos.some((arquivo) => /\.m?js$/i.test(new URL(arquivo).pathname))
}

function arquivoValido(path, resposta) {
  if (resposta?.status !== 200) return false
  const tipo = resposta.headers.get('Content-Type') || ''
  if (/\.m?js$/i.test(path)) return /javascript|ecmascript/i.test(tipo)
  if (/\.css$/i.test(path)) return tipo.includes('text/css')
  return !tipo.includes('text/html')
}

let versaoSolicitada = 0

async function guardarApp(resposta) {
  if (resposta?.status !== 200 || !resposta.headers.get('Content-Type')?.includes('text/html'))
    return
  const versao = ++versaoSolicitada
  const arquivos = arquivosDoApp(await resposta.clone().text())
  if (!temCodigo(arquivos)) return
  const cache = await caches.open(CACHE)
  await Promise.all(
    arquivos.map(async (arquivo) => {
      const path = new URL(arquivo).pathname
      if (arquivoValido(path, await cache.match(arquivo, { ignoreVary: true }))) return
      const recurso = await buscarComPrazo(arquivo)
      if (!arquivoValido(path, recurso)) {
        throw new Error('Arquivo da aplicação indisponível.')
      }
      await cache.put(arquivo, recurso)
    }),
  )
  // Só substitui a cópia offline após obter os arquivos da mesma build.
  if (versao === versaoSolicitada) await cache.put('/', resposta)
}

async function abrirAppGuardado() {
  try {
    for (const cacheName of [CACHE, CACHE_ANTERIOR]) {
      const opcoes = { cacheName, ignoreVary: true }
      const shell = (await caches.match('/', opcoes)) || (await caches.match('/index.html', opcoes))
      if (!shell) continue
      const arquivos = arquivosDoApp(await shell.clone().text())
      const completos = await Promise.all(
        arquivos.map((arquivo) =>
          buscarNoCache(arquivo, (resposta) => arquivoValido(new URL(arquivo).pathname, resposta)),
        ),
      )
      if (temCodigo(arquivos) && completos.every(Boolean)) {
        return shell
      }
    }
  } catch {
    // Mesmo quando o armazenamento não funciona, a navegação recebe uma resposta.
  }
  return new Response(
    `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Rota Perferro · Sem conexão</title>
    <style>body{background:#0d131f;color:#f4f6fa;font:1rem system-ui;margin:0}
    main{max-width:32rem;margin:12vh auto;padding:1.5rem}p{line-height:1.55}a{color:#a6dc7a}</style>
    <main><h1>Sem conexão</h1>
    <p>O Rota não conseguiu abrir com a conexão atual. Quando a rede voltar, tente novamente.</p>
    <p>Os registros que você salvou no aparelho continuam guardados.</p>
    <a href="">Tentar novamente</a></main></html>`,
    {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    },
  )
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.allSettled([
      buscarComPrazo('/', true).then(guardarApp),
      ...['/manifest.json', '/icons/app-icon.svg'].map(async (path) => {
        const resposta = await buscarComPrazo(path)
        if (resposta.ok) await (await caches.open(CACHE)).put(path, resposta)
      }),
    ]).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  // Preserva a versão anterior se a instalação aconteceu durante uma falha.
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Ícones PNG do aplicativo: entregues a partir dos bytes guardados aqui.
  const icon = pngResponse(url.pathname)
  if (icon) {
    event.respondWith(icon)
    return
  }

  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/backend')) return

  if (request.mode === 'navigate') {
    const rede = buscarComPrazo(request, true).catch(() => null)
    event.waitUntil(rede.then((resposta) => guardarApp(resposta?.clone())).catch(() => undefined))
    event.respondWith(
      rede.then((resposta) => (resposta && resposta.status < 500 ? resposta : abrirAppGuardado())),
    )
    return
  }

  // Arquivos com hash no nome (`/assets/index-a1b2c3.js`): o nome muda a cada
  // build, então servir do cache é seguro e rápido.
  const temHash = ASSET_COM_HASH.test(url.pathname)

  if (temHash) {
    event.respondWith(
      buscarNoCache(request, (resposta) => arquivoValido(url.pathname, resposta)).then((cached) => {
        if (cached) return cached
        return fetch(request)
          .then((response) => {
            if (response.type === 'basic' && arquivoValido(url.pathname, response)) {
              const copy = response.clone()
              caches
                .open(CACHE)
                .then((cache) => cache.put(request, copy))
                .catch(() => undefined)
            }
            return response
          })
          .catch(() => Response.error())
      }),
    )
    return
  }

  // Todo o resto (inclusive sw.js, manifest e ícones que NÃO têm hash):
  // REDE PRIMEIRO, cache como reserva offline. Assim uma correção publicada
  // chega no celular do técnico na próxima abertura, não na próxima reinstalação.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone()
          caches
            .open(CACHE)
            .then((cache) => cache.put(request, copy))
            .catch(() => undefined)
        }
        return response
      })
      .catch(async () => (await buscarNoCache(request)) || Response.error()),
  )
})
