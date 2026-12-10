/**
 * FOTOS DA OS SEM LIMITE PRÁTICO — 10/12/2026.
 *
 * PEDIDO DO DONO: "Quero retirar o limite de fotos anexadas na OS".
 *
 * O QUE ESTAVA ACONTECENDO:
 *   - `photos` (registro fotográfico geral + fotos por equipamento) tinha
 *     `maxSelect = 50` no banco, mas a TELA travava em 10 — o técnico via
 *     "10/10 fotos" e o botão de câmera desabilitava.
 *   - `preparation_photos` tinha `maxSelect = 10`.
 *
 * POR QUE NÃO COLOCAR ZERO ("sem limite"):
 *   No PocketBase, `maxSelect = 0` num campo de arquivo NÃO significa ilimitado —
 *   ele é normalizado para 1. Zerar o campo limitaria a UMA foto. Por isso uso
 *   um teto alto e explícito em vez de "sem limite".
 *
 * POR QUE 500 E NÃO INFINITO, HONESTAMENTE:
 *   Cada foto passa pelo compressor do app e chega a ~200-400 KB. 500 fotos
 *   numa OS dariam algo entre 100 e 200 MB num único registro, e o download do
 *   relatório em PDF precisaria carregar tudo. 500 é mais do que qualquer OS
 *   real desta operação (a maior hoje tem dezenas), e o teto existe só para o
 *   banco recusar um envio absurdo em vez de travar o servidor. Se um dia
 *   passar disso, o número muda numa migration nova.
 *
 * LIMITE REAL QUE O TÉCNICO VÊ:
 *   O que aperta na prática é o armazenamento do celular no modo offline, não o
 *   banco. A tela avisa quando o aparelho fica sem espaço, em vez de recusar a
 *   foto em silêncio.
 *
 * `maxSize` sobe de 10 MB para 20 MB por arquivo para dar folga a fotos que
 * cheguem sem passar pelo compressor (ex.: enviadas pela ficha da OS no desktop).
 */
migrate(
  (app) => {
    const reports = app.findCollectionByNameOrId('service_reports')

    const photos = reports.fields.getByName('photos')
    if (photos) {
      photos.maxSelect = 500
      photos.maxSize = 20 * 1024 * 1024
    }

    const prepPhotos = reports.fields.getByName('preparation_photos')
    if (prepPhotos) {
      prepPhotos.maxSelect = 100
      prepPhotos.maxSize = 20 * 1024 * 1024
    }

    app.save(reports)
  },
  (app) => {
    // Volta ao estado anterior (50 no geral, 10 na preparação, 10 MB por arquivo).
    try {
      const reports = app.findCollectionByNameOrId('service_reports')

      const photos = reports.fields.getByName('photos')
      if (photos) {
        photos.maxSelect = 50
        photos.maxSize = 10 * 1024 * 1024
      }

      const prepPhotos = reports.fields.getByName('preparation_photos')
      if (prepPhotos) {
        prepPhotos.maxSelect = 10
        prepPhotos.maxSize = 10 * 1024 * 1024
      }

      app.save(reports)
    } catch (_) {}
  },
)
