import pb from '@/lib/pocketbase/client'
import { empresaAtivaId } from '@/lib/empresaAtiva'
import { validarCpfCnpj } from '@/lib/documento'
import type { Client } from '@/types/database'

/**
 * CLIENTE É UM SÓ NAS TRÊS EMPRESAS (dono, 18/12/2026).
 *
 * PEDIDO: "faça então que os clientes, equipamentos, catálogo de preços,
 * estoque e equipe técnica seja o mesmo para as três, com filtro apenas por
 * serviço e negociações".
 *
 * ── O QUE MUDOU E POR QUÊ ──────────────────────────────────────────────────
 *
 * ANTES: cada cliente pertencia a UMA empresa (`empresa_id`) e a lista mostrava
 * só os da empresa ativa. Na prática, a GF Matriz e a GF MT abriam a tela de
 * clientes VAZIA — o cliente só existia na Perferro. Para atender a GF seria
 * preciso recadastrar o mesmo cliente, o mesmo CNPJ e os mesmos equipamentos
 * em cada CNPJ: três cadastros para uma pessoa jurídica só.
 *
 * AGORA: o cliente é a PESSOA (ou empresa) atendida, e ela é a mesma nas três.
 * O que muda por CNPJ é o DOCUMENTO — a OS, o orçamento, o pedido no Bling.
 * Isso continua separado, e é o que o dono quer separado.
 *
 * ── POR QUE AINDA GRAVO `empresa_id` ───────────────────────────────────────
 *
 * O campo fica como ORIGEM do cadastro (quem cadastrou, primeiro atendimento).
 * Não esconde mais nada de ninguém, mas ajuda na conferência e não custa nada.
 * Apagar o campo seria pior: perderia a informação de qual CNPJ trouxe aquele
 * cliente.
 *
 * `empresaId` continua na assinatura de `getAll` para não quebrar as telas que
 * já passam o parâmetro; ele é IGNORADO de propósito.
 */
export const clientsService = {
  async getAll(_empresaId?: string): Promise<Client[]> {
    return await pb.collection('clients').getFullList<Client>({
      sort: 'name',
    })
  },

  async getById(id: string): Promise<Client> {
    return await pb.collection('clients').getOne<Client>(id)
  },

  /**
   * Cria com a empresa ativa como ORIGEM.
   *
   * O `beforeSend` do PocketBase já não é confiável para este campo (ver
   * `lib/pocketbase/client.ts`): ele existia, mas o carimbo era descartado
   * antes de sair. Aqui a empresa vai explícita no payload.
   *
   * Só preencho o vazio: se a tela mandou `empresa_id` (importação, correção
   * manual), a escolha dela manda.
   */
  async create(data: Partial<Client>): Promise<Client> {
    const documento = validarCpfCnpj(data.document)
    if (!documento.valido) throw new Error(documento.mensagem)
    /**
     * A EMPRESA VAI BUSCADA NO SERVIDOR QUANDO O SELETOR ESTÁ VAZIO (19/12/2026).
     *
     * A versão anterior só repetia o que a tela mandou — e no primeiro acesso
     * depois do login a empresa ativa ainda é vazia (o seletor nasce antes da
     * sessão). O cliente era gravado sem `empresa_id`, justamente o registro
     * órfão da R-03. `empresaAtivaId()` já resolve sozinho: usa o que o seletor
     * escolheu e, se não houver nada, busca a primeira empresa ativa.
     */
    let empresaId = data.empresa_id || ''
    if (!empresaId) {
      empresaId = await empresaAtivaId()
    }
    const payload = empresaId ? { ...data, empresa_id: empresaId } : data
    return await pb.collection('clients').create<Client>(payload)
  },

  async update(id: string, data: Partial<Client>): Promise<Client> {
    return await pb.collection('clients').update<Client>(id, data)
  },

  async delete(id: string): Promise<boolean> {
    return await pb.collection('clients').delete(id)
  },
}
