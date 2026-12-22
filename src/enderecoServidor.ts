/**
 * O endereço do servidor é sempre https: o token da loja e os dados do cliente
 * vão em toda requisição. `http` só existe para desenvolver nesta máquina.
 *
 * Puro: o processo principal do Electron e o tablet usam o mesmo.
 */

/** Sem o www os nossos domínios redirecionam, e o redirecionamento perde o token. */
const COM_WWW: Record<string, string> = {
  'cardapia.shop': 'www.cardapia.shop',
  'nobreburguer.com': 'www.nobreburguer.com',
}

const NOSSOS = new Set(Object.values(COM_WWW))
const LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]'])

function normalizar(url: string, desenvolvimento: boolean): { url: string; subiu: boolean } | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  if (u.protocol === 'http:' && desenvolvimento && LOCAIS.has(u.hostname)) return { url, subiu: false }

  const host = COM_WWW[u.hostname] ?? u.hostname
  if (u.protocol === 'https:' && host === u.hostname) return { url, subiu: false }

  const subiu = u.protocol === 'http:'
  // `http://loja:80` já chega sem porta (é a padrão); outra porta é mantida.
  return { url: `https://${host}${u.port ? `:${u.port}` : ''}${u.pathname.replace(/\/+$/, '')}`, subiu }
}

/**
 * Endereço JÁ gravado. Um `http` antigo passa a `https` sozinho, em qualquer
 * domínio: recusar faria a loja sumir da tela e o balcão parar de receber pedido.
 * `null` só para o que nem é endereço.
 */
export function enderecoGravado(url: string, desenvolvimento: boolean): string | null {
  return normalizar(url, desenvolvimento)?.url ?? null
}

/** Endereço que a pessoa digitou agora. `http` nos nossos domínios vira `https`; nos outros, diz por que não. */
export function enderecoNovo(url: string, desenvolvimento: boolean): { url: string } | { erro: string } {
  const n = normalizar(url, desenvolvimento)
  if (!n) return { erro: 'Endereço inválido' }
  if (n.subiu && !NOSSOS.has(new URL(n.url).hostname)) {
    return { erro: 'Endereço recusado · use https://, para o código da loja não viajar aberto na rede' }
  }
  return { url: n.url }
}
