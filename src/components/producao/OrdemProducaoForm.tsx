import { useEffect, useState } from 'react'
import { producaoService, type OrdemProducao } from '@/services/producao'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Loader2, X, Info } from 'lucide-react'
import { toast } from 'sonner'

/**
 * Formulário de Ordem de Produção — criar e editar.
 *
 * PEDIDO DO DONO: "Na aba de Produção, quero também ter a possibilidade de
 * criar, editar ou apagar ordens de produção".
 *
 * O QUE A TELA NÃO DECIDE
 * A data de início e o fim não são digitados por padrão. O servidor os calcula:
 * o início é o primeiro dia útil depois do fim da última OP da fila, e o fim é
 * `dias` dias úteis depois. Isso existe porque duas pessoas criando OP ao mesmo
 * tempo marcariam o mesmo período — e a fila deixaria de ser fila.
 *
 * Quem quiser furar a fila (uma peça simples, por exemplo) preenche os dias; e
 * o campo de início fica disponível em "ajustar datas".
 *
 * DIAS: o padrão da Perferro é 4 dias para cada equipamento. O campo já vem
 * preenchido com `quantidade × 4` e pode ser trocado — mas o número fica
 * visível, para ninguém achar que a fábrica faz em 1 dia.
 */
export function OrdemProducaoForm({
  aberto,
  ordem,
  onFechar,
  onSalvo,
}: {
  aberto: boolean
  ordem: OrdemProducao | null
  onFechar: () => void
  onSalvo: () => void
}) {
  const editando = !!ordem
  const [modelo, setModelo] = useState('')
  const [descricao, setDescricao] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [responsavel, setResponsavel] = useState('')
  const [qtd, setQtd] = useState('1')
  const [dias, setDias] = useState('') // vazio = calcula (qtd × 4)
  const [ajustarDatas, setAjustarDatas] = useState(false)
  const [prevInicio, setPrevInicio] = useState('')
  const [prevFim, setPrevFim] = useState('')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    if (!aberto) return
    if (ordem) {
      setModelo(ordem.modelo || '')
      setDescricao(ordem.modelo_descricao || ordem.situacao || '')
      setObservacoes(ordem.observacoes || '')
      setResponsavel(ordem.responsavel || '')
      setQtd(String(ordem.qtd_itens || 1))
      setDias(ordem.dias ? String(ordem.dias) : '')
      setPrevInicio(ordem.prev_inicio || '')
      setPrevFim(ordem.prev_fim || '')
      setAjustarDatas(true)
    } else {
      setModelo('')
      setDescricao('')
      setObservacoes('')
      setResponsavel('')
      setQtd('1')
      setDias('')
      setPrevInicio('')
      setPrevFim('')
      setAjustarDatas(false)
    }
  }, [aberto, ordem])

  const qtdNum = Math.max(1, Math.floor(Number(qtd) || 1))
  const diasCalculados = dias.trim() ? Math.max(1, Math.floor(Number(dias) || 1)) : qtdNum * 4

  if (!aberto) return null

  const salvar = async () => {
    if (!modelo.trim() && !descricao.trim()) {
      toast.error('Informe o modelo ou a descrição do que será produzido.')
      return
    }
    try {
      setSalvando(true)
      if (editando && ordem) {
        await producaoService.editar(ordem.id, {
          modelo: modelo.trim(),
          descricao: descricao.trim(),
          observacoes: observacoes.trim(),
          responsavel: responsavel.trim(),
          qtd: qtdNum,
          dias: diasCalculados,
          ...(ajustarDatas && prevInicio ? { prev_inicio: prevInicio } : {}),
          ...(ajustarDatas && prevFim ? { prev_fim: prevFim } : {}),
        })
        toast.success(`Ordem ${ordem.numero_label} salva.`)
      } else {
        const r = await producaoService.criar({
          modelo: modelo.trim(),
          descricao: descricao.trim(),
          observacoes: observacoes.trim(),
          responsavel: responsavel.trim(),
          qtd: qtdNum,
          dias: diasCalculados,
          ...(ajustarDatas && prevInicio ? { prev_inicio: prevInicio } : {}),
        })
        toast.success(
          `Ordem ${r.ordem.numero} criada: ${r.ordem.prev_inicio} a ${r.ordem.prev_fim}.`,
        )
      }
      onSalvo()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar a ordem.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onFechar()
      }}
    >
      <div className="w-full sm:max-w-lg bg-[#121926] border border-slate-700 rounded-t-2xl sm:rounded-xl max-h-[92dvh] overflow-y-auto">
        <div className="sticky top-0 bg-[#121926] border-b border-slate-700 px-4 py-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">
            {editando ? `Editar ${ordem?.numero_label}` : 'Nova ordem de produção'}
          </h2>
          <button
            type="button"
            onClick={onFechar}
            className="text-slate-400 hover:text-white min-h-[36px] min-w-[36px] flex items-center justify-center"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <label className="block">
            <span className="block text-[11px] font-semibold text-slate-300 mb-1">
              Modelo / produto
            </span>
            <Input
              value={modelo}
              onChange={(e) => setModelo(e.target.value)}
              placeholder="Ex.: CLIMATIZADOR EVAPORATIVO CP1500"
              className="bg-[#1b2537] border-[#3f5677] text-slate-100 text-sm h-10"
            />
          </label>

          <label className="block">
            <span className="block text-[11px] font-semibold text-slate-300 mb-1">
              Descrição do que será feito
            </span>
            <textarea
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              rows={2}
              placeholder="Ex.: caixa em fibra com duto ao lado"
              className="w-full rounded-md bg-[#1b2537] border border-[#3f5677] text-slate-100 text-sm px-3 py-2 resize-y"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-[11px] font-semibold text-slate-300 mb-1">
                Quantidade
              </span>
              <Input
                type="number"
                min={1}
                value={qtd}
                onChange={(e) => setQtd(e.target.value)}
                className="bg-[#1b2537] border-[#3f5677] text-slate-100 text-sm h-10"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] font-semibold text-slate-300 mb-1">
                Dias de fabricação
              </span>
              <Input
                type="number"
                min={1}
                value={dias}
                onChange={(e) => setDias(e.target.value)}
                placeholder={String(qtdNum * 4)}
                className="bg-[#1b2537] border-[#3f5677] text-slate-100 text-sm h-10"
              />
            </label>
          </div>

          <p className="flex items-start gap-1.5 text-[11px] text-slate-400 bg-slate-800/50 border border-slate-700 rounded px-2 py-1.5">
            <Info className="w-3 h-3 mt-0.5 shrink-0" />
            <span>
              {qtdNum} equipamento(s) × 4 dias ={' '}
              <strong className="text-slate-200">{diasCalculados} dias úteis</strong> (sábado e
              domingo não contam). A ordem entra no{' '}
              <strong className="text-slate-200">fim da fila</strong> de produção.
            </span>
          </p>

          <label className="block">
            <span className="block text-[11px] font-semibold text-slate-300 mb-1">
              Responsável (opcional)
            </span>
            <Input
              value={responsavel}
              onChange={(e) => setResponsavel(e.target.value)}
              placeholder="Quem está com essa ordem"
              className="bg-[#1b2537] border-[#3f5677] text-slate-100 text-sm h-10"
            />
          </label>

          <label className="block">
            <span className="block text-[11px] font-semibold text-slate-300 mb-1">Observações</span>
            <textarea
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              rows={2}
              placeholder="Detalhe que a fábrica precisa saber"
              className="w-full rounded-md bg-[#1b2537] border border-[#3f5677] text-slate-100 text-sm px-3 py-2 resize-y"
            />
          </label>

          <button
            type="button"
            onClick={() => setAjustarDatas((v) => !v)}
            className="text-[11px] text-slate-400 hover:text-white"
          >
            {ajustarDatas ? 'usar a fila automática' : 'ajustar datas manualmente'}
          </button>

          {ajustarDatas && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Início previsto
                </span>
                <Input
                  type="date"
                  value={prevInicio}
                  onChange={(e) => setPrevInicio(e.target.value)}
                  className="bg-[#1b2537] border-[#3f5677] text-slate-100 text-sm h-10"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Fim previsto
                </span>
                <Input
                  type="date"
                  value={prevFim}
                  onChange={(e) => setPrevFim(e.target.value)}
                  className="bg-[#1b2537] border-[#3f5677] text-slate-100 text-sm h-10"
                />
              </label>
            </div>
          )}
        </div>

        <div className="sticky bottom-0 bg-[#121926] border-t border-slate-700 px-4 py-3 flex gap-2">
          <Button
            variant="outline"
            onClick={onFechar}
            className="flex-1 border-slate-600 bg-slate-800 text-slate-100"
          >
            Cancelar
          </Button>
          <Button
            onClick={() => void salvar()}
            disabled={salvando}
            className="flex-1 bg-[#81C64D] text-[#121926] hover:bg-[#8fd65c] font-semibold"
          >
            {salvando ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
            {editando ? 'Salvar' : 'Criar ordem'}
          </Button>
        </div>
      </div>
    </div>
  )
}
