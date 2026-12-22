import { formatOrderQrPayload } from './barcodePayload'
import { observacaoSemAgendamento, quandoNaComanda } from './agendamento'
import { orderLabel, origemLabel } from '../electron/receiptFormat'
import type { CobrancaMarketplace } from './types'

/**
 * O CONTEÚDO da comanda, sem saber como vai ser impresso.
 *
 * Mora em src/ e não em electron/ porque é puro (sem Node, sem Electron) e tem
 * dois consumidores: o processo principal do desktop (electron/escpos.ts, que
 * desenha em ESC/POS pelo spooler do Windows ou em HTML) e o app Android
 * (src/android/escpos.ts, que desenha em ESC/POS para a impressora Bluetooth).
 * Uma comanda só — cupom diferente por aparelho confunde quem monta o pedido.
 */

// ── Normalização ASCII (acento vira lixo em térmica) ─────────────────────────
export function ascii(s: unknown): string {
  return String(s ?? '')
    // Pontuação que a térmica não tem vira o equivalente ASCII, não "?".
    .replace(/[·•]/g, '-')
    .replace(/[—–−]/g, '-')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '?')
}

export type LineOpts = { center?: boolean; bold?: boolean; double?: boolean; qr?: boolean }

/**
 * Uma linha da comanda, ainda sem saber como vai ser impressa.
 *
 * Existe porque havia DUAS comandas mantidas em paralelo: esta, em ESC/POS, e
 * uma em HTML no main.ts, usada como reserva quando o ESC/POS falha. Elas
 * divergiram — dinheiro formatado diferente, outro texto de fecho, e, o que
 * importa de verdade, a de HTML nunca imprimia a observacao POR ITEM. O cliente
 * pedia sem cebola e a cozinha nao ficava sabendo, mas so nos dias em que a
 * reserva entrava. Agora o conteudo nasce aqui, uma vez, e cada meio so o
 * desenha.
 */
export interface ReceiptLine extends LineOpts {
  text: string
}

const ln = (text: string, opts: LineOpts = {}): ReceiptLine => ({ text, ...opts })

// ── Layout (32 col em 58mm, 48 col em 80mm) ─────────────────────────────────
function layout(width: number) {
  const ctr = (s: string) => {
    const pad = Math.max(0, Math.floor((width - s.length) / 2))
    return ' '.repeat(pad) + s
  }
  const row = (l: string, r: string) => {
    const maxL = width - r.length - 1
    const lt = l.length > maxL ? l.substring(0, maxL) : l
    return lt + ' '.repeat(Math.max(0, width - lt.length - r.length)) + r
  }
  const wrap = (value: string) => {
    const words = ascii(value).trim().split(/\s+/).filter(Boolean)
    const lines: string[] = []
    let cur = ''
    for (const word of words) {
      if (!cur || cur.length + word.length + 1 <= width) cur = cur ? `${cur} ${word}` : word
      else { lines.push(cur); cur = word }
    }
    if (cur) lines.push(cur)
    return lines
  }
  return { ctr, row, wrap, div: '-'.repeat(width), dbl: '='.repeat(width) }
}

const PAYMENT: Record<string, string> = {
  pix: 'Pix', cash: 'Dinheiro', credit_card: 'Credito', debit_card: 'Debito',
  meal_voucher: 'Vale Ref.', food_voucher: 'Vale Alim.', ifood_online: 'Pago no iFood',
}

// Cartao tem dois caminhos: cobrado online (pedido ja pago) ou na maquininha,
// na entrega. Sem esta marca a comanda sai igual nos dois casos e o entregador
// pode sair sem a maquina.
function rotuloPagamento(order: ReceiptOrder): string {
  const base = PAYMENT[order.payment_method as string] || ascii(order.payment_method)
  return order.card_on_delivery ? `${base} (NA ENTREGA)` : base
}

/** "31980012778" vira "(31) 98001-2778". A central do iFood vem com ramal e fica como veio. */
function telefoneNaComanda(order: ReceiptOrder): string {
  const cru = ascii(order.customer_phone).trim()
  if (order.channel === 'ifood') return cru
  let digitos = cru.replace(/\D/g, '')
  if (digitos.length > 11 && digitos.startsWith('55')) digitos = digitos.slice(2)
  return digitos.length === 10 || digitos.length === 11
    ? `(${digitos.slice(0, 2)}) ${digitos.slice(2, -4)}-${digitos.slice(-4)}`
    : cru
}

const FORMA_NA_PORTA: Record<string, string> = {
  cash: 'EM DINHEIRO', credit_card: 'NO CARTAO DE CREDITO', debit_card: 'NO CARTAO DE DEBITO',
  meal_voucher: 'NO VALE REFEICAO', food_voucher: 'NO VALE ALIMENTACAO',
}

export type ReceiptOrder = Record<string, unknown>

interface IfoodPayload {
  createdAt?: string
  merchant?: { name?: string }
  customer?: { ordersCountOnMerchant?: number; segmentation?: string }
  total?: { orderAmount?: number; benefits?: number }
}

export function buildReceiptLines(
  order: ReceiptOrder,
  width: 32 | 48 = 32,
  includeReadyQr = false
): ReceiptLine[] {
  const { ctr, row, wrap, div, dbl } = layout(width)
  const R = (cents: number) => 'R$' + (Number(cents) / 100).toFixed(2).replace('.', ',')
  /** Reais decimais (o iFood manda assim no total), não centavos. */
  const Rf = (reais: number) => 'R$' + Number(reais).toFixed(2).replace('.', ',')

  const ep = (order.external_payload ?? null) as IfoodPayload | null
  const isIfood = order.channel === 'ifood'
  // Data/hora: no iFood, quando o pedido foi feito de verdade (createdAt do
  // payload), não quando nós ingerimos.
  const dataPedido = (isIfood && ep?.createdAt) || (order.created_at as string)
  const date = new Date(dataPedido).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit',
  })
  const nomeLoja = ascii(ep?.merchant?.name || order.store_name || '').trim()
  const nPedidosCliente = typeof ep?.customer?.ordersCountOnMerchant === 'number'
    ? ep.customer.ordersCountOnMerchant
    : null

  const items = (order.order_items as Record<string, unknown>[]) || []
  const isPickup = order.fulfillment_type === 'pickup'
  const pickupAddress = ascii(order.pickup_address).trim()

  const addrLine = [
    ascii(order.address), ascii(order.address_number),
    order.address_complement ? ascii(order.address_complement) : '',
  ].filter(Boolean).join(', ')
  const cityLine = [
    order.neighborhood ? ascii(order.neighborhood) + ' - ' : '',
    ascii(order.city), order.state ? '/' + ascii(order.state) : '',
  ].join('')

  const out: ReceiptLine[] = []

  out.push(ln('*** COMANDA ***', { center: true, bold: true }))
  if (nomeLoja) out.push(ln(nomeLoja, { center: true, bold: true }))
  out.push(ln(`Pedido: ${date}`, { center: true }))
  out.push(ln(`--- ${origemLabel(order.channel as string)} ---`, { center: true, bold: true }))
  out.push(ln(div))

  // Número do pedido em destaque (dobro de altura).
  out.push(ln(`#${orderLabel(order as never)}`, { bold: true, double: true }))
  // Agendado: logo abaixo do número, em letra dobrada — quem pega a comanda
  // da impressora precisa saber de cara que o pedido é para depois.
  const quandoAgendado = typeof order.scheduled_for === 'string' ? quandoNaComanda(order.scheduled_for) : ''
  if (quandoAgendado) {
    out.push(ln('AGENDADO PARA', { center: true, bold: true, double: true }))
    out.push(ln(quandoAgendado, { center: true, bold: true, double: true }))
  }
  if (isIfood && order.ifood_pickup_code) {
    out.push(ln(`Codigo de coleta: ${ascii(order.ifood_pickup_code)}`, { bold: true }))
  }
  out.push(ln(ascii(order.customer_name)))
  out.push(ln(telefoneNaComanda(order)))
  if (nPedidosCliente !== null) {
    out.push(ln(
      nPedidosCliente <= 0
        ? 'Cliente novo na loja'
        : `Cliente: ${nPedidosCliente} pedido${nPedidosCliente === 1 ? '' : 's'} na loja`,
      { bold: nPedidosCliente <= 0 }
    ))
  }
  out.push(ln(div))

  if (isPickup) {
    out.push(ln('*** RETIRADA ***', { center: true, bold: true }))
    for (const l of wrap(`RETIRAR EM: ${pickupAddress || 'CONFIRMAR COM A LOJA'}`)) out.push(ln(l))
  } else {
    for (const l of wrap(addrLine)) out.push(ln(l))
    for (const l of wrap(cityLine)) out.push(ln(l))
  }
  out.push(ln(div))

  for (const item of items) {
    const tam = item.variation_name ? ` ${ascii(item.variation_name as string)}` : ''
    const nomeItem = `${item.quantity}x ${ascii(item.product_name)}${tam}`
    const preco = R(item.subtotal_cents as number)
    if (nomeItem.length + preco.length + 1 <= width) {
      out.push(ln(row(nomeItem, preco)))
    } else {
      // Nome longo: QUEBRA em linhas próprias (não corta) e o preço à direita
      // logo abaixo.
      for (const l of wrap(nomeItem)) out.push(ln(l))
      out.push(ln(row('', preco)))
    }
    const grupos = (item.addon_selections as { selectedOptions: { name: string }[]; pricingRule?: string; groupPriceCents?: number }[]) || []
    for (const g of grupos) {
      if (g.pricingRule && g.pricingRule !== 'sum') {
        // Sabores de pizza: uma linha com os sabores + a regra + o preço.
        const nomes = g.selectedOptions.map((o) => ascii(o.name)).join(' / ')
        const rot = g.pricingRule === 'average' ? 'media' : 'maior'
        for (const l of wrap(`  ${nomes} (${rot})`)) out.push(ln(l))
        out.push(ln(row('', R(g.groupPriceCents ?? 0))))
      } else {
        for (const o of g.selectedOptions) out.push(ln(`  + ${ascii(o.name)}`))
      }
    }
    // O cliente escreve até 140 letras no cardápio ("sem cebola, ponto bem
    // passado"): quebra por palavra. Numa linha só a impressora parte a palavra
    // no meio e a cozinha lê "sem ceb".
    if (item.notes) for (const l of wrap(`OBS: ${item.notes as string}`)) out.push(ln(l, { bold: true }))
  }

  out.push(ln(div))
  // Marketplace com a fatura calculada no servidor: as linhas que o app do
  // iFood mostra e quem cobra na porta. O `total_cents` é o valor da LOJA
  // (sem taxa de serviço, sem desconto) — impresso como "TOTAL" ele já mandou
  // o entregador cobrar errado. Sem o resumo (canal próprio, servidor antigo),
  // a comanda é a de sempre.
  const resumo = (order.cobranca_marketplace ?? null) as CobrancaMarketplace | null
  if (resumo) {
    if (resumo.itensCents !== null) out.push(ln(row('Itens', R(resumo.itensCents))))
    if (resumo.entregaCents !== null) out.push(ln(row('Entrega', R(resumo.entregaCents))))
    if (resumo.taxaServicoCents > 0) out.push(ln(row(`Taxa servico ${ascii(resumo.marketplace)}`, R(resumo.taxaServicoCents))))
    if (resumo.descontoCents > 0) out.push(ln(row('Desconto', '-' + R(resumo.descontoCents))))
    out.push(ln(dbl))
    const totalCliente = R(resumo.totalClienteCents)
    const rotuloTotal = 'TOTAL PAGO PELO CLIENTE'.length + totalCliente.length + 1 <= width ? 'TOTAL PAGO PELO CLIENTE' : 'TOTAL CLIENTE'
    out.push(ln(row(rotuloTotal, totalCliente), { bold: true }))
    out.push(ln(dbl))
    const p = resumo.pagamento
    if (p) {
      for (const l of wrap(`Pagto: ${p.forma}`)) out.push(ln(l, { bold: true }))
      if (p.situacao === 'cobrar_loja') {
        // Valor em letra dobrada (16 colunas na 58 mm): é a linha que o
        // entregador não pode deixar de ler. O resto da frase ("em dinheiro
        // na entrega") vem logo embaixo.
        out.push(ln(`COBRAR ${R(p.aCobrarCents)}`, { center: true, bold: true, double: true }))
        const resto = p.frase.replace(/^Cobrar R\$\s*[\d.,]+\s*/, '')
        for (const l of wrap((resto || p.frase).toUpperCase())) out.push(ln(l, { center: true, bold: true }))
        if (p.fraseTroco) for (const l of wrap(p.fraseTroco.toUpperCase())) out.push(ln(l, { center: true, bold: true }))
      } else if (p.situacao === 'cobra_entregador_plataforma') {
        for (const l of wrap(p.frase.toUpperCase())) out.push(ln(l, { center: true, bold: true }))
      } else {
        out.push(ln('** PAGO PELO APP - NAO COBRAR **', { center: true, bold: true }))
      }
    }
  } else {
    out.push(ln(row('Subtotal', R(order.subtotal_cents as number))))
    const taxa = Number(order.delivery_fee_cents) || 0
    if (!isPickup || taxa > 0) out.push(ln(row(isPickup ? 'Retirada' : 'Entrega', R(taxa))))
    // A conta tem que fechar no papel: o que falta entre itens + entrega e o
    // total é desconto (promoção, cupom, saldo). No marketplace a diferença é
    // outra coisa (taxa dele, repasse), e quem explica é o resumo acima.
    const diferenca = (Number(order.subtotal_cents) || 0) + taxa - (Number(order.total_cents) || 0)
    if (!isIfood && order.channel !== '99food') {
      if (diferenca > 0) out.push(ln(row('Desconto', '-' + R(diferenca))))
      if (diferenca < 0) out.push(ln(row('Acrescimo', R(-diferenca))))
    }
    out.push(ln(dbl))
    out.push(ln(row('TOTAL', R(order.total_cents as number)), { bold: true }))
    out.push(ln(dbl))
    // iFood: quanto o cliente efetivamente pagou (com desconto/cupom e taxa do
    // iFood), que é diferente do que a loja recebe (o TOTAL acima).
    if (isIfood && typeof ep?.total?.orderAmount === 'number') {
      if (typeof ep.total.benefits === 'number' && ep.total.benefits > 0) {
        out.push(ln(row('Desconto iFood', '-' + Rf(ep.total.benefits))))
      }
      out.push(ln(row('Cliente pagou', Rf(ep.total.orderAmount)), { bold: true }))
    }
    out.push(ln(`Pagto: ${rotuloPagamento(order)}`, { bold: true }))
    // Diz de forma inequívoca se o dinheiro já entrou ou se o entregador/balcão
    // precisa receber — antes a comanda só trazia a forma, e Pix pago e dinheiro
    // saíam parecidos.
    const cobraNaPorta = ['cash', 'meal_voucher', 'food_voucher'].includes(String(order.payment_method)) || order.card_on_delivery === true
    if (order.status === 'awaiting_payment') {
      out.push(ln('*** AGUARDANDO PAGAMENTO ***', { center: true, bold: true }))
    } else if (cobraNaPorta) {
      // Em duas linhas, como no marketplace: numa só passava de 32 colunas e a
      // bobina de 58 mm partia o valor no meio.
      out.push(ln(`COBRAR ${R(order.total_cents as number)}`, { center: true, bold: true, double: true }))
      const forma = FORMA_NA_PORTA[String(order.payment_method)] ?? ''
      for (const l of wrap(`${forma} ${isPickup ? 'NA RETIRADA' : 'NA ENTREGA'}`)) out.push(ln(l, { center: true, bold: true }))
    } else {
      out.push(ln('*** PAGO - NAO COBRAR ***', { center: true, bold: true }))
    }
    const troco = order.change_for_cents ? Number(order.change_for_cents) - Number(order.total_cents) : 0
    if (cobraNaPorta && troco > 0) {
      for (const l of wrap(`${isPickup ? 'SEPARAR' : 'LEVAR'} TROCO DE ${R(troco)} (PAGA COM ${R(order.change_for_cents as number)})`)) out.push(ln(l, { center: true, bold: true }))
    }
  }
  // Sem a linha "AGENDADO PARA ..." que o servidor punha na observação: o
  // horário já saiu em destaque lá em cima.
  const observacao = observacaoSemAgendamento(typeof order.notes === 'string' ? order.notes : null, order.scheduled_for)
  if (observacao) {
    out.push(ln(div))
    out.push(ln('Obs:', { bold: true }))
    for (const l of wrap(observacao)) out.push(ln(l))
  }
  out.push(ln(div))
  out.push(ln('Obrigado!', { center: true }))

  // QR do pedido, para o leitor de código de barras/QR marcar "pronto" sem
  // procurar o card no kanban (ver useBarcodeScanner.ts no renderer). Por
  // último, perto do corte — fácil de escanear sem desdobrar a comanda
  // toda. `qr: true` faz os dois caminhos de impressão desenharem o mesmo QR.
  if (includeReadyQr) {
    out.push(ln(formatOrderQrPayload(String(order.id)), { center: true, bold: true, qr: true }))
  }

  return out
}
