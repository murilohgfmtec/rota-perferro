import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { comPrazo } from '@/lib/prazoRequisicao'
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
 *
 * ---------------------------------------------------------------------------
 * A LISTA VEM DA ROTA, NÃO DA COLEÇÃO (18/12/2026)
 *
 * O dono pediu: "prender um usuário em uma, duas ou nas três empresas, parecido
 * com o seletor de permissões".
 *
 * Eu tentei primeiro aplicar essa restrição na REGRA DA COLEÇÃO `empresa`. Não
 * funcionou, e o defeito foi medido: a coleção passou a responder **400** para
 * técnico e vendedor — o que derrubaria o seletor de todo mundo que não é
 * admin. Duas sintaxes falharam (`empresas = ""` e `empresas:len = 0`), e a
 * migration 0125 desfez aquilo.
 *
 * O caminho que funciona: `GET /backend/v1/empresa/minhas` devolve exatamente
 * as empresas que ESTA pessoa pode operar. A regra mora no servidor (não é
 * filtro de tela), e a coleção `empresa` segue legível porque guarda o dado
 * fiscal da emitente — que o orçamento precisa para qualquer empresa que
 * apareça no documento.
 *
 * FALLBACK: se a rota falhar (versão antiga, rede), cai para a coleção e filtra
 * pelo campo `empresas` do usuário logado. Nunca fica sem lista.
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
  /** true quando o administrador prendeu este usuário em 1 ou 2 empresas. */
  restrito: boolean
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

const baseUrl = import.meta.env.VITE_POCKETBASE_URL || ''

/**
 * FALLBACK pelo campo do próprio usuário — usado só se a rota não responder.
 *
 * AS TRÊS REGRAS, em ordem de prioridade (as mesmas do servidor):
 *  1. ADMIN nunca é limitado. Um administrador preso numa empresa não
 *     conseguiria consertar o cadastro dos outros.
 *  2. Lista VAZIA significa TODAS. É o estado de todo usuário que já existia;
 *     se vazio fosse "nenhuma", todos perderiam acesso de uma vez.
 *  3. Id órfão (empresa apagada) não tranca: ignoro o id em vez de deixar a
 *     lista vazia e o usuário sem empresa nenhuma.
 */
function filtrarPeloUsuario(todas: Empresa[]): Empresa[] {
  let eu: { role?: string; empresas?: string[] } | null = null
  try {
    eu = (pb.authStore.record as unknown as { role?: string; empresas?: string[] }) || null
  } catch {
    eu = null
  }
  if (!eu || eu.role === 'admin' || !eu.role) return todas

  const permitidas = Array.isArray(eu.empresas) ? eu.empresas.filter(Boolean) : []
  if (permitidas.length === 0) return todas

  const filtradas = todas.filter((e) => permitidas.includes(e.id))
  return filtradas.length > 0 ? filtradas : todas
}

export function EmpresaProvider({ children }: { children: ReactNode }) {
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [restrito, setRestrito] = useState(false)
  const [empresaId, setEmpresaId] = useState<string>(() => {
    try {
      return localStorage.getItem(CHAVE) || ''
    } catch {
      return ''
    }
  })
  const [carregando, setCarregando] = useState(true)

  const carregar = async () => {
    let lista: Empresa[] = []
    let ehRestrito = false

    // 1) caminho normal: a rota que sabe a regra
    try {
      const corpo = await comPrazo(async (signal) => {
        const res = await fetch(`${baseUrl}/backend/v1/empresa/minhas`, {
          headers: { Authorization: pb.authStore.token },
          signal,
        })
        return res.ok ? (res.json() as Promise<{ itens?: Empresa[]; restrito?: boolean }>) : null
      })
      if (corpo) {
        lista = Array.isArray(corpo.itens) ? corpo.itens : []
        ehRestrito = Boolean(corpo.restrito)
      }
    } catch {
      /* sem rede ou rota indisponível: cai no fallback abaixo */
    }

    // 2) fallback: coleção + campo do usuário
    if (lista.length === 0) {
      try {
        const todas = await pb.collection('empresa').getFullList<Empresa>({
          sort: 'ordem',
          requestKey: null,
        })
        lista = filtrarPeloUsuario(todas.filter((e) => e.ativa !== false))
        const eu = pb.authStore.record as unknown as { role?: string; empresas?: string[] }
        ehRestrito = Boolean(
          eu && eu.role !== 'admin' && Array.isArray(eu.empresas) && eu.empresas.length > 0,
        )
      } catch {
        lista = []
      }
    }

    setEmpresas(lista)
    setRestrito(ehRestrito)

    /**
     * A empresa guardada só vale se estiver na lista DESTE usuário. Sem essa
     * segunda condição, um usuário recém-limitado abriria o app preso numa
     * empresa que não pode mais usar.
     */
    setEmpresaId((atual) => {
      if (atual && lista.some((e) => e.id === atual)) return atual
      const primeira = lista.length ? lista[0].id : ''
      try {
        if (primeira) localStorage.setItem(CHAVE, primeira)
      } catch {
        /* modo privado: a correção vale só nesta sessão */
      }
      return primeira
    })

    setCarregando(false)
  }

  useEffect(() => {
    void carregar()

    /**
     * A LISTA PRECISA NASCER DEPOIS DA SESSÃO (19/12/2026).
     *
     * DEFEITO MEDIDO NA TELA: o provider monta ANTES do login acontecer. No
     * primeiro acesso, `fetch /empresa/minhas` saía SEM token, a coleção
     * `empresa` respondia vazia e o seletor ficava em "Empresa ativa: nenhuma",
     * travado (`disabled=true`). O rótulo só virava "Empresa ativa: Perferro"
     * depois de RECARREGAR a página (F5), quando a sessão já existia.
     *
     * POR QUE ISSO É GRAVE, E NÃO SÓ FEIO: nesse estado a empresa ativa é
     * vazia, então `beforeSend` não tem o que carimbar e QUALQUER cadastro
     * feito nessa janela nasce sem `empresa_id` — o registro órfão que some das
     * listas filtradas (R-03), o mesmo defeito de 14/12.
     *
     * A correção é recarregar a lista a cada mudança de sessão: no login, no
     * logout e na troca de usuário.
     */
    const parar = pb.authStore.onChange(() => {
      void carregar()
    })
    return () => parar()
  }, [])

  const empresa = useMemo(() => {
    if (!empresaId) return empresas[0] || null
    return empresas.find((e) => e.id === empresaId) || empresas[0] || null
  }, [empresaId, empresas])

  const trocar = (id: string) => {
    // Só aceita empresa da lista DESTE usuário.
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
        restrito,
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
