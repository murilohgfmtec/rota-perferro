import React, { useEffect, useState } from 'react'
import { stockService } from '@/services/stock'
import { catalogService } from '@/services/catalog'
import { usersService } from '@/services/users'
import type { StockItem, CatalogItem, User, StockType } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Plus,
  Search,
  AlertTriangle,
  Edit,
  Trash2,
  PackagePlus,
  Power,
  PowerOff,
} from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/contexts/AuthContext'

export default function Stock() {
  const { canCreate, canEdit, canDelete } = useAuth()
  const canCreateStock = canCreate('stock')
  const canEditStock = canEdit('stock')
  const canDeleteStock = canDelete('stock')

  const [stockList, setStockList] = useState<StockItem[]>([])
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [technicians, setTechnicians] = useState<User[]>([])
  const [loading, setLoading] = useState(true)

  const [activeTab, setActiveTab] = useState<'all' | 'team' | 'technician'>('all')
  const [search, setSearch] = useState('')

  // Modal de entrada de estoque (soma quando já existe)
  const [showModal, setShowModal] = useState(false)
  const [catalogItemId, setCatalogItemId] = useState('')
  const [stockType, setStockType] = useState<StockType>('technician')
  const [teamName, setTeamName] = useState('Estoque Geral - Galpão Principal')
  const [technicianId, setTechnicianId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [minQuantity, setMinQuantity] = useState(1)
  const [locationNotes, setLocationNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [existingEntry, setExistingEntry] = useState<StockItem | null>(null)

  // Modal de edição de saldo
  const [editingStock, setEditingStock] = useState<StockItem | null>(null)
  const [editQuantity, setEditQuantity] = useState(0)
  const [editMinQuantity, setEditMinQuantity] = useState(0)
  const [editLocationNotes, setEditLocationNotes] = useState('')

  // Confirmação de exclusão
  const [deletingStock, setDeletingStock] = useState<StockItem | null>(null)
  const [working, setWorking] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const [s, c, t] = await Promise.all([
        stockService.getAll(),
        catalogService.getParts(),
        usersService.getTechnicians(),
      ])
      setStockList(s)
      setCatalog(c)
      setTechnicians(t)
      if (t.length > 0 && !technicianId) {
        setTechnicianId(t[0].id)
      }
    } catch (err) {
      toast.error('Erro ao carregar controle de estoque.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  /** Consulta o destino selecionado para avisar que a entrada será somada */
  useEffect(() => {
    let cancelled = false
    setExistingEntry(null)
    const lookup = async () => {
      if (!showModal || !catalogItemId || (stockType === 'technician' && !technicianId)) return
      const found = await stockService.findEntry(
        catalogItemId,
        stockType,
        stockType === 'technician' ? technicianId : undefined,
      )
      if (!cancelled) setExistingEntry(found)
    }
    void lookup().catch(() => {
      if (!cancelled) setExistingEntry(null)
    })
    return () => {
      cancelled = true
    }
  }, [showModal, catalogItemId, stockType, technicianId])

  const resetEntryForm = () => {
    setCatalogItemId('')
    setQuantity(1)
    setMinQuantity(1)
    setLocationNotes('')
    setExistingEntry(null)
  }

  const unitOf = (id: string) => catalog.find((c) => c.id === id)?.unit || 'un'
  const nameOf = (id: string) => catalog.find((c) => c.id === id)?.name || 'Item'

  const handleCreateStock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canCreateStock) {
      toast.error(
        'Apenas administradores ou usuários autorizados podem lançar entradas no estoque.',
      )
      return
    }
    if (!catalogItemId) {
      toast.error('Selecione uma peça do catálogo.')
      return
    }
    if (stockType === 'technician' && !technicianId) {
      toast.error('Selecione o técnico responsável.')
      return
    }

    const entryQty = Number(quantity) || 0
    if (entryQty <= 0) {
      toast.error('Informe uma quantidade maior que zero.')
      return
    }

    setSaving(true)
    try {
      // Regra: uma única linha por item + destino. Se já existe, SOMA.
      const existing = await stockService.findEntry(
        catalogItemId,
        stockType,
        stockType === 'technician' ? technicianId : undefined,
      )

      if (existing) {
        if (!canEditStock) {
          toast.error('Você precisa de permissão para editar o estoque e somar a este saldo.')
          return
        }
        const newBalance = (Number(existing.quantity) || 0) + entryQty
        const newMin = Math.max(Number(existing.min_quantity) || 0, Number(minQuantity) || 0)
        const notes = locationNotes.trim() ? locationNotes.trim() : existing.location_notes || ''

        await stockService.update(existing.id, {
          quantity: newBalance,
          min_quantity: newMin,
          location_notes: notes,
          team_name: stockType === 'team' ? teamName || existing.team_name : existing.team_name,
        })

        toast.success(
          `Saldo somado: ${nameOf(catalogItemId)} agora tem ${newBalance} ${unitOf(catalogItemId)}.`,
          { description: `${existing.quantity} + ${entryQty} = ${newBalance}` },
        )
      } else {
        const created = await stockService.create({
          catalog_item_id: catalogItemId,
          stock_type: stockType,
          team_name: stockType === 'team' ? teamName : undefined,
          technician_id: stockType === 'technician' ? technicianId : undefined,
          quantity: entryQty,
          min_quantity: Number(minQuantity) || 0,
          location_notes: locationNotes,
        })

        toast.success(
          `Entrada registrada: ${nameOf(catalogItemId)} com ${created.quantity} ${unitOf(catalogItemId)}.`,
        )
      }

      setShowModal(false)
      resetEntryForm()
      loadData()
    } catch (err) {
      toast.error('Erro ao registrar entrada de estoque.')
    } finally {
      setSaving(false)
    }
  }

  const openEdit = (stock: StockItem) => {
    if (!canEditStock) {
      toast.error('Você não tem permissão para editar o estoque.')
      return
    }
    setEditingStock(stock)
    setEditQuantity(Number(stock.quantity) || 0)
    setEditMinQuantity(Number(stock.min_quantity) || 0)
    setEditLocationNotes(stock.location_notes || '')
  }

  const handleUpdateStock = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingStock) return
    if (!canEditStock) {
      toast.error('Você não tem permissão para editar o estoque.')
      return
    }
    setWorking(true)
    try {
      await stockService.update(editingStock.id, {
        quantity: Math.max(0, Number(editQuantity) || 0),
        min_quantity: Math.max(0, Number(editMinQuantity) || 0),
        location_notes: editLocationNotes.trim(),
      })
      toast.success('Saldo do estoque atualizado.')
      setEditingStock(null)
      loadData()
    } catch (err) {
      toast.error('Erro ao atualizar o saldo do estoque.')
    } finally {
      setWorking(false)
    }
  }

  const handleDeleteStock = async () => {
    if (!deletingStock) return
    setWorking(true)
    try {
      await stockService.delete(deletingStock.id)
      toast.success('Linha de estoque excluída.')
      setDeletingStock(null)
      loadData()
    } catch (err) {
      toast.error('Erro ao excluir a linha de estoque.')
    } finally {
      setWorking(false)
    }
  }

  const filtered = stockList.filter((item) => {
    if (activeTab === 'team' && item.stock_type !== 'team') return false
    if (activeTab === 'technician' && item.stock_type !== 'technician') return false
    if (search.trim()) {
      const q = search.toLowerCase()
      const matchPart = item.expand?.catalog_item_id?.name?.toLowerCase().includes(q)
      const matchTech = item.expand?.technician_id?.name?.toLowerCase().includes(q)
      const matchTeam = item.team_name?.toLowerCase().includes(q)
      if (!matchPart && !matchTech && !matchTeam) return false
    }
    return true
  })

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Controle de Estoque</h1>
        </div>

        {canCreateStock && (
          <Button
            onClick={() => {
              resetEntryForm()
              setShowModal(true)
            }}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Lançar Entrada no Estoque
          </Button>
        )}
      </div>

      {/* Tabs and search */}
      <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-[#121926] border border-slate-800 rounded-xl p-3">
        {/* Sub tabs */}
        <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-lg w-full md:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              activeTab === 'all'
                ? 'bg-[#81C64D] text-[#111827] font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Todos os Estoques
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('team')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              activeTab === 'team'
                ? 'bg-[#81C64D] text-[#111827] font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🏢 Estoque por Equipe / Geral
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('technician')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              activeTab === 'technician'
                ? 'bg-[#81C64D] text-[#111827] font-semibold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            🚗 Estoque Móvel dos Técnicos
          </button>
        </div>

        {/* Search */}
        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Filtrar peça, técnico ou equipe..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-slate-900 border-slate-700 text-xs text-white h-11"
          />
        </div>
      </div>

      {/* Modal New Stock Entry */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-base font-bold text-white">Lançar Peça no Estoque</h2>

            <form onSubmit={handleCreateStock} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Peça / Produto do Catálogo <span className="text-[#81C64D]">*</span>
                </Label>
                <select
                  required
                  value={catalogItemId}
                  onChange={(e) => setCatalogItemId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                >
                  <option value="">Selecione uma peça...</option>
                  {catalog.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code || 'sem SKU'}) - {c.unit || 'un'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Tipo de Estoque</Label>
                  <select
                    value={stockType}
                    onChange={(e) => setStockType(e.target.value as StockType)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="technician">Estoque do Técnico (Veículo)</option>
                    <option value="team">Estoque Geral da Equipe</option>
                  </select>
                </div>

                {stockType === 'technician' ? (
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-300">Técnico Responsável</Label>
                    <select
                      value={technicianId}
                      onChange={(e) => setTechnicianId(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                    >
                      {technicians.length === 0 && <option value="">Nenhum técnico</option>}
                      {technicians.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-300">Nome da Equipe / Local</Label>
                    <Input
                      value={teamName}
                      onChange={(e) => setTeamName(e.target.value)}
                      className="bg-slate-900 border-slate-700 text-xs text-white"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Quantidade a Somar</Label>
                  <Input
                    type="number"
                    min="1"
                    value={quantity}
                    onChange={(e) => setQuantity(parseInt(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Qtd. Mínima de Alerta</Label>
                  <Input
                    type="number"
                    min="0"
                    value={minQuantity}
                    onChange={(e) => setMinQuantity(parseInt(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Localização / Compartimento</Label>
                <Input
                  placeholder="Ex: Gaveteiro 2 do Furgão / Prateleira B1..."
                  value={locationNotes}
                  onChange={(e) => setLocationNotes(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              {existingEntry && (
                <div className="p-3 rounded-lg bg-[#81C64D]/10 border border-[#81C64D]/30 text-[11px] text-[#c9e9ad] space-y-0.5">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <PackagePlus className="w-3.5 h-3.5" />
                    Já existe estoque deste item neste destino
                  </div>
                  <p>
                    Saldo atual: {existingEntry.quantity} {unitOf(catalogItemId)}. A quantidade
                    informada será SOMADA (sem criar linha nova).
                  </p>
                  <p className="font-semibold text-white">
                    Novo saldo: {(Number(existingEntry.quantity) || 0) + (Number(quantity) || 0)}{' '}
                    {unitOf(catalogItemId)}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowModal(false)
                    resetEntryForm()
                  }}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {saving
                    ? 'Registrando...'
                    : existingEntry
                      ? 'Somar ao Saldo'
                      : 'Confirmar Entrada'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de edição de saldo */}
      {editingStock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white">Editar Saldo do Estoque</h2>
            <p className="text-xs text-slate-400">
              {editingStock.expand?.catalog_item_id?.name || 'Item'} ·{' '}
              {editingStock.stock_type === 'technician'
                ? editingStock.expand?.technician_id?.name || 'Técnico'
                : editingStock.team_name || 'Estoque Geral'}
            </p>

            <form onSubmit={handleUpdateStock} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Quantidade (saldo)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={editQuantity}
                    onChange={(e) => setEditQuantity(parseInt(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Qtd. Mínima de Alerta</Label>
                  <Input
                    type="number"
                    min="0"
                    value={editMinQuantity}
                    onChange={(e) => setEditMinQuantity(parseInt(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Localização / Compartimento</Label>
                <Input
                  value={editLocationNotes}
                  onChange={(e) => setEditLocationNotes(e.target.value)}
                  placeholder="Ex: Gaveteiro 2 do Furgão"
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditingStock(null)}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={working}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {working ? 'Salvando...' : 'Salvar Saldo'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de exclusão da linha de estoque */}
      {deletingStock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-sm shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              Excluir linha de estoque
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Item:{' '}
              <strong className="text-white">
                {deletingStock.expand?.catalog_item_id?.name || 'Item'}
              </strong>{' '}
              · saldo {deletingStock.quantity} {deletingStock.expand?.catalog_item_id?.unit || 'un'}
              <br />
              {deletingStock.stock_type === 'technician'
                ? `Técnico: ${deletingStock.expand?.technician_id?.name || '-'}`
                : `Local: ${deletingStock.team_name || 'Estoque Geral'}`}
            </p>
            <p className="text-xs text-slate-400">
              Esta ação remove a linha e o saldo registrado. Não afeta relatórios já salvos.
            </p>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDeletingStock(null)}
                className="text-slate-400 hover:text-white text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={working}
                onClick={handleDeleteStock}
                className="bg-red-600 hover:bg-red-700 text-white font-semibold text-xs h-9 px-4"
              >
                <Trash2 className="w-4 h-4 mr-1.5" />
                {working ? 'Excluindo...' : 'Excluir linha'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Stock Cards / Items Table */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-[#121926] border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-sm">
            Carregando controle de estoques...
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-[#121926] border border-slate-800 rounded-xl p-12 text-center text-slate-500 text-sm">
            Nenhum registro de estoque encontrado.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((stock) => {
              const catalogItem = stock.expand?.catalog_item_id
              const isLow = stock.min_quantity && stock.quantity <= stock.min_quantity

              return (
                <div
                  key={stock.id}
                  className={`border rounded-2xl p-4 flex flex-col justify-between space-y-3 transition-all ${
                    isLow
                      ? 'bg-[#181a24] border-amber-500/40'
                      : 'bg-[#121926] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        className={
                          stock.stock_type === 'technician'
                            ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                            : 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                        }
                      >
                        {stock.stock_type === 'technician' ? '🚗 Técnico' : '🏢 Equipe Geral'}
                      </Badge>

                      {isLow && (
                        <span className="flex items-center gap-1 text-[10px] text-amber-400 font-semibold bg-amber-500/10 px-2 py-0.5 rounded-full">
                          <AlertTriangle className="w-3 h-3" />
                          Estoque Baixo
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-bold text-white mt-2 leading-tight">
                      {catalogItem?.name || 'Item de Peça'}
                    </h3>
                    <div className="text-xs text-slate-400 font-mono mt-0.5">
                      SKU: {catalogItem?.code || 'N/D'}
                    </div>
                    {catalogItem?.active === false && (
                      <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-slate-400 bg-slate-800/70 px-2 py-0.5 rounded">
                        <PowerOff className="w-3 h-3" /> Item desativado no catálogo
                      </div>
                    )}

                    <div className="text-xs text-slate-300 mt-2 p-2 rounded-lg bg-slate-900/60 border border-slate-800/80">
                      {stock.stock_type === 'technician' ? (
                        <div>
                          <strong>Técnico:</strong> {stock.expand?.technician_id?.name || '-'}
                          {stock.expand?.technician_id?.vehicle && (
                            <div className="text-[11px] text-slate-400">
                              {stock.expand.technician_id.vehicle}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <strong>Local:</strong> {stock.team_name}
                        </div>
                      )}
                      {stock.location_notes && (
                        <div className="text-[11px] text-slate-400 mt-1 italic">
                          "{stock.location_notes}"
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[10px] text-slate-500 uppercase font-semibold">
                          Saldo Disponível
                        </span>
                        <div className="text-lg font-extrabold text-white">
                          {stock.quantity}{' '}
                          <span className="text-xs text-slate-400 font-normal">
                            {catalogItem?.unit || 'un'}
                          </span>
                        </div>
                      </div>

                      {stock.min_quantity !== undefined && (
                        <div className="text-right text-xs text-slate-400">
                          <span>Mínimo: </span>
                          <strong>{stock.min_quantity}</strong>
                        </div>
                      )}
                    </div>

                    {(canEditStock || canDeleteStock) && (
                      <div className="flex items-center justify-end gap-1.5">
                        {canEditStock && (
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => openEdit(stock)}
                            className="h-9 min-h-[36px] px-3 text-slate-300 hover:text-white hover:bg-slate-800 text-xs"
                            title="Editar saldo"
                          >
                            <Edit className="w-3.5 h-3.5 mr-1" />
                            Editar
                          </Button>
                        )}
                        {canDeleteStock && (
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setDeletingStock(stock)}
                            className="h-9 min-h-[36px] px-3 text-red-400 hover:text-red-300 hover:bg-red-500/10 text-xs"
                            title="Excluir linha"
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-1" />
                            Excluir
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
