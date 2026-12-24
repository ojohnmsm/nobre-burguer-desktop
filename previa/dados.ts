import type {
  CasoAtendente, CategoriaEsgotar, FalhaImpressao, IfoodDispute, LojaLigada, SaudeApp, StorePauseState,
  WhatsappConnectionState, WhatsappMessage, WhatsappStatusConversation,
} from '../src/electron-api'
import type { CatalogoCategoria, CobrancaMarketplace, Order, OrderChannel, OrderItem, OrderStatus } from '../src/types'

/**
 * Dados FALSOS da prévia. Nomes, telefones e endereços são inventados.
 * Cada cenário é uma função para os horários contarem a partir de "agora".
 */

export const LOJA_A = 'loja-a'
export const LOJA_B = 'loja-b'

const min = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
const daqui = (n: number) => new Date(Date.now() + n * 60_000).toISOString()

let seq = 0
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`

function item(quantity: number, nome: string, cents: number, extra: { variacao?: string; adicionais?: string[]; obs?: string } = {}): OrderItem {
  return {
    id: uuid(), product_name: nome, variation_name: extra.variacao ?? null, quantity, subtotal_cents: cents * quantity,
    notes: extra.obs ?? null,
    addon_selections: extra.adicionais ? [{ groupName: 'Adicionais', selectedOptions: extra.adicionais.map(name => ({ name, price_cents: 0 })) }] : [],
  }
}

type Base = Partial<Order> & { channel: OrderChannel; numero: number | string; nome: string; status: OrderStatus; ha: number; itens: OrderItem[] }

function pedido({ numero, nome, ha, itens, ...resto }: Base): Order {
  const subtotal = itens.reduce((s, i) => s + i.subtotal_cents, 0)
  const entrega = resto.fulfillment_type === 'pickup' ? 0 : 600
  const doMarketplace = resto.channel === 'ifood' || resto.channel === '99food'
  return {
    id: uuid(),
    connectionId: LOJA_A,
    customer_name: nome,
    customer_phone: '21987650000',
    fulfillment_type: 'delivery',
    pickup_address: 'Rua do Comércio, 120, Centro',
    address: 'Rua das Acácias', address_number: '45', address_complement: 'casa 2',
    neighborhood: 'Centro', city: 'Três Rios', state: 'RJ',
    subtotal_cents: subtotal, delivery_fee_cents: entrega, total_cents: subtotal + entrega,
    payment_method: doMarketplace ? 'ifood_online' : 'pix',
    change_for_cents: null, notes: null,
    order_number: doMarketplace ? null : Number(numero),
    ifood_display_id: resto.channel === 'ifood' ? String(numero) : null,
    ifood_order_id: resto.channel === 'ifood' ? uuid() : null,
    ifood_pickup_code: null,
    opendelivery_display_id: resto.channel === '99food' ? String(numero) : null,
    opendelivery_order_id: resto.channel === '99food' ? uuid() : null,
    stores: { store_number: 1 },
    external_payload: null,
    cobranca_marketplace: null,
    confirm_target_minutes: 5, prep_target_minutes: 25, ready_target_minutes: 10,
    acknowledged_at: resto.status === 'pending' ? null : min(ha),
    created_at: min(ha), updated_at: min(ha),
    order_items: itens,
    ...resto,
  }
}

function cobranca(marketplace: string, total: number, situacao: 'pago_online' | 'cobrar_loja', forma: string, troco: number | null = null): CobrancaMarketplace {
  const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  return {
    marketplace, itensCents: total - 499, entregaCents: 400, taxaServicoCents: 99, descontoCents: 0, totalClienteCents: total,
    pagamento: {
      situacao, forma, aCobrarCents: situacao === 'cobrar_loja' ? total : 0,
      trocoParaCents: troco ? total + troco : null, trocoCents: troco,
      frase: situacao === 'cobrar_loja' ? `Cobrar ${reais(total)} em dinheiro na entrega` : 'Pago pelo app — não cobrar',
      fraseTroco: troco ? `Levar troco de ${reais(troco)}` : null,
    },
  }
}

const entregador99 = (estagio: number, nome: string, etaMin: number | null, telefone = '2199') => ({
  delivery_type: 1, handover_code: '7312',
  _entrega_ao_vivo_99food: {
    deliveryStatus: estagio, riderName: nome, riderPhone: telefone,
    riderToBEtaEpochSec: etaMin === null ? null : Math.floor(Date.now() / 1000) + etaMin * 60,
    naLojaDesdeEpochSec: estagio === 130 ? Math.floor(Date.now() / 1000) - 4 * 60 : null,
  },
})

const novoSite = () => pedido({
  channel: 'web', numero: 231, nome: 'Marina Coutinho', status: 'pending', ha: 1, neighborhood: 'Purys',
  itens: [
    item(2, 'X-Bacon', 2890, { adicionais: ['Ao ponto', 'Cheddar'], obs: 'Um deles sem cebola' }),
    item(1, 'Batata frita', 1690, { variacao: 'grande' }),
    item(2, 'Coca-Cola lata', 650),
  ],
})
const novoIfood = () => pedido({
  channel: 'ifood', numero: '4821', nome: 'Rodrigo Almeida', status: 'pending', ha: 4, neighborhood: 'Vila Isabel',
  cobranca_marketplace: cobranca('iFood', 5480, 'pago_online', 'Cartão de crédito · Visa'),
  external_payload: { delivery: { deliveryDateTime: daqui(38) } },
  itens: [item(1, 'Combo Smash duplo', 4290, { adicionais: ['Guaraná lata', 'Batata pequena'] }), item(1, 'Molho da casa', 300)],
})
const novoWhats = () => pedido({
  channel: 'whatsapp', numero: 230, nome: 'Dona Célia', status: 'pending', ha: 11, fulfillment_type: 'pickup',
  payment_method: 'cash', change_for_cents: 10000, notes: 'Vou buscar de moto, deixa bem fechado por favor.',
  itens: [item(1, 'X-Tudo', 3490, { adicionais: ['Bem passado'] }), item(1, 'X-Salada', 2490, { obs: 'Alergia a gergelim: pão sem gergelim' })],
})

const doze = (): Order[] => {
  const rota = 'rota-77'
  return [
    novoSite(), novoIfood(), novoWhats(),
    pedido({
      channel: '99food', numero: '8041', nome: 'Paulo Henrique Fontes', status: 'preparing', ha: 44, neighborhood: 'Triângulo',
      cobranca_marketplace: cobranca('99Food', 6230, 'pago_online', 'Pix'),
      external_payload: { ...entregador99(130, 'CAUA DE SOUZA', null), expected_cook_eta: Math.floor(Date.now() / 1000) - 14 * 60 },
      itens: [item(2, 'Smash clássico', 2190, { adicionais: ['Ao ponto'] }), item(1, 'Onion rings', 1850)],
    }),
    pedido({
      channel: 'web', numero: 227, nome: 'Letícia Prado', status: 'preparing', ha: 34, neighborhood: 'Cantagalo',
      itens: [item(1, 'X-Costela', 3890, { adicionais: ['Mal passado', 'Bacon', 'Ovo'] }), item(1, 'Milk-shake', 1890, { variacao: 'morango' })],
    }),
    pedido({
      channel: 'ifood', numero: '3390', nome: 'Beatriz Nunes', status: 'preparing', ha: 21, neighborhood: 'Centro',
      cobranca_marketplace: cobranca('iFood', 4570, 'pago_online', 'Pix'),
      external_payload: { delivery: { deliveryDateTime: daqui(9) } }, ifood_pickup_code: '5128',
      ifood_driver: { estagio: 'a_caminho', nome: 'Wesley', veiculo: 'MOTORBIKE', pickupEtaEm: daqui(6), rotaId: rota },
      itens: [item(1, 'X-Frango', 2690, { obs: 'Sem tomate' }), item(1, 'Suco de laranja', 990)],
    }),
    pedido({
      channel: 'balcao', numero: 229, nome: 'Seu Jorge', status: 'preparing', ha: 12, fulfillment_type: 'pickup', payment_method: 'debit_card', card_on_delivery: true,
      itens: [item(3, 'X-Burger', 1990), item(1, 'Coca-Cola 2 litros', 1400)],
    }),
    pedido({
      channel: 'whatsapp', numero: 228, nome: 'Tatiane Oliveira', status: 'preparing', ha: 16, neighborhood: 'Moura Brasil', payment_method: 'credit_card', card_on_delivery: true,
      notes: 'Interfone quebrado, liga quando chegar.',
      itens: [item(1, 'Combo família', 8990, { adicionais: ['4 smash', 'Batata grande', 'Coca-Cola 2 litros'] })],
    }),
    pedido({
      channel: 'ifood', numero: '3391', nome: 'André Lima', status: 'ready_to_pickup', ha: 26, updated_at: min(5), neighborhood: 'Centro',
      cobranca_marketplace: cobranca('iFood', 3190, 'cobrar_loja', 'Dinheiro', 1810),
      external_payload: { delivery: { deliveryDateTime: daqui(8) } }, ifood_pickup_code: '6640',
      ifood_driver: { estagio: 'a_caminho', nome: 'Wesley', veiculo: 'MOTORBIKE', pickupEtaEm: daqui(6), rotaId: rota },
      itens: [item(1, 'Smash duplo', 2790)],
    }),
    pedido({
      channel: 'web', numero: 225, nome: 'Fernanda Siqueira', status: 'ready_to_pickup', ha: 32, updated_at: min(6), neighborhood: 'Werneck', payment_method: 'cash', change_for_cents: 10000,
      itens: [item(2, 'X-Bacon', 2890), item(1, 'Coca-Cola lata', 650)],
    }),
    pedido({
      channel: '99food', numero: '8037', nome: 'Gustavo Reis', status: 'ready_to_pickup', ha: 38, updated_at: min(3), neighborhood: 'Purys',
      cobranca_marketplace: cobranca('99Food', 3920, 'pago_online', 'Pix'),
      external_payload: entregador99(130, 'LUIS FERNANDO', null, '2198'),
      itens: [item(1, 'X-Costela', 3890)],
    }),
    pedido({
      channel: 'web', numero: 224, nome: 'Carlos Eduardo Menezes', status: 'out_for_delivery', ha: 47, updated_at: min(12), neighborhood: 'Vila Isabel',
      itens: [item(1, 'X-Tudo', 3490), item(1, 'Batata frita', 1290)],
    }),
  ]
}

const concluidos = (): Order[] => [
  pedido({ channel: 'web', numero: 223, nome: 'Juliana Castro', status: 'delivered', ha: 95, updated_at: min(53), itens: [item(1, 'X-Salada', 2490)] }),
  pedido({ channel: 'ifood', numero: '3377', nome: 'Marcos Vinícius', status: 'delivered', ha: 110, updated_at: min(70), cobranca_marketplace: cobranca('iFood', 4120, 'pago_online', 'Pix'), itens: [item(1, 'Smash duplo', 2790)] }),
  pedido({ channel: 'whatsapp', numero: 222, nome: 'Rita de Cássia', status: 'cancelled', ha: 130, updated_at: min(124), itens: [item(1, 'X-Bacon', 2890)] }),
]

const agendados = (): Order[] => [
  pedido({ channel: 'web', numero: 219, nome: 'Aline Barreto', status: 'pending', ha: 180, scheduled_for: daqui(95), neighborhood: 'Centro', itens: [item(4, 'X-Burger', 1990), item(2, 'Batata frita', 1690, { variacao: 'grande' })] }),
  pedido({ channel: 'whatsapp', numero: 221, nome: 'Igreja Batista do Purys', status: 'pending', ha: 60, scheduled_for: daqui(1100), fulfillment_type: 'pickup', notes: 'Separar em sacolas de 5.', itens: [item(20, 'Smash clássico', 2190), item(20, 'Guaraná lata', 600)] }),
]

const atrasados = (): Order[] => [
  pedido({ channel: 'ifood', numero: '5502', nome: 'Sabrina Moraes', status: 'pending', ha: 6, neighborhood: 'Centro', cobranca_marketplace: cobranca('iFood', 3790, 'pago_online', 'Pix'), itens: [item(1, 'Smash duplo', 2790)] }),
  pedido({ channel: 'web', numero: 240, nome: 'Wagner Teles', status: 'pending', ha: 17, neighborhood: 'Cantagalo', itens: [item(2, 'X-Tudo', 3490, { obs: 'Sem maionese nos dois' })] }),
  pedido({ channel: 'web', numero: 236, nome: 'Patrícia Gomes', status: 'preparing', ha: 58, itens: [item(1, 'X-Costela', 3890), item(1, 'X-Salada', 2490)] }),
  pedido({ channel: 'whatsapp', numero: 237, nome: 'Nélson Braga', status: 'preparing', ha: 37, fulfillment_type: 'pickup', itens: [item(1, 'Combo família', 8990)] }),
  pedido({ channel: '99food', numero: '8060', nome: 'Raquel Dias', status: 'ready_to_pickup', ha: 50, updated_at: min(11), cobranca_marketplace: cobranca('99Food', 2990, 'pago_online', 'Pix'), external_payload: entregador99(130, 'LUIS FERNANDO', null), itens: [item(1, 'X-Frango', 2690)] }),
]

const daLojaB = (lista: Order[]): Order[] => lista.map((o, i) => {
  const b = i % 3 === 2
  return { ...o, connectionId: b ? LOJA_B : LOJA_A, storeLabel: b ? 'John Burguer' : 'Nobre Burguer', store_name: b ? 'John Burguer' : 'Nobre Burguer' }
})

export interface Cenario {
  configurado: boolean
  pedidos: Order[]
  lojas: LojaLigada[]
  saude: SaudeApp
  falhas: FalhaImpressao[]
  whatsapp: { conversations: WhatsappStatusConversation[]; connectionStates: WhatsappConnectionState[] }
  casos: CasoAtendente[]
  disputas: IfoodDispute[]
  pausa: StorePauseState
  impressora: string
  carregarFalha: boolean
}

const conversas = (): WhatsappStatusConversation[] => [
  { id: 'c1', phone: '(21) 98765-0001', status: 'awaiting_human', handoffReason: 'O cliente pediu para falar com uma pessoa', orderId: null, updatedAt: min(7), lastSeenAt: null, aguardandoAtendente: true, connectionId: LOJA_A, storeLabel: '', lastMessage: { role: 'customer', content: 'Oi, meu lanche veio sem a batata, como faz?', createdAt: min(7) } },
  { id: 'c2', phone: '(21) 98765-0002', status: 'awaiting_human', handoffReason: 'Dúvida que o atendente não soube responder', orderId: null, updatedAt: min(19), lastSeenAt: null, aguardandoAtendente: true, connectionId: LOJA_A, storeLabel: '', lastMessage: { role: 'customer', content: 'Vocês fazem 40 lanches para sábado?', createdAt: min(19) } },
  { id: 'c3', phone: '(24) 99911-0003', status: 'human_active', handoffReason: null, orderId: null, updatedAt: min(33), lastSeenAt: min(30), connectionId: LOJA_A, storeLabel: '', lastMessage: { role: 'human_agent', content: 'Combinado, separei aqui para o senhor.', createdAt: min(33) } },
]

export const mensagens = (): WhatsappMessage[] => [
  { id: 'm1', conversation_id: 'c1', direction: 'inbound', role: 'customer', content: 'Boa noite', created_at: min(12) },
  { id: 'm2', conversation_id: 'c1', direction: 'outbound', role: 'assistant', content: 'Boa noite! Aqui é o atendimento da Nobre Burguer. Quer fazer um pedido?', created_at: min(12) },
  { id: 'm3', conversation_id: 'c1', direction: 'inbound', role: 'customer', content: 'Já fiz, é o 225. Oi, meu lanche veio sem a batata, como faz?', created_at: min(8) },
  { id: 'm4', conversation_id: 'c1', direction: 'outbound', role: 'assistant', content: 'Sinto muito por isso. Vou chamar uma pessoa da loja para resolver com você.', created_at: min(8) },
  { id: 'm5', conversation_id: 'c1', direction: 'inbound', role: 'customer', content: 'Tá bom, fico esperando', created_at: min(7) },
]

const caso = (): CasoAtendente => ({
  id: 'caso1', conversationId: 'c1', telefone: '(21) 98765-0001', nome: 'Fernanda Siqueira', titulo: 'Faltou item no pedido', motivo: 'item_faltando',
  motivoTexto: 'O atendente não decide sozinho quando falta item.', resumo: 'O pedido 225 chegou sem a batata frita.', ultimaDoCliente: 'Meu lanche veio sem a batata, como faz?',
  criadoEm: min(6), esperandoMin: 6, pedido: { id: 'x', numero: '225', status: 'delivered', statusTexto: 'Entregue', totalCents: 7030, canal: 'Cardápio próprio' },
  respostas: [
    // Mesmos rótulos que o servidor calcula (lib/atendimento/cartao.ts no web).
    { id: 'credito', rotulo: 'Mandar crédito de R$ 16,90', previa: 'Desculpa pelo item que faltou! Coloquei R$ 16,90 de crédito pra você usar no próximo pedido.', efeito: 'Entra como crédito para o próximo pedido.' },
    { id: 'reenvio', rotulo: 'Vamos reenviar o item', previa: 'Desculpa pelo item que faltou! Vamos reenviar o que faltou. Se precisar combinar algo, a gente fala por aqui.', efeito: 'Lembre a cozinha de reenviar.' },
    { id: 'ligar', rotulo: 'Vou ligar para o cliente', previa: 'Vou te ligar neste número em instantes pra resolver.', efeito: 'Ligue para (21) 98765-0001.' },
  ],
  connectionId: LOJA_A, storeLabel: '',
})

const disputa = (): IfoodDispute => ({
  id: 'd1', disputeId: 'd1', ifoodOrderId: 'x', displayId: '3377', action: 'REFUND', timeoutAction: 'ACCEPT_REFUND', expiresAt: daqui(22),
  message: 'O refrigerante veio quente e o lanche frio.', handshakeType: 'AFTER_DELIVERY', refundMaxCents: 4120, connectionId: LOJA_A, storeLabel: '',
})

/** `?cenario=doze,ifood-parado`: o primeiro é a fila, os outros são problemas somados. */
export function montarCenario(nomes: string[]): Cenario {
  const tem = (n: string) => nomes.includes(n)
  const duas = tem('duas-lojas')
  let pedidos: Order[] = []
  if (tem('um')) pedidos = [novoSite()]
  if (tem('doze')) pedidos = [...doze(), ...concluidos()]
  if (tem('agendados')) pedidos = [...pedidos, ...agendados()]
  if (tem('atrasados')) pedidos = atrasados()
  if (tem('entregador')) pedidos = doze().filter(o => o.channel === 'ifood' || o.channel === '99food')
  if (tem('so-preparo')) pedidos = doze().filter(o => o.status !== 'pending')
  // A 99Food pronta com o entregador ainda no caminho.
  // Um a caminho (99Food) e, na loja (iFood), um com o pedido no fogo e um com ele pronto.
  const naLoja = new Set<string>()
  if (tem('aviso-entregador')) pedidos = pedidos.map(o => {
    const chamados = (nome: string) => [
      { id: uuid(), nome: 'BRENO SALES', oQueHouve: 'Trocado antes de chegar à loja, depois de 4 min', faltaMotivo: false, motivoLoja: null },
      { id: uuid(), nome, oQueHouve: 'Em andamento', faltaMotivo: false, motivoLoja: null },
    ]
    if (o.channel === '99food' && o.status === 'ready_to_pickup') return { ...o, external_payload: entregador99(120, 'LUIS FERNANDO', 7, 'codigo'), entregador_historico: {
      aviso: { etapa: 'a_caminho' as const, resumo: '2 de 5 cancelados depois que pegou', texto: 'Luis está a caminho. Em 90 dias, 2 dos 5 pedidos que ficaram com ele aqui foram cancelados depois que ele pegou. A 99Food não informou o motivo.', oQueFazer: 'Se ele demorar, abra o pedido no app da 99Food e mande um lembrete.' },
      chamados: chamados('LUIS FERNANDO'),
    } }
    if (o.ifood_driver && ['preparing', 'ready_to_pickup'].includes(o.status) && !naLoja.has(o.status)) { naLoja.add(o.status); return { ...o, ifood_driver: { estagio: 'na_loja' as const, nome: 'Marcos Paulo', veiculo: 'MOTORBIKE', chegouEm: daqui(-4) }, entregador_historico: {
      aviso: { etapa: 'na_loja' as const, resumo: '2 de 6 pedidos com problema', texto: 'Marcos está na loja. Em 90 dias, 2 dos 6 pedidos que ficaram com ele aqui tiveram problema: 1 vez veio com o pedido pronto e não levou, 1 vez pegou e outro entregador teve de assumir.', oQueFazer: o.status === 'ready_to_pickup'
        ? 'Entregue o pedido na mão dele e confira se ele saiu. Se for embora sem levar, abra o pedido no Gestor de Pedidos do iFood e toque em Fale com o iFood.'
        : 'O pedido ainda não está pronto. Quando ficar, entregue na mão dele e confira se ele saiu.' },
      chamados: chamados('MARCOS PAULO'),
    } } }
    return o
  })
  if (tem('99-a-caminho')) pedidos = pedidos.map(o => o.channel === '99food' && o.status === 'ready_to_pickup' ? { ...o, external_payload: entregador99(120, 'LUIS FERNANDO', 7, '2198') } : o)
  if (duas) pedidos = daLojaB(pedidos)
  const semNet = tem('sem-internet')
  // `servidor-antigo` não manda os campos do cardápio: a tela não pode acusar nada.
  const pausadaAte = tem('cardapio-amanha') ? daqui(900) : tem('cardapio-pausado') || tem('pausa-acaba-fora') ? daqui(34) : null
  const ligado = !tem('cardapio-fechado') && !tem('pausada')
  const cardapio = tem('servidor-antigo') ? { cardapioLigado: null, pausadaAte: null } : { cardapioLigado: ligado, pausadaAte }
  return {
    configurado: !tem('nao-configurado'),
    pedidos,
    lojas: [
      { id: LOJA_A, storeName: 'Nobre Burguer', online: !semNet, ifoodConectado: true, ifoodPollingParadoSegundos: tem('ifood-parado') && !duas ? 47 * 60 : 20, ...cardapio },
      ...(duas ? [{ id: LOJA_B, storeName: 'John Burguer', online: !semNet, ifoodConectado: true, ifoodPollingParadoSegundos: tem('ifood-parado') ? 41209 * 60 : 20, cardapioLigado: true, pausadaAte: null }] : []),
    ],
    saude: {
      conexoes: [
        { connectionId: LOJA_A, label: 'Nobre Burguer', estado: semNet ? 'sem_rede' as const : tem('desligada') && !duas ? 'nao_autorizado' as const : 'ok' as const, ultimoSucessoEm: Date.now() - (semNet ? 6 * 60_000 : 4000) },
        ...(duas ? [{ connectionId: LOJA_B, label: 'John Burguer', estado: semNet ? 'sem_rede' as const : tem('desligada') ? 'nao_autorizado' as const : 'ok' as const, ultimoSucessoEm: Date.now() - (semNet ? 6 * 60_000 : 4000) }] : []),
      ],
      diferencaRelogioMs: tem('relogio') ? 9 * 60_000 : 0,
      autoPrintSemImpressora: tem('sem-impressora'),
    },
    falhas: tem('comanda-falhou') ? [{ orderId: pedidos[0]?.id ?? 'x', rotulo: '231', motivo: 'a impressora está sem papel', viasQueFaltaram: 1 }] : [],
    whatsapp: {
      conversations: tem('whatsapp') ? conversas().map(c => duas ? { ...c, storeLabel: 'Nobre Burguer' } : c) : [],
      connectionStates: [
        { connectionId: LOJA_A, storeLabel: duas ? 'Nobre Burguer' : '', state: tem('whatsapp-caiu') ? 'close' : tem('whatsapp-conectando') ? 'connecting' : tem('whatsapp-erro') ? 'erro' : 'open' },
        ...(duas ? [{ connectionId: LOJA_B, storeLabel: 'John Burguer', state: 'open' }] : []),
      ],
    },
    casos: tem('caso') ? [caso()] : [],
    disputas: tem('disputa') ? [disputa()] : [],
    pausa: {
      ok: true,
      loja: { aberta: ligado && !pausadaAte, overrideAtivo: ligado && !pausadaAte, dentroDoHorario: true, pausadaAte, abreDepoisDaPausa: tem('pausa-acaba-fora') ? 'amanhã às 11h' : null },
      ifood: { conectada: true, pausada: tem('pausada'), pausadaAte: tem('pausada') ? daqui(22) : null, recebendo: true, motivo: null },
      food99: { conectada: true, pausada: false, subStatus: 1 },
    },
    impressora: tem('sem-impressora') ? '' : 'POS-58',
    carregarFalha: tem('servidor-fora'),
  }
}

export const historico = (): Order[] => {
  const nomes = ['Juliana Castro', 'Marcos Vinícius', 'Rita de Cássia', 'Otávio Ramos', 'Luana Peixoto', 'Edson Tavares', 'Priscila Rocha', 'Hugo Martins', 'Simone Vidal', 'Caio Ferraz', 'Neide Santana', 'Breno Lopes']
  const canais: OrderChannel[] = ['web', 'ifood', 'whatsapp', '99food', 'balcao']
  return nomes.map((nome, i) => {
    const channel = canais[i % 5]
    const ha = 1500 + i * 47
    return pedido({
      channel, numero: channel === 'ifood' ? String(3100 + i) : channel === '99food' ? String(7900 + i) : 200 - i, nome,
      status: i === 2 ? 'cancelled' : i === 7 ? 'out_for_delivery' : 'delivered', ha, updated_at: min(ha - 41),
      itens: [item(1 + (i % 3), 'X-Bacon', 2890), item(1, 'Coca-Cola lata', 650)],
    })
  })
}

const produtos: [string, [string, number, string?][]][] = [
  ['Hambúrgueres', [['X-Burger', 1990], ['X-Salada', 2490], ['X-Bacon', 2890, 'ate_abrir'], ['X-Costela', 3890], ['X-Tudo', 3490], ['X-Frango', 2690]]],
  ['Smash', [['Smash clássico', 2190], ['Smash duplo', 2790], ['Combo Smash duplo', 4290]]],
  ['Porções', [['Batata frita', 1290], ['Onion rings', 1850, 'ate_reativar'], ['Molho da casa', 300]]],
  ['Bebidas', [['Coca-Cola lata', 650], ['Coca-Cola 2 litros', 1400], ['Guaraná lata', 600], ['Suco de laranja', 990], ['Milk-shake', 1890]]],
]

export const catalogo = (): CatalogoCategoria[] => produtos.map(([nome, lista], ci) => ({
  id: `cat${ci}`, nome,
  produtos: lista.map(([p, precoCents], pi) => ({
    id: `p${ci}-${pi}`, nome: p, precoCents,
    variacoes: p === 'Batata frita' ? [{ id: 'v1', nome: 'Pequena', precoCents: 1290 }, { id: 'v2', nome: 'Grande', precoCents: 1690 }] : [],
    gruposComplemento: ci === 0 ? [
      { id: `g1-${pi}`, nome: 'Ponto da carne', minSelections: 1, maxSelections: 1, pricingRule: 'sum' as const, options: ['Mal passado', 'Ao ponto', 'Bem passado'].map((n, i) => ({ id: `o${pi}-${i}`, nome: n, precoCents: 0 })) },
      { id: `g2-${pi}`, nome: 'Adicionais', minSelections: 0, maxSelections: 4, pricingRule: 'sum' as const, options: [['Bacon', 500], ['Cheddar', 400], ['Ovo', 250]].map(([n, c], i) => ({ id: `a${pi}-${i}`, nome: String(n), precoCents: Number(c) })) },
    ] : [],
  })),
}))

export const paraEsgotar = (): CategoriaEsgotar[] => produtos.map(([nome, lista], ci) => ({
  id: `cat${ci}`, nome, esgotadoAte: null, voltaQuando: null, indisponivel: null,
  produtos: lista.map(([p, precoCents, esgotado], pi) => ({
    id: `p${ci}-${pi}`, nome: p, precoCents, imagemUrl: null, esgotadoAte: esgotado ? 'x' : null,
    voltaQuando: esgotado === 'ate_abrir' ? 'volta amanhã às 18h' : esgotado ? 'até você reativar' : null,
    indisponivel: esgotado ? { motivo: 'esgotado', origem: 'produto', semPrevisao: esgotado === 'ate_reativar', selo: 'Esgotado', frase: 'Esgotado.' }
      : p === 'Milk-shake' ? { motivo: 'fora_da_janela', origem: 'produto', semPrevisao: false, selo: 'A partir das 20h', frase: 'Disponível sex a dom, das 20h às 23h.' } : null,
  })),
}))
