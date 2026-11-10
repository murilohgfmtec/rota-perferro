import React, { useEffect, useState } from 'react'
import { catalogService } from '@/services/catalog'
import type { CatalogItem, CatalogItemType } from '@/types/database'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Plus, Search, Box, Wrench, Sparkles, Trash2, DollarSign, Tag, Edit } from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/contexts/AuthContext'

export default function Catalog() {
  const { canCreate } = useAuth()
  const canCreateCatalog = canCreate('catalog')
  const [items, setItems] = useState<CatalogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')

  // Modal create
  const [showModal, setShowModal] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<CatalogItemType>('part')
  const [code, setCode] = useState('')
  const [unit, setUnit] = useState('un')
  const [price, setPrice] = useState<number>(0)
  const [costPrice, setCostPrice] = useState<number>(0)
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const data = await catalogService.getAll()
      setItems(data)
    } catch (err) {
      toast.error('Erro ao carregar catálogo.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canCreateCatalog) {
      toast.error(
        'Apenas administradores ou usuários com permissão de cadastro podem adicionar itens ao catálogo.',
      )
      return
    }
    if (!name.trim()) return
    setSaving(true)
    try {
      await catalogService.create({
        name,
        type,
        code,
        unit,
        price: Number(price) || 0,
        cost_price: Number(costPrice) || 0,
        description,
      })
      toast.success('Item cadastrado no catálogo com sucesso!')
      setShowModal(false)
      setName('')
      setCode('')
      setPrice(0)
      setCostPrice(0)
      setDescription('')
      loadData()
    } catch (err) {
      toast.error('Erro ao salvar item.')
    } finally {
      setSaving(false)
    }
  }

  const filtered = items.filter((item) => {
    if (typeFilter !== 'all' && item.type !== typeFilter) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      return (
        item.name.toLowerCase().includes(q) ||
        item.code?.toLowerCase().includes(q) ||
        item.description?.toLowerCase().includes(q)
      )
    }
    return true
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Catálogo & Lista de Preços
          </h1>
        </div>

        {canCreateCatalog && (
          <Button
            onClick={() => setShowModal(true)}
            className="bg-[#81C64D] hover:bg-[#72b442] text-[#111827] font-semibold text-xs h-9"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Novo Item de Catálogo
          </Button>
        )}
      </div>

      {/* Filter and search */}
      <div className="bg-[#121926] border border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col md:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder="Buscar item por nome ou código..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-slate-900 border-slate-700 text-xs text-slate-200 placeholder:text-slate-500 h-9"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
          >
            <option value="all">Todos os Tipos</option>
            <option value="part">Peças de Reposição</option>
            <option value="product">Produtos / Equipamentos</option>
            <option value="service">Serviços / Mão de Obra</option>
          </select>
        </div>
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#121926] border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <h2 className="text-base font-bold text-white">Cadastrar Item no Catálogo</h2>

            <form onSubmit={handleCreateItem} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs text-slate-300">
                  Nome do Item <span className="text-[#81C64D]">*</span>
                </Label>
                <Input
                  required
                  placeholder="Ex: Painel Evaporativo (Colméia) Celdek 7090"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="bg-slate-900 border-slate-700 text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Tipo</Label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as CatalogItemType)}
                    className="w-full bg-slate-900 border border-slate-700 text-xs rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-[#81C64D]"
                  >
                    <option value="part">Peça de Reposição</option>
                    <option value="product">Produto / Insumo</option>
                    <option value="service">Serviço / Mão de Obra</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Código / SKU</Label>
                  <Input
                    placeholder="Ex: PEC-042"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Unidade</Label>
                  <Input
                    placeholder="un, kg, m, serv"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="bg-slate-900 border-slate-700 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Preço Venda (R$)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={price}
                    onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Custo (R$)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={costPrice}
                    onChange={(e) => setCostPrice(parseFloat(e.target.value) || 0)}
                    className="bg-slate-900 border-slate-700 text-xs text-white font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-300">Descrição / Aplicação</Label>
                <Input
                  placeholder="Aplicação técnica e compatibilidade..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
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
                  {saving ? 'Salvando...' : 'Salvar Item'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Catalog Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-3 bg-[#121926] border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-sm">
            Carregando itens do catálogo...
          </div>
        ) : filtered.length === 0 ? (
          <div className="col-span-3 bg-[#121926] border border-slate-800 rounded-xl p-12 text-center text-slate-500 text-sm">
            Nenhum item encontrado no catálogo.
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="bg-[#121926] border border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold text-[#81C64D] bg-[#81C64D]/10 px-2 py-0.5 rounded">
                    {item.code || 'SEM SKU'}
                  </span>
                  <Badge
                    className={
                      item.type === 'service'
                        ? 'bg-purple-500/15 text-purple-400 border-purple-500/30'
                        : item.type === 'part'
                          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          : 'bg-sky-500/15 text-sky-400 border-sky-500/30'
                    }
                  >
                    {item.type === 'service'
                      ? 'Serviço'
                      : item.type === 'part'
                        ? 'Peça'
                        : 'Produto'}
                  </Badge>
                </div>

                <h3 className="text-sm font-bold text-white mt-2 leading-tight">{item.name}</h3>
                {item.description && (
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2">{item.description}</p>
                )}
              </div>

              <div className="pt-3 border-t border-slate-800/80 flex items-baseline justify-between">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-semibold">Preço</span>
                  <div className="text-base font-extrabold text-[#81C64D]">
                    R$ {(item.price || 0).toFixed(2)}
                    <span className="text-xs text-slate-400 font-normal">
                      {' '}
                      / {item.unit || 'un'}
                    </span>
                  </div>
                </div>

                {item.cost_price ? (
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 uppercase font-semibold">
                      Custo
                    </span>
                    <div className="text-xs text-slate-400 font-mono">
                      R$ {item.cost_price.toFixed(2)}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
