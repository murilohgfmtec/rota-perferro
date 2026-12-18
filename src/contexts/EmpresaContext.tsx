import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * EMPRESA ATIVA — qual estabelecimento o usuário está operando agora.
 *
 * CONTEXTO (dono, 17/12/2026): "Existe a GF CLIMATIZACAO matriz no Parana e
 * filial em Mato Grosso. Alguns pedidos de servicos e de produtos sao feitos no
 * CNPJ da GF e nao da perferro. Quero que no rota de uma maneira facil, escolher
 * de quem sera esse pedido ou OS."
 *
 * ---------------------------------------------------------------------------
 * POR QUE UM CONTEXTO, E NAO UM CAMPO EM CADA FORMULARIO
 *
 * Se a empresa fosse um campo dentro do formulario de OS, de orcamento e de
 * pedido, o usuario esqueceria de trocar em algum deles — e pedido no CNPJ
 * errado e problema fiscal, nao bug de tela. Com a empresa no contexto:
 *   - ela vale para a sessao inteira, entao "troquei uma vez" vale em tudo;
 *   - qualquer tela pergunta "qual e a ativa?" e obtem a mesma resposta;
 *   - fica impossivel criar um registro novo sem empresa, porque o valor
 *     sempre existe.
 * ---------------------------------------------------------------------------
 *
 * POR QUE O PADRAO E A PRIMEIRA DA LISTA (Perferro), e nao vazio:
 * o dono decidiu "deixar tudo na perferro" e a Perferro e a operacao principal.
 * Comecar vazio obrigaria a escolher em toda abertura de tela — e quando o
 * usuario esta com pressa ele escolhe a primeira da lista de qualquer jeito.
 * Melhor comecar no certo e trocar quando for o caso.
 *
 * POR QUE FICA NO localStorage: muda de tela e nao pode voltar para a Perferro
 * no meio do atendimento. Mas guardo o ID, e confiro contra a lista que veio do
 * servidor: se a empresa guardada nao existir mais (ou estiver desativada), cai
 * para a primeira em vez de abrir a tela com uma empresa fantasma.
 */

export type Empresa = {
  id: string
  razao_social?: string
  nome_fantasia?: string
  apelido?: string
  cnpj?: string
  cidade?: string
  uf?: string
  cor?: string
  ordem?: number
  ativa?: boolean
  tecnico_padrao_id?: string
}

const CHAVE = 'rota.empresa_ativa'

type Contexto = {
  empresas: Empresa[]
  empresa: Empresa | null
  empresaId: string
  /** Nome curto para o botao: "Perferro", "GF Matriz (PR)". */
  rotulo: string
  /** "Perferro · 22.159.872/0001-30" — é o que o usuário precisa ver para não confundir. */
  descricao: string
  carregando: boolean
  trocar: (id: string) => void
  recarregar: () => Promise<void>
}

const EmpresaContext = createContext<Contexto | undefined>(undefined)

/**
 * COR POR EMPRESA — reconhecimento em um segundo, sem ler.
 *
 * As tres tem o mesmo nome fantasia ("CLIMATIZADORES PERFERRO" e o que esta no
 * cartao CNPJ das duas GF). Entao a cor e o CNPJ sao o que distingue de fato:
 * cor para o olho, CNPJ para o papel.
 *
 * Guardo o NOME do tom no banco (verde/azul/ambar), e nao hexadecimal, para o
 * dono poder trocar pela tela sem depender de codigo.
 */
const CORES: Record<string, { bg: string; texto: string; borda: string; ponto: string }> = {
  verde: {
    bg: 'bg-emerald-500/15',
    texto: 'text-emerald-300',
    borda: 'border-emerald-500/40',
    ponto: 'bg-emerald-400',
  },
  azul: {
    bg: 'bg-sky-500/15',
    texto: 'text-sky-300',
    borda: 'border-sky-500/40',
    ponto: 'bg-sky-400',
  },
  ambar: {
    bg: 'bg-amber-500/15',
    texto: 'text-amber-300',
    borda: 'border-amber-500/40',
    ponto: 'bg-amber-400',
  },
  violeta: {
    bg: 'bg-violet-500/15',
    texto: 'text-violet-300',
    borda: 'border-violet-500/40',
    ponto: 'bg-violet-400',
  },
}

export function corDaEmpresa(cor?: string) {
  return CORES[String(cor || '').toLowerCase()] || CORES.verde
}

/** "22.159.872/0001-30" já formatado no banco; devolve como está ou formatado. */
function formatarCnpj(cnpj?: string) {
  const d = String(cnpj || '').replace(/[^0-9]/g, '')
  if (d.length !== 14) return String(cnpj || '')
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
}

/**
 * QUAIS EMPRESAS ESTE USUÁRIO PODE USAR (dono, 18/12/2026).
 *
 * O dono pediu: "Todos os usuários cadastrados usam as três empresas, porém
 * coloque nas configurações do administrador a opção dele prender um usuário em
 * uma, duas ou nas três empresas, parecido como o seletor de permissões."
 *
 * AS TRÊS REGRAS, em ordem de prioridade:
 *  1. ADMIN nunca é limitado. Nem pelo campo, nem por engano de cadastro. Um
 *     administrador preso numa empresa não conseguiria consertar o cadastro dos
 *     outros — e o dono ficaria trancado fora da própria configuração.
 *  2. Lista VAZIA significa TODAS. É o estado de todo usuário que já existia, e
 *     é o que mantém o comportamento atual até alguém decidir limitar. Se vazio
 *     significasse "nenhuma", todo mundo perderia acesso no minuto em que a
 *     tela passasse a respeitar o campo.
 *  3. A lista menciona ids que não existem mais (empresa apagada): ignoro o id
 *     órfão em vez de deixar a lista vazia. O contrário trancaria o usuário
 *     fora do sistema por causa de um registro que sumiu.
 *
 * ⚠ ISTO É A TELA, NÃO A TRAVA. Quem protege de verdade é a regra do servidor
 * (migration 0122 + as regras de coleção). Este filtro existe para o seletor
 * não oferecer o que o usuário não pode usar — se ele divergir do servidor, o
 * servidor ganha.
 */
function empresasDoUsuario(todas: Empresa[]): Empresa[] {
  let eu: { role?: string; empresas?: string[] } | null = null
  try {
    eu = (pb.authStore.record as unknown as { role?: string; empresas?: string[] }) || null
  } catch {
    eu = null
  }

  // 1) admin (ou ainda sem papel carregado) vê todas
  if (!eu || eu.role === 'admin' || !eu.role) return todas

  const permitidas = Array.isArray(eu.empresas) ? eu.empresas.filter(Boolean) : []

  // 2) sem restrição gravada = todas
  if (permitidas.length === 0) return todas

  const filtradas = todas.filter((e) => permitidas.includes(e.id))

  // 3) nenhuma das permitidas existe mais: não trancar o usuário fora
  return filtradas.length > 0 ? filtradas : todas
}

export function EmpresaProvider({ children }: { children: ReactNode }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [empresaId, setEmpresaId] = useState<string>(() => {
    try {
      return localStorage.getItem(CHAVE) || ''
    } catch {
      return ''
    }
  })
  const [carregando, setCarregando] = useState(true)

  const carregar = async () => {
    try {
      // `sort=ordem` deixa a Perferro em primeiro: é a operação principal e a
      // que o usuário espera ver selecionada.
      const lista = await pb.collection('empresa').getFullList<Empresa>({
        sort: 'ordem',
        requestKey: null,
      })
      const ativas = empresasDoUsuario(lista.filter((e) => e.ativa !== false))
      setEmpresas(ativas)
      /**
       * A empresa guardada só vale se ainda existir E estiver na lista deste
       * usuário. Sem a segunda condição, um usuário recém-limitado abriria o
       * app preso numa empresa que ele não pode mais usar.
       */
      setEmpresaId((atual) => {
        if (atual && ativas.some((e) => e.id === atual)) return atual
        const primeira = ativas.length ? ativas[0].id : ''
        // Corrige o localStorage para não guardar uma empresa que ele perdeu.
        try {
          if (primeira) localStorage.setItem(CHAVE, primeira)
        } catch {
          /* modo privado: a correção vale só nesta sessão */
        }
        return primeira
      })
    } catch {
      setEmpresas([])
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    void carregar()
  }, [])

  const empresa = useMemo(() => {
    if (!empresaId) return empresas[0] || null
    return empresas.find((e) => e.id === empresaId) || empresas[0] || null
  }, [empresaId, empresas])

  const trocar = (id: string) => {
    // Só aceita empresa da lista DESTE usuário. A trava real é do servidor;
    // esta linha evita gravar no localStorage algo que ele não pode usar.
    if (!empresas.some((e) => e.id === id)) return
    setEmpresaId(id)
    try {
      localStorage.setItem(CHAVE, id)
    } catch {
      // Sem localStorage (modo privado): a troca vale só nesta sessão. Melhor
      // que quebrar a tela.
    }
  }

  const rotulo = empresa?.apelido || empresa?.nome_fantasia || 'Empresa'
  const descricao = empresa ? `${rotulo} · ${formatarCnpj(empresa.cnpj)}` : 'Carregando empresa…'

  return (
    <EmpresaContext.Provider
      value={{
        empresas,
        empresa,
        empresaId: empresa?.id || '',
        rotulo,
        descricao,
        carregando,
        trocar,
        recarregar: carregar,
      }}
    >
      {children}
    </EmpresaContext.Provider>
  )
}

export function useEmpresa() {
  const ctx = useContext(EmpresaContext)
  if (!ctx) throw new Error('useEmpresa precisa estar dentro de <EmpresaProvider>')
  return ctx
}

/**
 * Atalho para telas que gravam registro: devolve o id da empresa ativa pronto
 * para o campo `empresa_id`. Toda criação nova deve usar isto, para não nascer
 * registro sem empresa.
 */
export function useEmpresaId() {
  const { empresaId } = useEmpresa()
  return empresaId
}
