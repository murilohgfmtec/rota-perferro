import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { crmService, type Revendedor, type DadosOrcamento } from '@/services/crm'
import { abrirOrcamentoPdf } from '@/lib/orcamentoPdf'
import { comPrazo } from '@/lib/prazoRequisicao'
import {
  condicaoPadrao,
  CONDICAO_PADRAO_RESUMO,
  ehCondicaoPadrao,
  DUTO_TETO_PADRAO,
  SUPORTE_PAREDE_PADRAO,
} from '@/lib/condicoesComerciais'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ChevronLeft,
  Loader2,
  Plus,
  Trash2,
  FileText,
  AlertTriangle,
  Building2,
  Phone,
  User,
  CheckCircle2,
  Paperclip,
  Search,
  History,
} from 'lucide-react'
import { toast } from 'sonner'

/**
 * Montagem do orçamento.
 *
 * O ponto central: o MESMO orçamento serve para revendedor e para vendedor
 * interno. A diferença é um seletor — com revendedor, o PDF sai com as duas
 * logos; sem, sai só com a Perferro. Não são duas telas.
 *
 * A foto do item vem do CADASTRO do catálogo e entra sozinha no PDF. O vendedor
 * não procura arquivo para o equipamento: só anexa o que é dele (projeto, 3D).
 */

/**
 * SELETOR DE ITEM DO CATÁLOGO COM BUSCA.
 *
 * PEDIDO DO DONO (27/11/2026): "ao tentar selecionar o equipamento no orçamento,
 * aparece a lista de equipamentos cadastrados, mas seria bom poder escrever o
 * nome e pesquisar para ser mais rápido do que procurar um por um na lista".
 *
 * Antes o campo era um `Select` do shadcn: abria uma lista com os 97 itens
 * ativos, em ordem alfabética, e a pessoa rolava até achar. Num catálogo de 97
 * itens isso é lento e erra fácil — peça parecida escolhida errada.
 *
 * Agora: digita e a lista filtra na hora. Busca por NOME, CÓDIGO e TIPO, sem
 * diferenciar maiúscula nem acento. O código existe porque é assim que o
 * vendedor conhece a peça no dia a dia ("CP800", "A60") — e a busca por tipo
 * resolve o caso de "quero ver só as peças".
 *
 * Teclado: seta para baixo/cima anda na lista, Enter escolhe, Esc fecha. O
 * vendedor monta orçamento o dia inteiro; tirar a mão do teclado para usar o
 * mouse a cada item é o que mais atrasa.
 */
function semAcento(txt: string): string {
  return (txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

const TIPO_ROTULO: Record<string, string> = {
  product: 'Produto',
  part: 'Peça',
  service: 'Serviço',
}

interface ItemCatalogo {
  id: string
  name: string
  /** Modelo do produto — é o TÍTULO do item no orçamento ("CP1500"). */
  model: string
  /** Descrição comercial — vai como texto de apoio, não como título. */
  description: string
  code: string
  type: string
  price: number
  temFoto: boolean
}

function SeletorCatalogo({
  itens,
  selecionado,
  onEscolher,
}: {
  itens: ItemCatalogo[]
  selecionado: string
  onEscolher: (id: string) => void
}) {
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState('')
  const [destaque, setDestaque] = useState(0)
  const caixa = useRef<HTMLDivElement | null>(null)

  const atual = itens.find((c) => c.id === selecionado)

  const filtrados = useMemo(() => {
    const alvo = semAcento(busca.trim())
    if (!alvo) return itens
    return itens.filter((c) => {
      const nome = semAcento(c.name)
      const codigo = semAcento(c.code)
      const tipo = semAcento(TIPO_ROTULO[c.type] || c.type)
      return nome.includes(alvo) || codigo.includes(alvo) || tipo.includes(alvo)
    })
  }, [itens, busca])

  // Fecha ao clicar fora — sem isso, a lista fica aberta por cima dos outros
  // campos e o vendedor clica no lugar errado.
  useEffect(() => {
    if (!aberto) return
    function fora(e: MouseEvent) {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [aberto])

  useEffect(() => {
    setDestaque(0)
  }, [busca, aberto])

  const escolher = (c: ItemCatalogo) => {
    onEscolher(c.id)
    setAberto(false)
    setBusca('')
  }

  return (
    <div className="relative" ref={caixa}>
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        className="w-full flex items-center justify-between gap-2 bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-md px-2 h-8 text-xs text-left"
        aria-haspopup="listbox"
        aria-expanded={aberto}
      >
        <span className={atual ? 'text-white truncate' : 'text-slate-500 truncate'}>
          {atual ? atual.name : 'Buscar item do catálogo...'}
        </span>
        <Search className="w-3 h-3 text-slate-500 shrink-0" />
      </button>

      {aberto && (
        <div className="absolute z-50 left-0 right-0 mt-1 rounded-md border border-slate-700 bg-slate-950 shadow-xl overflow-hidden">
          <div className="p-1.5 border-b border-slate-800">
            <Input
              autoFocus
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setDestaque((d) => Math.min(d + 1, filtrados.length - 1))
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setDestaque((d) => Math.max(d - 1, 0))
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  const alvo = filtrados[destaque]
                  if (alvo) escolher(alvo)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setAberto(false)
                }
              }}
              placeholder="Digite nome, código ou tipo..."
              className="bg-slate-900 border-slate-700 text-xs text-white h-8"
            />
          </div>

          <div className="max-h-56 overflow-y-auto" role="listbox">
            {filtrados.length === 0 && (
              <div className="px-2 py-3 text-[10px] text-slate-500">
                Nenhum item com “{busca}”. Tente outra palavra, ou escreva a descrição no campo
                abaixo e o valor à mão.
              </div>
            )}
            {filtrados.map((c, i) => (
              <button
                key={c.id}
                type="button"
                role="option"
                aria-selected={c.id === selecionado}
                onMouseEnter={() => setDestaque(i)}
                onClick={() => escolher(c)}
                className={`w-full text-left px-2 py-1.5 border-b border-slate-800 last:border-0 ${
                  i === destaque ? 'bg-slate-800' : ''
                } ${c.id === selecionado ? 'text-[#81C64D]' : 'text-slate-200'}`}
              >
                <span className="block text-xs truncate">{c.name}</span>
                <span className="block text-[10px] text-slate-500 truncate">
                  {[
                    c.code || null,
                    TIPO_ROTULO[c.type] || c.type,
                    c.price ? moeda(c.price) : null,
                    c.temFoto ? 'com foto' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
            ))}
          </div>

          <div className="px-2 py-1 border-t border-slate-800 text-[10px] text-slate-500">
            {filtrados.length} de {itens.length} itens
          </div>
        </div>
      )}
    </div>
  )
}

interface ItemForm {
  chave: string
  catalog_item_id: string
  descricao: string
  quantidade: number
  valor_unitario: number
  observacao: string
}

function novoItem(): ItemForm {
  return {
    chave: Math.random().toString(36).slice(2),
    catalog_item_id: '',
    descricao: '',
    quantidade: 1,
    valor_unitario: 0,
    observacao: '',
  }
}

function moeda(v: number) {
  return (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function hojeMais(dias: number): string {
  const d = new Date()
  d.setDate(d.getDate() + dias)
  return d.toISOString().slice(0, 10)
}

export default function OrcamentoEditor() {
  const { negociacaoId } = useParams<{ negociacaoId: string }>()
  const navigate = useNavigate()

  const [revendedores, setRevendedores] = useState<Revendedor[]>([])
  const [catalogo, setCatalogo] = useState<ItemCatalogo[]>([])
  const [itens, setItens] = useState<ItemForm[]>([novoItem()])
  const [revendedorId, setRevendedorId] = useState('')
  const [validade, setValidade] = useState(hojeMais(15))
  // Nasce com a CONDIÇÃO PADRÃO da empresa, definida pelo dono em 19/11/2026 e
  // detalhada com os VALORES de cada parcela em 02/12/2026. O vendedor só
  // apaga se a venda tiver condição diferente — o caso comum já vem pronto.
  //
  // O texto depende do total, então ele é REGENERADO quando o total muda
  // (ver `condicoesTocadas` abaixo). Quem edita à mão assume o texto: a partir
  // daí a regeneração não mexe mais, para não apagar a condição negociada.
  const [condicoes, setCondicoes] = useState(() => condicaoPadrao(0))
  const [condicoesTocadas, setCondicoesTocadas] = useState(false)
  const [observacoes, setObservacoes] = useState('')
  /**
   * CONTATO DESTE ORÇAMENTO (dono, 15/12/2026).
   *
   * Nome e telefone de quem atende do lado do cliente — o gerente da loja, o
   * zelador do prédio, quem pediu o orçamento. Não é o cadastro do cliente: o
   * mesmo cliente trata cada negócio com uma pessoa diferente.
   *
   * Os dois vazios = o PDF sai exatamente como antes, sem bloco de contato.
   */
  const [contatoNome, setContatoNome] = useState('')
  const [contatoTelefone, setContatoTelefone] = useState('')

  /**
   * DUTO — regra do dono (02/12/2026): "o duto é padrão para os equipamento de
   * teto e não parede: sair no orçamento os dutos, salvo quando o usuário pedir
   * para alterar".
   *
   * `incluirDuto` começa marcado quando algum item do orçamento é de teto e vira
   * desmarcado quando o vendedor desmarca — a escolha dele manda. Não é campo
   * novo no banco: o duto é TEXTO nas observações, que é onde o dono pediu que
   * ficasse (nunca na descrição do item).
   */
  const [incluirDuto, setIncluirDuto] = useState(false)
  /** Parede: suporte de instalação e moldura. Espelho do duto (02/12/2026). */
  const [incluirParede, setIncluirParede] = useState(false)
  /** Trava: a exigência de instalação só é preenchida sozinha UMA vez. */
  const [dutoDecidido, setDutoDecidido] = useState(false)

  /**
   * O item é de teto?
   *
   * Olha a DESCRIÇÃO e as especificações do item, que agora vêm do cadastro do
   * produto — "Climatizador evaporativo de teto CP1500...". Não uso o campo
   * `type` do equipamento porque o item do orçamento pode não ter equipamento
   * vinculado (serviço avulso) e porque o texto do produto é o que o cliente lê.
   */
  const itemEhDeTeto = (texto: string) =>
    /teto/i.test(
      String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''),
    )

  /** Espelho para parede: o orçamento de parede leva suporte e moldura. */
  const itemEhDeParede = (texto: string) =>
    /parede/i.test(
      String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, ''),
    )

  /** Tira a linha do duto das observações, preservando o resto do texto. */
  const removerLinhaDoDuto = (texto: string) =>
    texto
      .split('\n')
      .filter((linha) => !/duto/i.test(linha))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()

  /**
   * Tira a linha de suporte/moldura.
   *
   * Cuidado: NÃO pode casar com "suporte para o aparelho" do texto do duto —
   * aquele suporte é do equipamento de teto e continua valendo. Por isso o
   * filtro exige "moldura", que só existe na linha de parede.
   */
  const removerLinhaDeParede = (texto: string) =>
    texto
      .split('\n')
      .filter((linha) => !/moldura/i.test(linha))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  const [repNome, setRepNome] = useState('')
  const [repTelefone, setRepTelefone] = useState('')
  const [repEmail, setRepEmail] = useState('')
  /**
   * BUSCA DE VENDEDOR PARA O REPRESENTANTE — pedido do dono em 27/11/2026.
   *
   * Antes: três campos de texto livre, e quem esquecia de preencher deixava o
   * orçamento sem responsável. Pior: nome digitado errado (ou apelido) não
   * casava com nenhum cadastro, e o PDF saía sem telefone nem e-mail para o
   * cliente retornar.
   *
   * Agora: campo de busca nos usuários cadastrados. Ao escolher, nome,
   * telefone e e-mail vêm do cadastro. E se ninguém for escolhido, o
   * orçamento assume QUEM ESTÁ CRIANDO — que é a pessoa certa na maioria das
   * vezes, e melhor que um campo vazio.
   */
  const [vendedores, setVendedores] = useState<
    Array<{ id: string; name: string; email?: string; phone?: string; role?: string }>
  >([])
  const [buscaVendedor, setBuscaVendedor] = useState('')
  const [mostrarBusca, setMostrarBusca] = useState(false)
  const [vendedorEscolhido, setVendedorEscolhido] = useState<string>('')
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [posSalvamento, setPosSalvamento] = useState('')
  const [orcamentoIncerto, setOrcamentoIncerto] = useState('')
  const salvandoRef = useRef(false)
  const [erro, setErro] = useState('')
  const [proposta, setProposta] = useState<{ id: string; numero: string } | null>(null)
  const [numero, setNumero] = useState('')
  const [erroNumero, setErroNumero] = useState('')
  const [anexosAtuais, setAnexosAtuais] = useState<Array<{ nome: string }>>([])
  const [enviandoAnexo, setEnviandoAnexo] = useState(false)

  /**
   * ORÇAMENTO ÚNICO DA NEGOCIAÇÃO (07/12/2026).
   *
   * Antes existia uma LISTA (`historico`) de versões. O dono removeu o
   * histórico: "ao criar um orçamento ele é único, e ao abrir orçamentos
   * novamente, ele já abre preenchido com as alterações do orçamento criado".
   *
   * `orcamentoExistenteId` guarda o registro que já existe nesta negociação.
   * Com ele preenchido, o formulário veio carregado e salvar ATUALIZA o mesmo
   * registro em vez de criar outro.
   */
  const [orcamentoExistenteId, setOrcamentoExistenteId] = useState('')
  const [carregandoOrcamento, setCarregandoOrcamento] = useState(true)
  const [reabrindoId, setReabrindoId] = useState('')

  /**
   * CARREGA OS VENDEDORES E JÁ PREENCHE O REPRESENTANTE COM QUEM ESTÁ CRIANDO.
   *
   * PEDIDO DO DONO (27/11/2026): "se não preencher, precisa ser colocado
   * automaticamente o usuário que está criando esse orçamento".
   *
   * Uso a rota `/equipe/usuarios` (que lista todos os papéis, não só técnico) e
   * filtro vendedor + administrador: são quem atende cliente. Técnico e
   * personalizado sem CRM ficam de fora — não é papel deles vender.
   *
   * O preenchimento automático só acontece se o campo estiver VAZIO: se a
   * pessoa já escreveu algo, não sobrescrevo o trabalho dela.
   */
  useEffect(() => {
    Promise.all([crmService.revendedores(), crmService.etapas()])
      .then(([revs]) => {
        setRevendedores(revs)
      })
      .catch(() => setRevendedores([]))

    /**
     * HISTÓRICO DE ORÇAMENTOS DA NEGOCIAÇÃO — pedido do dono (27/11/2026).
     *
     * Antes só existia o botão "criar orçamento": salvava por cima do anterior e
     * não havia lista. Quem precisava reenviar um orçamento de semana passada não
     * tinha como achar, nem sabia que já tinha mandado um.
     *
     * Agora a tela carrega as versões e permite REABRIR uma delas: os itens, o
     * representante, a validade e as condições voltam para o formulário, e o
     * vendedor só gera o PDF de novo. Reabrir não regrava nada — só carrega.
     */
    /**
     * O DEFEITO QUE O DONO ENCONTROU (27/11/2026): "se não preencher o vendedor
     * é o usuário que está fazendo o orçamento, achei que já tinha deixado
     * claro isso".
     *
     * A primeira versão lia `/equipe/usuarios` e esperava os campos `name`,
     * `email` e `phone`. Só que aquela rota devolve `{ nome, papel }` — sem
     * e-mail e sem telefone, por decisão de privacidade pensada para o chat do
     * assistente. Resultado: a comparação `u.papel === 'sales'` dava sempre
     * falso, a lista chegava vazia e o preenchimento automático NUNCA rodava.
     * O erro estava silencioso: `catch` engolia tudo e a tela ficava manual.
     *
     * Agora leio `/equipe/vendedores`, que devolve exatamente o que o orçamento
     * precisa (nome, e-mail, telefone) e só de quem pode atender cliente.
     *
     * REGRA DO DONO, agora explícita: se ninguém for escolhido, o representante
     * É O USUÁRIO LOGADO. Isso vale sempre — inclusive para quem não está na
     * lista de vendedores, porque quem criou o orçamento é quem responde por
     * ele. O único caso em que não preencho é quando já existe valor no campo
     * (orçamento reaberto, ou revendedor que trouxe o representante dele).
     */
    async function carregarVendedores() {
      const eu = pb.authStore.record as {
        id?: string
        name?: string
        email?: string
        phone?: string
      } | null

      try {
        const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''
        const res = await fetch(`${baseUrl}/backend/v1/equipe/vendedores`, {
          headers: { Authorization: pb.authStore.token },
        })
        if (res.ok) {
          const corpo = await res.json()
          const lista: Array<{
            id: string
            nome: string
            papel: string
            papel_nome: string
            email: string
            telefone: string
          }> = corpo.vendedores || []
          setVendedores(
            lista.map((v) => ({
              id: v.id,
              name: v.nome,
              role: v.papel,
              email: v.email,
              phone: v.telefone,
            })),
          )

          // Quem está criando: usa o cadastro da lista, que tem os dados
          // completos; se não estiver nela, cai no registro do login.
          const meuCadastro = lista.find((v) => v.id === eu?.id)
          if (meuCadastro) {
            setRepNome((atual) => atual || meuCadastro.nome || '')
            setRepTelefone((atual) => atual || meuCadastro.telefone || '')
            setRepEmail((atual) => atual || meuCadastro.email || '')
            setVendedorEscolhido((atual) => atual || meuCadastro.id)
            return
          }
        }
      } catch {
        /* sem rede: ainda preenche com o registro do login abaixo */
      }

      // Fallback que não depende da rota: o próprio registro logado.
      if (eu?.name) {
        setRepNome((atual) => atual || eu.name || '')
        setRepTelefone((atual) => atual || eu.phone || '')
        setRepEmail((atual) => atual || eu.email || '')
        setVendedorEscolhido((atual) => atual || eu.id || '')
      }
    }
    void carregarVendedores()

    /**
     * CARREGA O ORÇAMENTO JÁ SALVO DESTA NEGOCIAÇÃO (07/12/2026).
     *
     * Substitui o antigo carregamento de histórico. A negociação tem UM
     * orçamento: se existir, o formulário abre já preenchido com o que foi
     * salvo da última vez — exatamente o que o dono pediu ("ao abrir
     * orçamentos novamente, ele já abre preenchido com as alterações").
     *
     * Falha aqui não trava a tela: cai no formulário em branco.
     */
    async function carregarOrcamentoExistente() {
      try {
        const corpo = await comPrazo(async (signal) => {
          const res = await fetch(
            `${import.meta.env.VITE_POCKETBASE_URL || ''}/backend/v1/crm/negociacoes/${negociacaoId}/propostas`,
            { headers: { Authorization: pb.authStore.token }, signal },
          )
          if (!res.ok) throw new Error('Não foi possível verificar o orçamento existente.')
          return res.json()
        })
        if (corpo.aviso) throw new Error('Não foi possível verificar o orçamento existente.')
        const lista: Array<{ id: string; versao?: number }> = corpo.propostas || []
        if (!lista.length) return
        // A mais nova manda: se ainda houver versões antigas no banco, é ela
        // que representa o orçamento atual da negociação.
        const atual = lista.slice().sort((a, b) => (b.versao || 1) - (a.versao || 1))[0]
        if (atual?.id) await reabrirVersao(atual.id, true)
      } catch {
        setOrcamentoIncerto(negociacaoId || '')
        setErro('Não foi possível carregar o orçamento existente. Reabra a tela antes de salvar.')
      } finally {
        setCarregandoOrcamento(false)
      }
    }
    void carregarOrcamentoExistente()

    pb.collection('catalog_items')
      .getFullList<{
        id: string
        name: string
        model: string
        description: string
        code: string
        type: string
        price: number
        fotos: string
        active: boolean
      }>({ filter: 'active = true', sort: 'name' })
      .then((lista) => {
        setCatalogo(
          lista.map((c) => ({
            id: c.id,
            name: c.name,
            model: c.model || c.name,
            description: c.description || '',
            code: c.code,
            type: c.type,
            price: c.price || 0,
            temFoto: !!c.fotos,
          })),
        )
      })
      .catch(() => setCatalogo([]))
      .finally(() => setCarregando(false))
  }, [])

  const revSelecionado = revendedores.find((r) => r.id === revendedorId)

  // Ao escolher revendedor, os dados do representante dele preenchem o campo.
  useEffect(() => {
    if (!revSelecionado) return
    if (!repNome && revSelecionado.representante) setRepNome(revSelecionado.representante)
    if (!repTelefone && revSelecionado.representante_telefone) {
      setRepTelefone(revSelecionado.representante_telefone)
    }
    if (!repEmail && revSelecionado.representante_email) {
      setRepEmail(revSelecionado.representante_email)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revendedorId])

  const total = useMemo(
    () => itens.reduce((s, it) => s + (it.quantidade || 0) * (it.valor_unitario || 0), 0),
    [itens],
  )

  /**
   * CONDIÇÃO PADRÃO ACOMPANHA O TOTAL — 02/12/2026.
   *
   * O dono pediu que a condição padrão mostre "os valores de pagamento de cada
   * parcela e da entrada". Como esses valores saem do total, o texto tem de ser
   * reescrito quando o vendedor muda um item — senão o boleto impresso no PDF
   * fecha num valor e o orçamento em outro.
   *
   * Só regenera enquanto o vendedor NÃO editou o campo à mão: quem negociou
   * condição diferente não pode ter o texto trocado por baixo.
   */
  useEffect(() => {
    if (condicoesTocadas) return
    setCondicoes(condicaoPadrao(total))
  }, [total, condicoesTocadas])

  /**
   * MARCA O DUTO SOZINHO quando entra item de teto (02/12/2026).
   *
   * Regra do dono: duto é padrão para equipamento de TETO, não de parede, e sai
   * no orçamento "salvo quando o usuário pedir para alterar".
   *
   * Só ACRESCENTA e só na primeira vez que aparece um item de teto: se o
   * vendedor apagar a linha porque o cliente dispensou, o efeito não pode
   * reescrever por cima a cada tecla. Por isso a trava `dutoDecidido`.
   */
  useEffect(() => {
    if (dutoDecidido) return
    const temTeto = itens.some((it) => itemEhDeTeto(it.descricao))
    const temParede = itens.some((it) => itemEhDeParede(it.descricao))
    if (!temTeto && !temParede) return
    setDutoDecidido(true)

    /**
     * TETO -> duto; PAREDE -> suporte e moldura (regra espelhada, 02/12/2026).
     * Cada exigência é acrescentada UMA vez; se as duas posições aparecerem no
     * mesmo orçamento, as duas entram — é o caso de instalar um aparelho de
     * teto e outro de parede na mesma obra.
     */
    const acrescentar = (atual: string, linha: string) =>
      atual.includes(linha) ? atual : (atual.trimEnd() ? atual.trimEnd() + '\n\n' : '') + linha

    if (temTeto) {
      setIncluirDuto(true)
      setObservacoes((atual) => acrescentar(atual, DUTO_TETO_PADRAO))
    }
    if (temParede) {
      setIncluirParede(true)
      setObservacoes((atual) => acrescentar(atual, SUPORTE_PAREDE_PADRAO))
    }
  }, [itens, dutoDecidido])

  /**
   * REABRE um orçamento já salvo, para reenviar ou ajustar.
   *
   * Busca os dados daquela versão na rota `/crm/propostas/{id}/dados` — a mesma
   * que o PDF usa, então o que aparece na tela é exatamente o que o cliente
   * recebeu. NÃO grava nada: salvar depois cria a versão seguinte, preservando
   * a que foi reaberta.
   */
  const reabrirVersao = async (id: string, silencioso = false) => {
    setReabrindoId(id)
    try {
      const dados = await crmService.dadosOrcamento(id)

      // Itens voltam como vieram no documento, reconstruindo o formulário.
      setItens(
        (dados.itens || []).length
          ? dados.itens.map((it) => ({
              chave: Math.random().toString(36).slice(2),
              /*
               * PRESERVAR O VÍNCULO COM O CATÁLOGO (02/12/2026).
               *
               * Aqui estava uma das causas de "o orçamento escreve o modelo e
               * não o item": ao reabrir uma versão salva, o vínculo era zerado
               * (`catalog_item_id: ''`). Na próxima gravação o item virava
               * texto livre, perdia especificação, foto e vínculo com o
               * produto — e ninguém percebia, porque a tela mostrava a
               * descrição antiga.
               *
               * A rota `/dados` agora devolve `catalog_item_id` para a tela
               * poder devolver o vínculo ao formulário.
               */
              catalog_item_id: it.catalog_item_id || '',
              descricao: it.descricao || '',
              quantidade: Number(it.quantidade) || 1,
              valor_unitario: Number(it.valor_unitario) || 0,
              observacao: it.observacao || '',
            }))
          : [novoItem()],
      )
      // Orçamento reaberto: respeita o texto que foi salvo (pode ter sido
      // negociado) e marca como editado para a regeneração automática não
      // sobrescrever o que o vendedor combinou com o cliente.
      // Total do documento reaberto: soma os itens que vieram da versão salva,
      // para o texto padrão nascer com os valores certos dessa versão.
      const totalDaVersao = (dados.itens || []).reduce(
        (s, it) => s + (Number(it.quantidade) || 0) * (Number(it.valor_unitario) || 0),
        0,
      )
      setCondicoes(dados.proposta.condicoes || condicaoPadrao(totalDaVersao))
      setCondicoesTocadas(Boolean(dados.proposta.condicoes))
      setObservacoes(dados.proposta.observacoes || '')
      setValidade(dados.proposta.validade || hojeMais(15))
      // Contato do orçamento: vem da rota /dados. Vazio quando nunca foi
      // preenchido — e aí o PDF não mostra nada, como o dono pediu.
      setContatoNome(dados.contato?.nome || '')
      setContatoTelefone(dados.contato?.telefone || '')
      if (dados.representante?.nome) {
        setRepNome(dados.representante.nome)
        setRepTelefone(dados.representante.telefone || '')
        setRepEmail(dados.representante.email || '')
        setVendedorEscolhido('')
      }
      if (dados.revendedor?.id) setRevendedorId(dados.revendedor.id)
      setProposta({ id: dados.proposta.id, numero: dados.proposta.numero })
      setNumero(dados.proposta.numero || '')
      // Anexos já gravados: aparecem na lista ao reabrir o orçamento. Antes a
      // lista só era preenchida no momento do envio, então ao reabrir a seção
      // "Anexos" parecia vazia mesmo com arquivos gravados (e o usuário
      // reenviava o mesmo projeto, duplicando).
      setAnexosAtuais((dados.anexos || []).map((a) => ({ nome: a.nome })))
      // Guarda o registro carregado: salvar ATUALIZA este orçamento.
      setOrcamentoExistenteId(dados.proposta.id)
      if (!silencioso) {
        window.scrollTo({ top: 0, behavior: 'smooth' })
        toast.success(
          `Orçamento ${dados.proposta.numero} carregado. Salvar atualiza este orçamento.`,
        )
      }
    } catch (error) {
      if (silencioso) throw error
      toast.error('Não foi possível abrir esse orçamento.')
    } finally {
      setReabrindoId('')
    }
  }

  /**
   * ESCOLHER DO CATÁLOGO — traz o item completo, não só o modelo.
   *
   * ERRO APONTADO PELO DONO (02/12/2026): "o orçamento continua escrevendo o
   * modelo na descrição e não adicionando o item". A tela preenchia o campo com
   * `c.name` — o MODELO puro ("CP1500") — e o vendedor mandava isso como
   * descrição do item. O cadastro tinha a descrição comercial completa e ela
   * nunca aparecia.
   *
   * Agora a descrição vem de `description` (o campo Descrição do cadastro) e cai
   * em `name` só quando o cadastro estiver sem descrição — melhor mostrar o
   * modelo do que campo vazio.
   *
   * A tela também passa a TRAVAR o campo (ver `editavel`), porque item de
   * catálogo tem de refletir o produto: se o vendedor escrever por cima, o
   * orçamento e o cadastro divergem e ninguém sabe qual é o certo depois.
   */
  const escolherDoCatalogo = (chave: string, catalogoId: string) => {
    const c = catalogo.find((x) => x.id === catalogoId)
    setItens((atual) =>
      atual.map((it) =>
        it.chave === chave
          ? {
              ...it,
              catalog_item_id: catalogoId,
              // O TÍTULO do item é o MODELO ("CP1500"). A descrição comercial
              // do cadastro entra como texto de apoio e é buscada pelo servidor
              // na hora de montar o documento — o vendedor não digita de novo.
              descricao: c ? c.model || c.name : it.descricao,
              valor_unitario: c && c.price ? c.price : it.valor_unitario,
            }
          : it,
      ),
    )
  }

  /**
   * APAGAR A VERSÃO DO HISTÓRICO — REMOVIDO (07/12/2026).
   *
   * A função apagava uma versão da lista. Como o histórico acabou e cada
   * negociação tem UM orçamento, não existe mais "versão" para apagar pela
   * tela. A rota `DELETE /crm/propostas/{id}` continua no servidor (o
   * administrador pode precisar), mas nada na tela a chama.
   */

  /** Cancelar o vínculo devolve o campo para edição manual, sem apagar o texto. */
  const desvincularDoCatalogo = (chave: string) => {
    setItens((atual) =>
      atual.map((it) => (it.chave === chave ? { ...it, catalog_item_id: '' } : it)),
    )
  }

  /**
   * REMOVE LINHAS DE REPRESENTANTE DAS OBSERVAÇÕES.
   *
   * Pedido do dono (02/12/2026): "não precisa escrever nas observações o
   * representante e seus dados novamente, visto que estão inseridos na parte de
   * parceiros". O PDF já imprime o quadro do parceiro — repetir no texto cria
   * duas versões do mesmo dado, e quando o representante muda uma delas fica
   * velha no papel.
   *
   * Remove a LINHA inteira que cita representante, e só ela: apagar o bloco de
   * observações por conter a palavra seria destrutivo demais num campo livre
   * onde também moram frete, prazo e DIFAL.
   */
  const removerLinhasDeRepresentante = (texto: string) =>
    texto
      .split('\n')
      .filter((linha) => !/representante|juraaci|regis/i.test(linha))
      // Limpa as linhas em branco que sobram da remoção, sem juntar parágrafos
      // que existiam antes.
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()

  const atualizar = (chave: string, campo: keyof ItemForm, valor: string | number) => {
    setItens((atual) => atual.map((it) => (it.chave === chave ? { ...it, [campo]: valor } : it)))
  }

  const salvar = async (imprimirDepois: boolean) => {
    if (
      !negociacaoId ||
      carregandoOrcamento ||
      salvandoRef.current ||
      orcamentoIncerto === negociacaoId
    )
      return
    const validos = itens.filter((it) => it.descricao.trim() && it.quantidade > 0)
    if (!validos.length) {
      toast.error('Adicione pelo menos um item com descrição.')
      return
    }
    salvandoRef.current = true
    setSalvando(true)
    setErro('')
    const dados = {
      negociacao_id: negociacaoId,
      // Código digitado. Vazio = o servidor gera no padrão.
      numero: numero.trim() || undefined,
      itens: validos.map((it) => ({
        catalog_item_id: it.catalog_item_id || undefined,
        descricao: it.descricao.trim(),
        quantidade: it.quantidade,
        valor_unitario: it.valor_unitario,
        observacao: it.observacao || undefined,
      })),
      revendedor_id: revendedorId || null,
      validade: validade || undefined,
      condicoes: condicoes || undefined,
      observacoes: observacoes || undefined,
      // Trava final da regra do dono: orçamento sem representante fica com
      // QUEM CRIOU. Se a tela não preencheu (rota fora do ar, sessão antiga),
      // o registro do login cobre — e o PDF nunca sai sem assinatura.
      representante_nome:
        repNome || (pb.authStore.record as { name?: string } | null)?.name || undefined,
      representante_telefone: repTelefone || undefined,
      // CONTATO DESTE ORÇAMENTO (dono, 15/12/2026). Mando vazio quando o
      // vendedor apagou: o servidor interpreta vazio como "sem contato" e o
      // PDF simplesmente não monta o bloco.
      contato_nome: contatoNome.trim() || undefined,
      contato_telefone: contatoTelefone.trim() || undefined,
      representante_email:
        repEmail || (pb.authStore.record as { email?: string } | null)?.email || undefined,
    }
    const r = await crmService
      .salvarOrcamento(dados, orcamentoExistenteId || undefined)
      .catch(
        (): Awaited<ReturnType<typeof crmService.salvarOrcamento>> => ({
          ok: false,
          incerto: true,
          erro: 'Não foi possível confirmar o orçamento. Confira o registro antes de salvar novamente.',
        }),
      )
      .finally(() => setSalvando(false))

    if (!r.ok || !r.id) {
      salvandoRef.current = false
      if (r.incerto) setOrcamentoIncerto(negociacaoId)
      // Código repetido não é erro de sistema: é aviso no próprio campo, para
      // o vendedor trocar o código sem perder o que digitou.
      if (r.codigoDuplicado) {
        setErroNumero(r.erro || 'Esse código já está em uso.')
        return
      }
      setErro(r.erro || 'Não foi possível salvar.')
      toast.error(r.erro || 'Não foi possível salvar.')
      return
    }

    setErroNumero('')
    setProposta({ id: r.id, numero: r.numero || '' })
    // Guarda o registro: o próximo "Salvar" ATUALIZA este, não cria outro.
    setOrcamentoExistenteId(r.id)
    setCarregandoOrcamento(false)
    // O código efetivo vai para o campo: se foi gerado, o vendedor passa a ver.
    setNumero(r.numero || '')
    const resultado = r.confirmadoPorLeitura
      ? 'confirmado no servidor'
      : r.atualizado
        ? 'atualizado'
        : 'criado'
    toast.success(`Orçamento ${r.numero} ${resultado}.`)

    // ---------- FLUXO: orçamento → etapa "Orçamento enviado" (08/12/2026) ----------
    //
    // PEDIDO DO DONO: "ao criar uma negociação, se um orçamento for criado, ele
    // automaticamente deve ir para o campo de orçamento enviado".
    //
    // O servidor grava o número na negociação e move a etapa (sem retroceder).
    // Se essa chamada falhar, o orçamento JÁ está salvo e o vendedor não perde
    // nada — só não há avanço automático de etapa, e a mensagem diz isso.
    setPosSalvamento(
      imprimirDepois ? 'Orçamento salvo. Preparando PDF…' : 'Orçamento salvo. Conferindo a etapa…',
    )
    try {
      const atualizarEtapa = comPrazo(async (signal) => {
        const resp = await fetch(
          `${import.meta.env.VITE_POCKETBASE_URL || ''}/backend/v1/crm/orcamento-enviado`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: pb.authStore.token,
            },
            body: JSON.stringify({ negociacao_id: negociacaoId, proposta_id: r.id }),
            signal,
          },
        )
        if (!resp.ok) throw new Error('Não foi possível confirmar o avanço da negociação.')
        const fluxo = (await resp.json()) as { etapa_movida?: boolean; etapa_nome?: string }
        if (fluxo.etapa_movida && fluxo.etapa_nome) {
          toast.success(`Negociação movida para "${fluxo.etapa_nome}".`)
        }
      }).catch(() => {
        toast.warning('O orçamento está salvo. Não foi possível confirmar o avanço da negociação.')
      })
      await Promise.all([atualizarEtapa, imprimirDepois ? abrirPdf(r.id) : undefined])
    } finally {
      salvandoRef.current = false
      setPosSalvamento('')
    }
  }

  const enviarAnexos = async (arquivos: FileList | null) => {
    if (!arquivos || !arquivos.length || !proposta) return
    setEnviandoAnexo(true)
    try {
      // Um FormData por lote: o PocketBase acumula os arquivos no campo.
      const fd = new FormData()
      for (let i = 0; i < arquivos.length; i++) {
        fd.append('anexos', arquivos[i])
      }
      const atualizado = await pb.collection('crm_propostas').update(proposta.id, fd)
      const nomes = String(atualizado.anexos || '')
        .split(',')
        .filter(Boolean)
        .map((n) => ({ nome: n.trim() }))
      setAnexosAtuais(nomes)
      toast.success(`${arquivos.length} arquivo(s) anexado(s).`)
    } catch (err) {
      const msg = (err as { message?: string })?.message || ''
      toast.error(
        msg.includes('permission') || msg.includes('403')
          ? 'Seu perfil não pode anexar neste orçamento.'
          : 'Não foi possível anexar. Tente um arquivo menor.',
      )
    } finally {
      setEnviandoAnexo(false)
    }
  }

  const abrirPdf = async (id: string) => {
    try {
      const dados: DadosOrcamento = await crmService.dadosOrcamento(id)
      abrirOrcamentoPdf(dados)
    } catch (e) {
      toast.error((e as Error).message || 'Não foi possível abrir o PDF.')
    }
  }

  if (carregando) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-slate-400 py-8">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando...
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(`/comercial/negociacao/${negociacaoId}`)}
            className="text-slate-400 h-8 w-8"
            aria-label="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="text-lg font-bold text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-[#81C64D]" />
              Orçamento
            </h1>
            <p className="text-[11px] text-slate-400">
              {revendedorId
                ? 'Sai com a logo da Perferro e a do revendedor.'
                : 'Vendedor interno: sai só com a logo da Perferro.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-[#81C64D]">{moeda(total)}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => salvar(false)}
            disabled={
              salvando ||
              !!posSalvamento ||
              carregandoOrcamento ||
              orcamentoIncerto === negociacaoId
            }
            className="border-slate-700 bg-slate-900 text-slate-300 text-[11px] h-8"
          >
            {salvando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Salvar'}
          </Button>
          <Button
            size="sm"
            onClick={() => salvar(true)}
            disabled={
              salvando ||
              !!posSalvamento ||
              carregandoOrcamento ||
              orcamentoIncerto === negociacaoId
            }
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#121926] font-semibold text-[11px] h-8"
          >
            Salvar e gerar PDF
          </Button>
        </div>
      </div>

      {posSalvamento && (
        <p role="status" className="text-xs text-slate-300">
          {posSalvamento}
        </p>
      )}
      {erro && (
        <Card className="bg-rose-950/30 border-rose-900/50 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <p className="text-[11px] text-rose-200">{erro}</p>
        </Card>
      )}

      {proposta && (
        <Card className="bg-emerald-950/20 border-emerald-900/40 p-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] text-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Orçamento <strong className="font-mono">{proposta.numero}</strong> salvo.
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => abrirPdf(proposta.id)}
            className="text-emerald-300 text-[10px] h-7"
          >
            Abrir PDF
          </Button>
        </Card>
      )}

      {/*
        HISTÓRICO REMOVIDO (07/12/2026).

        Pedido do dono: "retire o histórico de orçamentos, agora ao criar um
        orçamento ele é único, e ao abrir orçamentos novamente, ele já abre
        preenchido com as alterações do orçamento criado".

        A lista de versões saiu da tela. Cada negociação tem UM orçamento: o
        formulário abre preenchido e salvar ATUALIZA o mesmo registro
        (ver crm_propostas.js). Sem a lista, não fica a dúvida de qual versão
        é a válida na hora de mandar ao cliente.
      */}

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-3">
          {/* ---------- itens ---------- */}
          <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-white">Itens</h2>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setItens((a) => [...a, novoItem()])}
                className="border-slate-700 bg-slate-900 text-slate-300 text-[10px] h-7"
              >
                <Plus className="w-3 h-3 mr-1" /> Item
              </Button>
            </div>

            {itens.map((it, idx) => (
              <div
                key={it.chave}
                className="rounded-lg border border-slate-800 bg-slate-900/40 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-500">Item {idx + 1}</span>
                  {itens.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItens((a) => a.filter((x) => x.chave !== it.chave))}
                      className="text-slate-500 hover:text-rose-400"
                      aria-label="Remover item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] text-slate-400">
                    Do catálogo (traz a foto do modelo e o preço)
                  </Label>
                  <SeletorCatalogo
                    itens={catalogo}
                    selecionado={it.catalog_item_id}
                    onEscolher={(id) => escolherDoCatalogo(it.chave, id)}
                  />
                </div>

                <div className="grid grid-cols-12 gap-1.5">
                  <div className="col-span-6 space-y-1">
                    <Label className="text-[10px] text-slate-400">
                      Descrição
                      {it.catalog_item_id ? (
                        <span className="text-emerald-400/80"> — do cadastro</span>
                      ) : null}
                    </Label>
                    {/*
                      ITEM DO CATÁLOGO: descrição travada, vinda do cadastro.
                      Pedido do dono (02/12/2026): o orçamento estava escrevendo
                      o modelo ("CP1500") no lugar do produto. Deixar o campo
                      livre é o que permitia isso acontecer de novo.
                      O caminho para texto próprio é "Trocar para item avulso".
                    */}
                    <Input
                      value={it.descricao}
                      onChange={(e) => atualizar(it.chave, 'descricao', e.target.value)}
                      readOnly={!!it.catalog_item_id}
                      title={
                        it.catalog_item_id
                          ? 'Vem do cadastro do catálogo. Para escrever outro texto, troque para item avulso.'
                          : undefined
                      }
                      placeholder="Ex.: Bomba submersa 2.700 L/h"
                      className={
                        it.catalog_item_id
                          ? 'bg-slate-800 border-slate-700 text-xs text-slate-300 h-8'
                          : 'bg-slate-900 border-slate-700 text-xs text-white h-8'
                      }
                    />
                    {it.catalog_item_id ? (
                      <button
                        type="button"
                        onClick={() => desvincularDoCatalogo(it.chave)}
                        className="text-[10px] text-slate-400 underline hover:text-white"
                      >
                        Trocar para item avulso
                      </button>
                    ) : null}
                  </div>
                  <div className="col-span-2 space-y-1">
                    <Label className="text-[10px] text-slate-400">Qtd</Label>
                    <Input
                      type="number"
                      min={1}
                      value={it.quantidade}
                      onChange={(e) =>
                        atualizar(it.chave, 'quantidade', Number(e.target.value) || 0)
                      }
                      className="bg-slate-900 border-slate-700 text-xs text-white h-8"
                    />
                  </div>
                  <div className="col-span-4 space-y-1">
                    <Label className="text-[10px] text-slate-400">Valor unitário</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={it.valor_unitario}
                      onChange={(e) =>
                        atualizar(it.chave, 'valor_unitario', Number(e.target.value) || 0)
                      }
                      className="bg-slate-900 border-slate-700 text-xs text-white h-8"
                    />
                  </div>
                </div>
              </div>
            ))}
          </Card>

          {/* ---------- condições ---------- */}
          <Card className="bg-[#121926] border-slate-800 p-3 sm:p-4 space-y-2">
            <h2 className="text-xs font-bold text-white">Condições e observações</h2>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[10px] text-slate-400">Condições de pagamento</Label>
                {/* Atalho para voltar ao padrão depois de editar à mão: sem
                    isto, quem troca as condições e se arrepende teria de
                    redigitar o texto inteiro. */}
                {!ehCondicaoPadrao(condicoes) && (
                  <button
                    type="button"
                    onClick={() => {
                      // Voltar ao padrão também destrava a regeneração: o texto
                      // volta a acompanhar o total quando um item mudar.
                      setCondicoesTocadas(false)
                      setCondicoes(condicaoPadrao(total))
                    }}
                    className="text-[10px] text-[#81C64D] hover:underline"
                  >
                    usar padrão
                  </button>
                )}
              </div>
              <Textarea
                value={condicoes}
                onChange={(e) => {
                  // Editar à mão assume o texto: a partir daqui a regeneração
                  // automática não sobrescreve mais o que foi negociado.
                  setCondicoesTocadas(true)
                  setCondicoes(e.target.value)
                }}
                rows={6}
                className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
              />
              <p className="text-[10px] text-slate-500">
                {ehCondicaoPadrao(condicoes)
                  ? `Padrão da empresa: ${CONDICAO_PADRAO_RESUMO} — os valores das parcelas são recalculados quando o total muda.`
                  : 'Condição personalizada — vai sair assim no PDF.'}
              </p>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Observações</Label>
              <Textarea
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                rows={4}
                placeholder="Ex.: inclui frete, montagem e startup. Dutos inclusos para equipamento de teto."
                className="bg-slate-900 border-slate-700 text-xs text-white resize-none"
              />
              {/*
                REPRESENTANTE NÃO VAI NAS OBSERVAÇÕES.
                Pedido do dono (02/12/2026): "não precisa escrever nas
                observações o representante e seus dados novamente, visto que
                estão inseridos na parte de parceiros". O PDF já tem quadro
                próprio do parceiro/representante; repetir no texto suja o
                documento e ainda corre o risco de divergir do cadastro.
                O aviso não bloqueia: quem já colou pode apagar com um clique.
              */}
              {/representante|juraaci|regis/i.test(observacoes) ? (
                <div className="flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1">
                  <span className="text-[10px] text-amber-300">
                    O representante já aparece no quadro de parceiros do PDF.
                  </span>
                  <button
                    type="button"
                    onClick={() => setObservacoes(removerLinhasDeRepresentante(observacoes))}
                    className="whitespace-nowrap text-[10px] font-semibold text-amber-200 underline hover:text-white"
                  >
                    Remover
                  </button>
                </div>
              ) : null}
              <p className="text-[10px] text-slate-500">
                Aqui vão frete, montagem, startup, duto, prazo e DIFAL. Não repita o representante.
              </p>
              {/*
              DUTO AUTOMÁTICO — regra do dono (02/12/2026): "o duto é padrão
              para os equipamento de teto e não parede: sair no orçamento os
              dutos, salvo quando o usuário pedir para alterar".
              Vem marcado quando algum item do orçamento é de teto. O vendedor
              desmarca (parede, ou cliente dispensou) e a escolha dele manda.
            */}
              <label className="flex items-start gap-2 rounded border border-slate-700 bg-slate-900/60 px-2 py-1.5">
                <input
                  type="checkbox"
                  checked={incluirDuto}
                  onChange={(e) => {
                    const marcar = e.target.checked
                    setIncluirDuto(marcar)
                    setObservacoes((atual) =>
                      marcar
                        ? atual.includes(DUTO_TETO_PADRAO)
                          ? atual
                          : (atual ? atual.trimEnd() + '\n\n' : '') + DUTO_TETO_PADRAO
                        : removerLinhaDoDuto(atual),
                    )
                  }}
                  className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                />
                <span className="text-[10px] leading-snug text-slate-300">
                  <span className="font-semibold text-white">Incluir duto</span> — padrão para
                  equipamento de <span className="text-emerald-400">teto</span>; desmarque para
                  parede ou quando o cliente dispensar.
                </span>
              </label>

              {/* PAREDE: suporte de instalação e moldura — regra espelhada. */}
              <label className="flex items-start gap-2 rounded border border-slate-700 bg-slate-900/60 px-2 py-1.5">
                <input
                  type="checkbox"
                  checked={incluirParede}
                  onChange={(e) => {
                    const marcar = e.target.checked
                    setIncluirParede(marcar)
                    setObservacoes((atual) =>
                      marcar
                        ? atual.includes(SUPORTE_PAREDE_PADRAO)
                          ? atual
                          : (atual ? atual.trimEnd() + '\n\n' : '') + SUPORTE_PAREDE_PADRAO
                        : removerLinhaDeParede(atual),
                    )
                  }}
                  className="mt-0.5 h-3.5 w-3.5 accent-emerald-500"
                />
                <span className="text-[10px] leading-snug text-slate-300">
                  <span className="font-semibold text-white">Incluir suporte e moldura</span> —
                  padrão para equipamento de <span className="text-sky-400">parede</span>; desmarque
                  quando o cliente dispensar.
                </span>
              </label>
            </div>
          </Card>
        </div>

        {/* ---------- lateral ---------- */}
        <div className="space-y-3">
          <Card className="bg-[#121926] border-slate-800 p-3 space-y-2">
            <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-slate-500" />
              Quem emite
            </h2>
            {/*
              CÓDIGO DO ORÇAMENTO — FORA DO FORMULÁRIO (dono, 15/12/2026).
              "Retire o código do orçamento."

              O campo de digitar saiu: o código era fonte de erro (número
              repetido, padrão esquecido) sem resolver nada que o vendedor
              precisasse — o servidor sempre gerou um quando o campo vinha
              vazio. O número CONTINUA existindo no registro e aparece aqui
              como referência, para o vendedor citar ao cliente.
            */}
            {proposta?.numero && (
              <p className="text-[10px] text-slate-500 font-mono">Código: {proposta.numero}</p>
            )}

            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Revendedor (opcional)</Label>
              <Select value={revendedorId} onValueChange={setRevendedorId}>
                <SelectTrigger className="bg-slate-900 border-slate-700 text-xs text-white h-8">
                  <SelectValue placeholder="Perferro (venda interna)" />
                </SelectTrigger>
                <SelectContent>
                  {revendedores.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-slate-500">
                {revendedorId
                  ? `Sai com a logo de ${revSelecionado?.nome || 'revendedor'} e a da Perferro.`
                  : 'Venda direta da Perferro: sai só com a logo da Perferro.'}
              </p>
            </div>

            {revendedorId && !revSelecionado?.logo && (
              <div className="text-[10px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1.5 flex items-start gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                Este revendedor não tem logo cadastrada — o orçamento sairá só com a Perferro.
              </div>
            )}
          </Card>

          {/*
            CONTATO DESTE ORÇAMENTO (dono, 15/12/2026).

            "Na criação de orçamento, coloque um campo para inserir o contato
            daquele orçamento, com nome e número de telefone/celular. Essa
            informação deve aparecer no orçamento, se não for preenchido, não
            deve mostrar nada disso no orçamento."

            Card próprio, ANTES do Atendimento: aqui se anota com quem DO
            CLIENTE se falou (o gerente da loja, o zelador), não quem vende pela
            Perferro. Campos livres e opcionais, sem máscara — o vendedor cola o
            número do jeito que está no WhatsApp. Vazios = o PDF não monta bloco
            de contato nenhum.
          */}
          <Card className="bg-[#121926] border-slate-800 p-3 space-y-2">
            <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-slate-500" />
              Contato do cliente
              <span className="text-[9px] text-slate-500 font-normal">· opcional</span>
            </h2>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Nome de quem atende</Label>
              <Input
                value={contatoNome}
                onChange={(e) => setContatoNome(e.target.value)}
                placeholder="Ex.: João, gerente da loja"
                maxLength={120}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Telefone / celular</Label>
              <Input
                value={contatoTelefone}
                onChange={(e) => setContatoTelefone(e.target.value)}
                placeholder="Ex.: (11) 91234-5678"
                inputMode="tel"
                maxLength={40}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <p className="text-[10px] text-slate-500">
              Em branco, o orçamento sai sem esta informação.
            </p>
          </Card>

          <Card className="bg-[#121926] border-slate-800 p-3 space-y-2">
            <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-slate-500" />
              Atendimento
            </h2>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">
                Representante
                {vendedorEscolhido && (
                  <span className="ml-1 text-[#81C64D] normal-case font-normal">· do cadastro</span>
                )}
              </Label>

              {/*
                BUSCA NO CADASTRO — pedido do dono em 27/11/2026: "na aba para
                escrever o nome do representante, precisa ser um campo de busca
                dos vendedores cadastrados, e assim preencher os dados
                automaticamente conforme cadastro".

                Mostro o nome como BOTÃO (não input) porque a fonte da verdade é
                o cadastro: se a pessoa puder digitar solto, volta o problema de
                antes (nome fora do cadastro, sem telefone). A opção "digitar
                manualmente" fica embaixo, para o caso de alguém de fora.
              */}
              {!mostrarBusca ? (
                <button
                  type="button"
                  onClick={() => setMostrarBusca(true)}
                  className="w-full flex items-center justify-between gap-2 bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-md px-2 h-8 text-xs text-left"
                >
                  <span className={repNome ? 'text-white truncate' : 'text-slate-500'}>
                    {repNome || 'Buscar vendedor...'}
                  </span>
                  <Search className="w-3 h-3 text-slate-500 shrink-0" />
                </button>
              ) : (
                <div className="space-y-1">
                  <Input
                    autoFocus
                    value={buscaVendedor}
                    onChange={(e) => setBuscaVendedor(e.target.value)}
                    placeholder="Digite o nome..."
                    className="bg-slate-900 border-slate-700 text-xs text-white h-8"
                  />
                  <div className="max-h-32 overflow-y-auto rounded-md border border-slate-700 bg-slate-950">
                    {vendedores
                      .filter((v) =>
                        buscaVendedor.trim()
                          ? (v.name || '')
                              .toLowerCase()
                              .includes(buscaVendedor.trim().toLowerCase())
                          : true,
                      )
                      .map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            // Preenche os três campos a partir do cadastro.
                            setRepNome(v.name || '')
                            setRepTelefone(v.phone || '')
                            setRepEmail(v.email || '')
                            setVendedorEscolhido(v.id)
                            setMostrarBusca(false)
                            setBuscaVendedor('')
                          }}
                          className={`w-full text-left px-2 py-1.5 text-xs hover:bg-slate-800 border-b border-slate-800 last:border-0 ${
                            v.id === vendedorEscolhido ? 'text-[#81C64D]' : 'text-slate-200'
                          }`}
                        >
                          <span className="block truncate">{v.name}</span>
                          {v.role && (
                            <span className="block text-[10px] text-slate-500">
                              {v.role === 'admin' ? 'Administrador' : 'Vendedor'}
                            </span>
                          )}
                        </button>
                      ))}
                    {vendedores.length === 0 && (
                      <div className="px-2 py-2 text-[10px] text-slate-500">
                        Nenhum vendedor cadastrado.
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMostrarBusca(false)
                        setBuscaVendedor('')
                      }}
                      className="text-[10px] text-slate-400 hover:text-slate-200"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        // Permite digitar alguém fora do cadastro (ex.: parceiro).
                        setVendedorEscolhido('')
                        setMostrarBusca(false)
                        setBuscaVendedor('')
                      }}
                      className="text-[10px] text-slate-400 hover:text-slate-200"
                    >
                      Digitar manualmente
                    </button>
                  </div>
                </div>
              )}

              {/* Modo manual: só aparece quando ninguém do cadastro foi escolhido. */}
              {!mostrarBusca && !vendedorEscolhido && (
                <Input
                  value={repNome}
                  onChange={(e) => setRepNome(e.target.value)}
                  placeholder="Quem atende o cliente"
                  className="bg-slate-900 border-slate-700 text-xs text-white h-8"
                />
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Telefone</Label>
              <Input
                value={repTelefone}
                onChange={(e) => setRepTelefone(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">E-mail</Label>
              <Input
                value={repEmail}
                onChange={(e) => setRepEmail(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-slate-400">Válido até</Label>
              <Input
                type="date"
                value={validade}
                onChange={(e) => setValidade(e.target.value)}
                className="bg-slate-900 border-slate-700 text-xs text-white h-8"
              />
            </div>
          </Card>

          <Card className="bg-[#121926] border-slate-800 p-3 space-y-1.5">
            <h2 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5 text-slate-500" />
              Anexos
            </h2>
            <p className="text-[10px] text-slate-500">
              Planta, memorial, simulação ou qualquer arquivo do projeto. As fotos dos equipamentos
              já entram sozinhas, vindas do cadastro do modelo.
            </p>
            {proposta ? (
              <div className="space-y-1.5">
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => enviarAnexos(e.target.files)}
                  disabled={enviandoAnexo}
                  className="block w-full text-[10px] text-slate-400 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[10px] file:font-semibold file:bg-[#81C64D] file:text-[#121926] hover:file:bg-[#72b442]"
                />
                {enviandoAnexo && (
                  <p className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Enviando...
                  </p>
                )}
                {anexosAtuais.length > 0 && (
                  <div className="space-y-0.5">
                    {anexosAtuais.map((a) => (
                      <div
                        key={a.nome}
                        className="text-[10px] text-slate-300 flex items-center gap-1 truncate"
                      >
                        <Paperclip className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                        {a.nome}
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[9px] text-slate-500">
                  JPG, PNG, WebP ou PDF. Cada arquivo até 20 MB. Entram como página no PDF.
                </p>
              </div>
            ) : (
              <p className="text-[10px] text-amber-300">
                Salve o orçamento primeiro para poder anexar arquivos.
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
