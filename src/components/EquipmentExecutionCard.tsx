import React, { useState } from 'react'
import type { Equipment, StockItem, UsedItem, ServiceReport, ChecklistItem } from '@/types/database'
import type { ProcessedImage } from '@/lib/imageCompressor'
import { serviceReportsService } from '@/services/serviceReports'
import { SeletorPecaEstoque, SeletorMaoDeObra } from '@/components/SeletorPecaEstoque'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Wrench,
  PackageCheck,
  Plus,
  Trash2,
  Camera,
  Loader2,
  ZoomIn,
  Image as ImageIcon,
  CheckCircle2,
  ClipboardList,
  AlertCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { equipmentKindNoun } from '@/lib/labels'

interface EquipmentExecutionCardProps {
  equipment: Equipment
  index: number
  totalEquipments: number
  techStock: StockItem[]
  itemsUsed: UsedItem[]
  /** Serviços do catálogo (mão de obra) — sem estoque, sem quantidade. */
  servicosCatalogo?: { id: string; name: string; price?: number; unit?: string }[]
  onAddItem: (item: UsedItem) => void
  onRemoveItem: (index: number) => void
  onUpdateItemPrice?: (index: number, newPrice: number) => void
  // Checklist e parecer específicos deste equipamento
  checklist?: ChecklistItem[]
  questionnaireName?: string
  onChangeChecklist?: (items: ChecklistItem[]) => void
  technicalNotes?: string
  onChangeNotes?: (notes: string) => void
  // Fotos associadas a este equipamento
  existingPhotos: string[] // arquivos salvos no PB pertencentes a este equipamento
  deletedPhotos: string[]
  newPhotos: ProcessedImage[] // novas imagens atribuídas a este equipamento
  onSelectPhotos: (e: React.ChangeEvent<HTMLInputElement>, equipmentId: string) => void
  onRemoveExistingPhoto: (filename: string) => void
  onUndoRemoveExistingPhoto: (filename: string) => void
  onRemoveNewPhoto: (photoIndexInAll: number) => void
  allNewPhotos: ProcessedImage[]
  existingReport: ServiceReport | null
  onPreviewPhoto: (url: string) => void
  processingPhoto: boolean
  totalGlobalPhotos: number
  maxPhotos?: number
  disabled?: boolean
}

export function EquipmentExecutionCard({
  equipment,
  index,
  totalEquipments,
  techStock,
  itemsUsed,
  servicosCatalogo = [],
  onAddItem,
  onRemoveItem,
  onUpdateItemPrice,
  checklist = [],
  questionnaireName,
  onChangeChecklist,
  technicalNotes,
  onChangeNotes,
  existingPhotos,
  deletedPhotos,
  newPhotos,
  onSelectPhotos,
  onRemoveExistingPhoto,
  onUndoRemoveExistingPhoto,
  onRemoveNewPhoto,
  allNewPhotos,
  existingReport,
  onPreviewPhoto,
  processingPhoto,
  totalGlobalPhotos,
  maxPhotos = 10,
  disabled = false,
}: EquipmentExecutionCardProps) {
  const [selectedStockId, setSelectedStockId] = useState('')
  const [stockQuantityToAdd, setStockQuantityToAdd] = useState(1)
  const [customPriceToAdd, setCustomPriceToAdd] = useState<string>('')

  // Itens usados vinculados a este equipamento
  const equipItems = itemsUsed
    .map((it, idx) => ({ item: it, originalIndex: idx }))
    .filter(
      ({ item }) =>
        item.equipment_id === equipment.id || (!item.equipment_id && totalEquipments === 1),
    )

  /**
   * MÃO DE OBRA NO CARTÃO DO EQUIPAMENTO (02/12/2026).
   *
   * O dono pediu: "ao realizar a troca de alguma peça, o técnico também precisa
   * inserir o valor da mão de obra dessa troca". A troca acontece NO aparelho,
   * então a mão de obra precisa entrar vinculada a ele — senão o PDF mostra a
   * peça no climatizador X e a mão de obra solta, sem dono.
   *
   * `quantity: 1` porque serviço não tem quantidade; `deductedFromStock: false`
   * porque serviço não baixa estoque.
   */
  const handleAddMaoDeObra = (servico: { id: string; name: string; price?: number }) => {
    const novo: UsedItem = {
      catalogItemId: servico.id,
      name: servico.name,
      quantity: 1,
      unit: 'serviço',
      price: servico.price || 0,
      deductedFromStock: false,
      equipment_id: equipment.id,
      equipment_name: equipment.name,
      equipment_code: equipment.code,
    }
    onAddItem(novo)
    toast.success(`${servico.name} vinculado ao equipamento ${equipment.code || equipment.name}.`)
  }

  const handleAddStock = () => {
    if (!selectedStockId || disabled) return
    const stockRec = techStock.find((s) => s.id === selectedStockId)
    if (!stockRec || !stockRec.expand?.catalog_item_id) return

    const catalogItem = stockRec.expand.catalog_item_id

    if (stockQuantityToAdd > (stockRec.quantity || 0)) {
      toast.warning(
        `Atenção: Estoque atual do técnico é de apenas ${stockRec.quantity} ${catalogItem.unit || 'un'}.`,
      )
    }

    const basePrice = catalogItem.price || 0
    const resolvedPrice =
      customPriceToAdd !== '' ? Math.max(0, parseFloat(customPriceToAdd) || 0) : basePrice

    const newItem: UsedItem = {
      catalogItemId: catalogItem.id,
      name: catalogItem.name,
      quantity: stockQuantityToAdd,
      unit: catalogItem.unit || 'un',
      price: resolvedPrice,
      deductedFromStock: true,
      equipment_id: equipment.id,
      equipment_name: equipment.name,
      equipment_code: equipment.code,
    }

    onAddItem(newItem)
    setSelectedStockId('')
    setStockQuantityToAdd(1)
    setCustomPriceToAdd('')
    toast.success(
      `${catalogItem.name} vinculado ao equipamento ${equipment.code || equipment.name}!`,
    )
  }

  const activeExistingPhotosCount = existingPhotos.filter((p) => !deletedPhotos.includes(p)).length
  const totalPhotosThisEquip = activeExistingPhotosCount + newPhotos.length

  // Substantivo do equipamento derivado do tipo cadastrado (Exaustor ou Climatizador).
  // Os Labels usam a classe "uppercase" do Tailwind, então o texto exibido sai em caixa alta.
  const eqNoun = equipmentKindNoun(equipment.type)

  return (
    <div className="bg-[#121926] border border-slate-800 rounded-2xl overflow-hidden shadow-sm">
      {/* Cabeçalho do Climatizador */}
      <div className="p-4 bg-slate-900/90 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3">
          <div className="flex items-center justify-center w-8 h-8 rounded-xl bg-[#81C64D]/15 text-[#81C64D] border border-[#81C64D]/30 shrink-0 font-bold text-xs">
            {index + 1}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-extrabold text-sm text-[#81C64D]">
                {equipment.code || 'S/N'}
              </span>
              <span className="text-slate-500">•</span>
              <span className="font-bold text-white text-sm">{equipment.name}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400 mt-0.5">
              {equipment.location_area && <span>📍 Local: {equipment.location_area}</span>}
              {equipment.type && <span>🔧 {equipment.type}</span>}
              {equipment.capacity_btu && <span>💨 Vazão: {equipment.capacity_btu} m³/h</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400 self-end sm:self-center">
          <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
            {equipItems.length} peça(s)
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
            {totalPhotosThisEquip} foto(s)
          </span>
        </div>
      </div>

      <div className="p-5 space-y-6">
        {/* Bloco 1: Questionário / Checklist específico deste equipamento */}
        {checklist && checklist.length > 0 && (
          <div className="space-y-3 p-4 rounded-xl bg-slate-950/70 border border-slate-800/90">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#81C64D]" />
                <span>Questionário técnico — {equipment.code || equipment.name}</span>
              </Label>
              {questionnaireName && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#314366] text-slate-200 font-semibold">
                  {questionnaireName}
                </span>
              )}
            </div>

            <div className="space-y-2.5">
              {checklist.map((item, qIdx) => (
                <div
                  key={qIdx}
                  className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-xs font-medium text-slate-200">
                      {qIdx + 1}. {item.question}
                      {item.required && <span className="text-rose-400 ml-1">*</span>}
                    </span>

                    {/* Resposta tipo CHECK (Conforme / Não conforme) */}
                    {(!item.type || item.type === 'check') && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            if (!onChangeChecklist) return
                            const next = [...checklist]
                            next[qIdx] = { ...item, isOk: true, answer: 'Conforme' }
                            onChangeChecklist(next)
                          }}
                          className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                            item.isOk === true
                              ? 'bg-emerald-500 text-slate-950 font-bold'
                              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Conforme
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            if (!onChangeChecklist) return
                            const next = [...checklist]
                            next[qIdx] = { ...item, isOk: false, answer: 'Irregular' }
                            onChangeChecklist(next)
                          }}
                          className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                            item.isOk === false
                              ? 'bg-rose-500 text-white font-bold'
                              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          Irregular
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Resposta tipo TEXT */}
                  {item.type === 'text' && (
                    <Input
                      disabled={disabled}
                      value={item.answer || ''}
                      onChange={(e) => {
                        if (!onChangeChecklist) return
                        const next = [...checklist]
                        next[qIdx] = { ...item, answer: e.target.value }
                        onChangeChecklist(next)
                      }}
                      placeholder="Descreva a situação encontrada neste aparelho..."
                      className="bg-slate-950 border-slate-700 text-xs text-white h-8"
                    />
                  )}

                  {/* Resposta tipo NUMBER */}
                  {item.type === 'number' && (
                    <Input
                      type="number"
                      disabled={disabled}
                      value={item.answer || ''}
                      onChange={(e) => {
                        if (!onChangeChecklist) return
                        const next = [...checklist]
                        next[qIdx] = { ...item, answer: e.target.value }
                        onChangeChecklist(next)
                      }}
                      placeholder="Ex: 220 (V), 18000 (m³/h), 4.5 (A)..."
                      className="bg-slate-950 border-slate-700 text-xs text-white h-8 font-mono"
                    />
                  )}

                  {/* Resposta tipo SINGLE (radio) */}
                  {item.type === 'single' && item.options && item.options.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {item.options.map((opt, optI) => (
                        <button
                          key={optI}
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            if (!onChangeChecklist) return
                            const next = [...checklist]
                            next[qIdx] = { ...item, answer: opt }
                            onChangeChecklist(next)
                          }}
                          className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                            item.answer === opt
                              ? 'bg-[#81C64D] text-[#121926] border-[#81C64D] font-bold'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Resposta tipo MULTIPLE (chips toggle) */}
                  {item.type === 'multiple' && item.options && item.options.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {item.options.map((opt, optI) => {
                        const currentArr = (item.answer || '')
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean)
                        const isSelected = currentArr.includes(opt)
                        return (
                          <button
                            key={optI}
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              if (!onChangeChecklist) return
                              const updated = isSelected
                                ? currentArr.filter((x) => x !== opt)
                                : [...currentArr, opt]
                              const next = [...checklist]
                              next[qIdx] = { ...item, answer: updated.join(', ') }
                              onChangeChecklist(next)
                            }}
                            className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                              isSelected
                                ? 'bg-[#81C64D] text-[#121926] border-[#81C64D] font-bold'
                                : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {/* Observação rápida para não-conforme */}
                  {item.isOk === false && (
                    <Input
                      disabled={disabled}
                      value={item.notes || ''}
                      onChange={(e) => {
                        if (!onChangeChecklist) return
                        const next = [...checklist]
                        next[qIdx] = { ...item, notes: e.target.value }
                        onChangeChecklist(next)
                      }}
                      placeholder="Descreva a não conformidade deste item..."
                      className="bg-slate-950 border-rose-900/60 text-xs text-rose-200 placeholder:text-rose-400/50 h-7"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Bloco 2: Parecer técnico específico deste climatizador */}
        {onChangeNotes && (
          <div className="space-y-1.5 p-4 rounded-xl bg-slate-950/70 border border-slate-800/90">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <Wrench className="w-4 h-4 text-[#81C64D]" />
              Parecer técnico e diagnóstico ({equipment.code || equipment.name})
            </Label>
            <p className="text-[11px] text-slate-400">
              Descreva detalhadamente o estado e os procedimentos executados exclusivamente neste{' '}
              {eqNoun.toLowerCase()}.
            </p>
            <Textarea
              rows={3}
              disabled={disabled}
              placeholder={
                eqNoun === 'Exaustor'
                  ? 'Ex: Higienização das pás e grade; verificação do motor, rolamentos e correias; teste de rotação e vazão; fixação e vedação revisadas.'
                  : 'Ex: Colmeia deste climatizador higienizada com desengraxante biodegradável; correia ajustada na tensão correta; purga regulada; teste de estanqueidade sem vazamentos.'
              }
              value={technicalNotes || ''}
              onChange={(e) => onChangeNotes(e.target.value)}
              className="bg-slate-900 border-slate-700 text-xs text-slate-200 resize-none mt-1"
            />
          </div>
        )}

        {/* Bloco A: Peças e Insumos vinculadas a este equipamento */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-[#81C64D]" />
              Peças aplicadas neste {eqNoun.toLowerCase()} ({equipment.code || equipment.name})
            </Label>
            <span className="text-[11px] text-slate-400">Baixa direta no estoque do técnico</span>
          </div>

          {/* MÃO DE OBRA deste aparelho — antes das peças (02/12/2026).
              A troca é no equipamento, então a mão de obra vai vinculada a ele. */}
          {!disabled && (
            <div className="bg-emerald-500/5 border border-emerald-600/30 rounded-xl p-3 space-y-2">
              <SeletorMaoDeObra
                servicos={servicosCatalogo}
                onAdicionar={handleAddMaoDeObra}
                desabilitado={disabled}
              />
            </div>
          )}

          {/* Seletor de peça do estoque do técnico */}
          {!disabled && (
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-end gap-3">
              <div className="flex-1 w-full space-y-1">
                {/* Mesma busca do relatório principal — as duas telas usam o
                    mesmo componente para não divergirem depois. */}
                <SeletorPecaEstoque
                  itens={techStock as any}
                  valor={selectedStockId}
                  rotulo="Item no Veículo do Técnico"
                  onEscolher={(id) => {
                    setSelectedStockId(id)
                    if (id) {
                      const itemFound = techStock.find((s) => s.id === id)
                      const defPrice = itemFound?.expand?.catalog_item_id?.price
                      setCustomPriceToAdd(defPrice !== undefined ? String(defPrice) : '0')
                    } else {
                      setCustomPriceToAdd('')
                    }
                  }}
                />
              </div>

              <div className="w-20 space-y-1">
                <Label className="text-[11px] text-slate-400">Qtd.</Label>
                <Input
                  type="number"
                  min="1"
                  value={stockQuantityToAdd}
                  onChange={(e) =>
                    setStockQuantityToAdd(Math.max(1, parseInt(e.target.value) || 1))
                  }
                  className="bg-slate-900 border-slate-700 text-xs text-white h-9"
                />
              </div>

              <div className="w-28 space-y-1">
                <Label className="text-[11px] text-slate-400">Valor Unit. (R$)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={customPriceToAdd}
                  placeholder="0,00"
                  onChange={(e) => setCustomPriceToAdd(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white h-9 font-mono"
                  title="Ajuste o valor unitário cobrado (aumento ou desconto)"
                />
              </div>

              <Button
                type="button"
                onClick={handleAddStock}
                disabled={!selectedStockId}
                className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] text-xs font-semibold h-9 shrink-0"
              >
                <Plus className="w-4 h-4 mr-1" />
                Vincular a este aparelho
              </Button>
            </div>
          )}

          {/* Lista de peças deste climatizador */}
          {equipItems.length === 0 ? (
            <div className="text-center py-4 text-slate-500 text-xs border border-dashed border-slate-800/80 rounded-xl">
              Nenhuma peça ou insumo associado a este equipamento.
            </div>
          ) : (
            <div className="space-y-2">
              {equipItems.map(({ item, originalIndex }) => (
                <div
                  key={originalIndex}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-xs"
                >
                  <div className="flex-1">
                    <div className="font-semibold text-white flex items-center gap-2">
                      <span>{item.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#81C64D]/15 text-[#81C64D] border border-[#81C64D]/30 font-mono">
                        {equipment.code || 'Equipamento'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {item.quantity} {item.unit || 'un'}
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-400">Unit.: R$</span>
                      {!disabled && onUpdateItemPrice ? (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={item.price ?? 0}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value)
                            onUpdateItemPrice(originalIndex, isNaN(val) ? 0 : Math.max(0, val))
                          }}
                          className="w-20 px-2 py-1 text-xs bg-slate-950 border border-slate-700 rounded text-white font-mono text-right focus:border-[#81C64D] focus:outline-none"
                          title="Alterar valor unitário cobrado no relatório (com desconto ou acréscimo)"
                        />
                      ) : (
                        <span className="font-mono text-slate-300">
                          {(item.price || 0).toFixed(2)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block sm:hidden">
                          Total item
                        </span>
                        <span className="font-bold text-[#81C64D] font-mono">
                          R$ {((item.price || 0) * item.quantity).toFixed(2)}
                        </span>
                      </div>
                      {!disabled && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => onRemoveItem(originalIndex)}
                          className="h-8 w-8 text-slate-400 hover:text-rose-400"
                          title="Remover peça deste equipamento"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bloco B: Fotos deste equipamento */}
        <div className="space-y-3 pt-2 border-t border-slate-800/70">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
              <Camera className="w-4 h-4 text-[#81C64D]" />
              Fotos deste {eqNoun.toLowerCase()} ({equipment.code || equipment.name})
            </Label>
            <span className="text-[11px] text-slate-400">
              {totalPhotosThisEquip} foto(s) deste aparelho ({totalGlobalPhotos}/{maxPhotos} no
              total da OS)
            </span>
          </div>

          {!disabled && (
            <div className="flex flex-wrap items-center gap-3">
              <label
                className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed text-xs cursor-pointer transition-colors ${
                  processingPhoto || totalGlobalPhotos >= maxPhotos
                    ? 'border-slate-800 bg-slate-900/50 text-slate-500 cursor-not-allowed'
                    : 'border-[#81C64D]/40 bg-[#81C64D]/10 hover:bg-[#81C64D]/20 text-[#81C64D]'
                }`}
              >
                {processingPhoto ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#81C64D]" />
                    <span>Otimizando imagem...</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span className="font-semibold">
                      Foto deste equipamento ({equipment.code || equipment.name})
                    </span>
                  </>
                )}
              </label>

              {/*
                DUAS ENTRADAS PARA A MESMA FOTO (pedido do dono, 02/12/2026).

                "Atualmente o sistema abre a câmera ao anexar imagens ... quero
                que também tenha a opção de adicionar imagens da galeria do
                celular e não de tirar na hora."

                POR QUE `capture` TIRAVA A ESCOLHA: o atributo `capture` manda o
                navegador abrir a CÂMERA direto, sem passar pela galeria. Tirar o
                atributo abre o seletor do sistema — e aí o celular mostra as
                duas opções sozinho (câmera e galeria), que é o que a maioria
                quer. Mas confiar nisso é arriscado: alguns Android abrem direto
                no gerenciador de arquivos sem "tirar foto".

                POR ISSO: dois botões explícitos. "Tirar foto" leva `capture`
                (câmera, foto na hora — o caso de campo, com sol e pressa);
                "Escolher da galeria" vai sem `capture` e com `accept="image/*"`,
                aceitando foto já tirada antes. O técnico não precisa adivinhar
                o que o aparelho vai fazer.
              */}
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-slate-800">
                  <Camera className="w-3.5 h-3.5 text-[#81C64D]" />
                  Tirar foto
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    disabled={processingPhoto || totalGlobalPhotos >= maxPhotos}
                    className="hidden"
                    onChange={(e) => onSelectPhotos(e, equipment.id)}
                  />
                </label>
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-slate-800">
                  <ImageIcon className="w-3.5 h-3.5 text-[#81C64D]" />
                  Escolher da galeria
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
                    multiple
                    disabled={processingPhoto || totalGlobalPhotos >= maxPhotos}
                    className="hidden"
                    onChange={(e) => onSelectPhotos(e, equipment.id)}
                  />
                </label>
              </div>

              <span className="text-[11px] text-slate-400">
                A foto será salva e identificada com a tag{' '}
                <strong>{equipment.code || equipment.name}</strong>
              </span>
            </div>
          )}

          {/* Grid de fotos deste aparelho */}
          {existingPhotos.length === 0 && newPhotos.length === 0 ? (
            <div className="text-center py-4 text-slate-500 text-xs border border-dashed border-slate-800/80 rounded-xl">
              Nenhuma foto anexada para este aparelho ainda.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {/* Fotos já salvas no PocketBase */}
              {existingPhotos.map((photoName) => {
                const isMarkedDeleted = deletedPhotos.includes(photoName)
                const photoUrl = existingReport
                  ? serviceReportsService.getFileUrl(existingReport, photoName)
                  : ''

                return (
                  <div
                    key={photoName}
                    className={`relative group rounded-xl overflow-hidden border transition-all ${
                      isMarkedDeleted
                        ? 'border-rose-900/60 opacity-40 bg-rose-950/20'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                    }`}
                  >
                    <div className="aspect-video w-full overflow-hidden bg-slate-950 flex items-center justify-center">
                      {photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={`Foto ${equipment.code}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-slate-600" />
                      )}
                    </div>

                    <div className="p-2 flex items-center justify-between gap-1 text-[11px] bg-slate-900/95">
                      <span className="text-slate-300 truncate max-w-[110px]" title={photoName}>
                        {photoName}
                      </span>
                      <div className="flex items-center gap-1">
                        {photoUrl && !isMarkedDeleted && (
                          <button
                            type="button"
                            onClick={() => onPreviewPhoto(photoUrl)}
                            title="Ampliar foto"
                            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
                          >
                            <ZoomIn className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!disabled &&
                          (isMarkedDeleted ? (
                            <button
                              type="button"
                              onClick={() => onUndoRemoveExistingPhoto(photoName)}
                              className="text-[10px] text-amber-400 hover:underline"
                            >
                              Desfazer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onRemoveExistingPhoto(photoName)}
                              title="Excluir foto"
                              className="p-1 text-rose-400 hover:text-rose-300 rounded hover:bg-rose-950/40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>

                    <div className="absolute top-1.5 left-1.5">
                      <span
                        className={`text-[9px] px-1.5 py-0.5 rounded font-semibold ${
                          isMarkedDeleted
                            ? 'bg-rose-900 text-rose-200'
                            : 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/40'
                        }`}
                      >
                        {isMarkedDeleted ? 'Será removida' : 'Salva na nuvem'}
                      </span>
                    </div>
                  </div>
                )
              })}

              {/* Novas fotos preparadas */}
              {newPhotos.map((item) => {
                const globalIdx = allNewPhotos.indexOf(item)
                return (
                  <div
                    key={item.previewUrl}
                    className="relative group rounded-xl overflow-hidden border border-[#81C64D]/40 bg-slate-950"
                  >
                    <div className="aspect-video w-full overflow-hidden bg-slate-950 flex items-center justify-center">
                      <img
                        src={item.previewUrl}
                        alt={`Nova foto ${equipment.code}`}
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="p-2 flex items-center justify-between gap-1 text-[11px] bg-slate-900/95">
                      <span
                        className="text-slate-300 truncate max-w-[110px]"
                        title={item.originalName}
                      >
                        {item.originalName}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onPreviewPhoto(item.previewUrl)}
                          title="Ampliar foto"
                          className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        {!disabled && (
                          <button
                            type="button"
                            onClick={() => onRemoveNewPhoto(globalIdx)}
                            title="Remover foto"
                            className="p-1 text-rose-400 hover:text-rose-300 rounded hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="absolute top-1.5 left-1.5">
                      <span className="text-[9px] px-1.5 py-0.5 rounded font-semibold bg-[#81C64D] text-[#121926]">
                        Nova ({(item.sizeBytes / 1024).toFixed(0)} KB)
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
