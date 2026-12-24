import { useRef, type ReactNode } from 'react'
import { ehMarketplace, fmtMoney, PAYMENT_LABELS, type CobrancaMarketplace, type Order, type OrderStatus } from '../types'
import { numeroCompleto, orderLabel } from '../orderLabel'
import { proximaEtapa } from '../orderFlow'
import { marketplaceComArtigo } from '../canais'
import { horaLocal, preparoInfo } from '../orderTiming'
import { observacaoSemAgendamento, rotuloCurtoAgendado } from '../agendamento'
import { codigoEntrega99Food, entregadorPorExtenso, ETAPA_EM_PALAVRAS, fraseDaCorrida, fraseDoDinheiro, montagemDoItem, precisaAceite, telefoneLegivel, type Companheiro } from '../pedido'
import { quando, textoEspera } from '../quando'
import { DinheiroDoPedido, esperaA99Food, fraseEsperaA99Food } from './CartaoPedido'
import { useConfirmar } from './Confirmar'
import { EntregadorDoPedido } from './EntregadorDoPedido'
import { Botao, CanalPedido, Folha } from './pecas'

/**
 * O pedido aberto: primeiro o que montar, depois para onde vai, depois o
 * dinheiro. As ações ficam no rodapé, sempre no mesmo lugar da tela.
 */

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="border-t border-linha py-4">
      <h3 className="mb-2 text-secao font-bold">{titulo}</h3>
      {children}
    </section>
  )
}

function Conta({ rotulo, valor, total = false }: { rotulo: string; valor: string; total?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-0.5 ${total ? 'mt-1 border-t border-linha pt-2 font-bold' : ''}`}>
      <span>{rotulo}</span><span>{valor}</span>
    </div>
  )
}

/** A fatura do cliente como o aplicativo do marketplace mostra: só as linhas que existem. */
function ContaDoMarketplace({ resumo }: { resumo: CobrancaMarketplace }) {
  return (
    <>
      {resumo.itensCents !== null && <Conta rotulo="Itens" valor={fmtMoney(resumo.itensCents)} />}
      {resumo.entregaCents !== null && <Conta rotulo="Entrega" valor={resumo.entregaCents > 0 ? fmtMoney(resumo.entregaCents) : 'grátis'} />}
      {resumo.taxaServicoCents > 0 && <Conta rotulo={`Taxa de serviço ${resumo.marketplace}`} valor={fmtMoney(resumo.taxaServicoCents)} />}
      {resumo.descontoCents > 0 && <Conta rotulo="Desconto" valor={`− ${fmtMoney(resumo.descontoCents)}`} />}
      <Conta rotulo="Total do cliente" valor={fmtMoney(resumo.totalClienteCents)} total />
    </>
  )
}

/** "Para sair até 20:15, faltam 12 min"; passado, "5 min de atraso". Antes de confirmar não há atraso da cozinha. */
function LinhaPreparo({ order, agora }: { order: Order; agora: number }) {
  const preparo = preparoInfo(order, agora)
  if (preparo.terminal || !preparo.alvoISO || precisaAceite(order, agora)) return null
  const falta = preparo.restanteMin ?? 0
  if (preparo.atrasado) return <p className="font-bold text-perigo">{textoEspera(-falta)} de atraso, era para sair às {horaLocal(preparo.alvoISO)}</p>
  return <p>Para sair até {horaLocal(preparo.alvoISO)}{falta >= 1 && `, ${falta === 1 ? 'falta' : 'faltam'} ${textoEspera(falta)}`}</p>
}

function Codigo({ rotulo, codigo }: { rotulo: string; codigo: string }) {
  return (
    <p className="mt-3 flex items-baseline gap-3">
      <span className="font-semibold">{rotulo}</span>
      <span className="font-display text-titulo font-extrabold leading-none">{codigo}</span>
    </p>
  )
}

export function DetalhePedido({ order, agora, outros, enviando, irAoAviso, onFechar, onStatus, onPrint, onCancelMarketplace }: {
  order: Order
  agora: number
  /** Pedidos que saem com o mesmo entregador. */
  outros: Companheiro[]
  enviando: boolean
  /** Aberto pelo sinal do entregador no cartão. */
  irAoAviso: boolean
  onFechar: () => void
  onStatus: (id: string, status: OrderStatus) => void
  onPrint: (order: Order) => void
  onCancelMarketplace: (order: Order) => void
}) {
  const confirmar = useConfirmar()
  // Entre o toque e a prop `enviando` chegar passa um ciclo de render, e dois
  // toques seguidos avançariam duas etapas.
  const toqueEmCurso = useRef(false)
  const doMarketplace = ehMarketplace(order.channel)
  const resumo = doMarketplace ? order.cobranca_marketplace ?? null : null
  const terminal = order.status === 'delivered' || order.status === 'cancelled'
  const retirada = order.fulfillment_type === 'pickup'
  const proxima = proximaEtapa(order, agora)
  const observacao = observacaoSemAgendamento(order.notes, order.scheduled_for)
  const codigo99Food = codigoEntrega99Food(order)
  const entregador = terminal ? null : entregadorPorExtenso(order, agora)
  const corrida = terminal ? null : fraseDaCorrida(order.status === 'ready_to_pickup' || order.status === 'out_for_delivery', outros)
  const completo = numeroCompleto(order)
  // Pronto, com o outro da mesma mochila no fogo: mandar separado é exceção, e o botão diz isso.
  const separado = corrida?.presa && proxima?.status === 'out_for_delivery'
    ? `Mandar sem esperar o ${outros.filter(o => !o.pronto).map(o => o.numero).join(' e ')}`
    : null

  function avancar(status: OrderStatus) {
    if (enviando || toqueEmCurso.current) return
    toqueEmCurso.current = true
    onStatus(order.id, status)
    window.setTimeout(() => { toqueEmCurso.current = false }, 1500)
  }

  async function cancelar() {
    // Marketplace cancela com motivo, numa tela própria: é o que o servidor aceita.
    if (doMarketplace) { onCancelMarketplace(order); return }
    const ok = await confirmar({
      titulo: `Cancelar o pedido ${orderLabel(order)}?`,
      descricao: order.channel === 'balcao'
        ? `De ${order.customer_name}. O pedido sai da fila da cozinha.`
        : `De ${order.customer_name}. O pedido sai da fila da cozinha. Quem comprou não é avisado sozinho: ligue ou mande mensagem.`,
      confirmarRotulo: 'Cancelar pedido',
      cancelarRotulo: 'Manter pedido',
      perigo: true,
    })
    if (ok) onStatus(order.id, 'cancelled')
  }

  return (
    <Folha
      titulo={<span className="break-words">{orderLabel(order)} {order.customer_name}</span>}
      onFechar={onFechar}
      rodape={
        <>
          {(proxima || enviando) && (
            <Botao variante={separado ? 'secundario' : 'primario'} grande className="w-full" andamento={enviando ? 'Enviando' : null} onClick={() => proxima && avancar(proxima.status)}>
              {separado ?? proxima?.label}
            </Botao>
          )}
          <Botao className="flex-1" onClick={() => onPrint(order)}>Imprimir comanda</Botao>
          {!terminal && <Botao className="flex-1 !border-perigo !text-perigo" onClick={() => void cancelar()}>Cancelar pedido</Botao>}
        </>
      }
    >
      <div className="space-y-0.5 pb-4">
        <p className="flex flex-wrap items-center gap-x-4">
          <span className={`font-bold ${order.status === 'cancelled' ? 'text-perigo' : ''}`}>{ETAPA_EM_PALAVRAS[order.status]}</span>
          <CanalPedido canal={order.channel} />
          {order.storeLabel && <span className="font-semibold">{order.storeLabel}</span>}
        </p>
        <p>Chegou {quando(order.created_at, agora)}</p>
        {order.scheduled_for && <p className="font-bold">Agendado para {rotuloCurtoAgendado(order.scheduled_for, agora)}</p>}
        <LinhaPreparo order={order} agora={agora} />
        {doMarketplace && order.status === 'out_for_delivery' && <p>{marketplaceComArtigo(order.channel).O} conclui quando o entregador finalizar.</p>}
        {order.channel === 'ifood' && order.status === 'ready_to_pickup' && !proxima && <p>O iFood conclui o pedido sozinho.</p>}
        {esperaA99Food(order, agora) && !corrida?.presa && <p className="font-semibold">{fraseEsperaA99Food(order, agora)}</p>}
      </div>

      <Bloco titulo="Montar">
        {/* Antes dos itens: quem monta precisa ler antes. */}
        {observacao && <p className="mb-3 rounded bg-placa px-3 py-2 font-semibold">Cliente pediu: {observacao}</p>}
        <ul className="space-y-3">
          {order.order_items.map(item => (
            <li key={item.id} className="flex gap-3">
              <span className="w-7 shrink-0 text-[1.125rem] font-bold">{item.quantity}×</span>
              <span className="min-w-0 flex-1">
                <span className="text-[1.125rem] font-semibold">{item.product_name}{item.variation_name ? `, ${item.variation_name}` : ''}</span>
                {montagemDoItem(item) && <span className="block">{montagemDoItem(item)}</span>}
                {item.notes?.trim() && <span className="mt-1 block rounded bg-placa px-2 py-1 font-bold leading-snug">{item.notes.trim()}</span>}
              </span>
              <span className="shrink-0">{fmtMoney(item.subtotal_cents)}</span>
            </li>
          ))}
        </ul>
      </Bloco>

      <Bloco titulo={retirada ? 'Retirada' : 'Entrega'}>
        <p className="select-text">
          {retirada
            ? <>Retirar em {order.pickup_address?.trim() || 'endereço a combinar com a loja'}</>
            : <>{order.address}, {order.address_number}{order.address_complement ? `, ${order.address_complement}` : ''}{order.neighborhood ? <><br />{order.neighborhood}</> : null}</>}
        </p>
        {order.customer_phone && <p className="mt-1 select-text">Telefone do cliente {telefoneLegivel(order.customer_phone, order.channel)}</p>}
        {entregador && <p className="mt-1">{entregador}</p>}
        {corrida && <p className="mt-1 font-semibold">{corrida.texto}</p>}
        {order.channel === 'ifood' && order.ifood_pickup_code && <Codigo rotulo="Código de coleta" codigo={order.ifood_pickup_code} />}
        {codigo99Food && <Codigo rotulo={codigo99Food.tipo === 'retirada' ? 'Código de retirada' : 'Código de entrega'} codigo={codigo99Food.codigo} />}
        <EntregadorDoPedido order={order} irAoAviso={irAoAviso} />
      </Bloco>

      <Bloco titulo="Dinheiro">
        {!(order.status === 'cancelled' && fraseDoDinheiro(order).cobrar) && <div className="mb-2"><DinheiroDoPedido order={order} /></div>}
        {resumo ? <ContaDoMarketplace resumo={resumo} /> : (
          <>
            {order.delivery_fee_cents > 0 && <Conta rotulo="Itens" valor={fmtMoney(order.subtotal_cents)} />}
            {order.delivery_fee_cents > 0 && <Conta rotulo="Entrega" valor={fmtMoney(order.delivery_fee_cents)} />}
            {order.subtotal_cents + order.delivery_fee_cents > order.total_cents && (
              <Conta rotulo="Desconto" valor={`− ${fmtMoney(order.subtotal_cents + order.delivery_fee_cents - order.total_cents)}`} />
            )}
            <Conta rotulo="Total" valor={fmtMoney(order.total_cents)} total />
          </>
        )}
        <p className="mt-2 text-grafite-medio">
          {resumo?.pagamento
            ? `Forma: ${resumo.pagamento.forma.replace(' · ', ', ')}`
            : `Forma: ${PAYMENT_LABELS[order.payment_method] || order.payment_method}${order.card_on_delivery ? ', na entrega' : ''}`}
        </p>
        {completo && <p className="text-grafite-medio">Número que o cliente vê: {completo}</p>}
      </Bloco>
    </Folha>
  )
}
