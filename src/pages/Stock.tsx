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
  Layers,
  Truck,
  Building,
  AlertTriangle,
  ArrowUpDown,
  UserCheck,
} from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/contexts/AuthContext'

export default function Stock() {
  const { canCreate } = useAuth()
  const canCreateStock = canCreate('stock')
  const [stockList, setStockList] = useState<StockItem[]>([])
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [technicians, setTechnicians] = useState<User[]>([])
  const [loading, setLoading] = useState(true)

  const [activeTab, setActiveTab] = useState<'all' | 'team' | 'technician'>('all')
  const [search, setSearch] = useState('')

  // Add stock modal
  const [showModal, setShowModal] = useState(false)
  const [catalogItemId, setCatalogItemId] = useState('')
  const [stockType, setStockType] = useState<StockType>('technician')
  const [teamName, setTeamName] = useState('Estoque Geral - Galpão Principal')
  const [technicianId, setTechnicianId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [minQuantity, setMinQuantity] = useState(1)
  const [locationNotes, setLocationNotes] = useState('')
  const [saving, setSaving] = useState(false)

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
    setSaving(true)
    try {
      await stockService.create({
        catalog_item_id: catalogItemId,
        stock_type: stockType,
        team_name: stockType === 'team' ? teamName : undefined,
        technician_id: stockType === 'technician' ? technicianId : undefined,
        quantity: Number(quantity) || 0,
        min_quantity: Number(minQuantity) || 0,
        location_notes: locationNotes,
      })
      toast.success('Entrada de estoque realizada com sucesso!')
      setShowModal(false)
      setQuantity(1)
      setLocationNotes('')
      loadData()
    } catch (err) {
      toast.error('Erro ao registrar entrada de estoque.')
    } finally {
      setSaving(false)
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
            onClick={() => setShowModal(true)}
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
            className="pl-9 bg-slate-900 border-slate-700 text-xs text-white h-9"
          />
        </div>
      </div>

      {/* Modal New Stock Entry */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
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
                  <Label className="text-xs text-slate-300">Quantidade</Label>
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

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowModal(false)}
                  className="text-slate-400 hover:text-white text-xs"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9 px-5"
                >
                  {saving ? 'Registrando...' : 'Confirmar Entrada'}
                </Button>
              </div>
            </form>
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

                  <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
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
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
