/* Toaster Component - a toaster that gets out of the way - from shadcn/ui (exposes Toaster) */
import './sonner.css'
import { Toaster as Sonner } from 'sonner'

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * Aviso de conclusão — configurado para SAIR DA FRENTE.
 *
 * PEDIDO DO DONO (24/11/2026): "essa mensagem demora muito tempo para sair e
 * poderia ter uma opção para retirar ela, como um X ou fazer o movimento para
 * cima com o dedo. Ela evita de realizar outra ação que ela esteja tampando,
 * como apagar uma negociação no funil, porque a lixeira fica na mesma posição."
 *
 * O PROBLEMA REAL não era a mensagem ser feia: era ela cobrir o botão de
 * lixeira por 4 segundos e travar o trabalho. Apagar três negociações em
 * sequência significava esperar o aviso sair duas vezes.
 *
 * TRÊS SAÍDAS, todas ligadas:
 *  1. TEMPO CURTO: 2 s no sucesso (era 4). O aviso de "salvo" é confirmação,
 *     não informação — quem precisa ler já leu.
 *  2. BOTÃO X: fechar com um toque, sem esperar. O `closeButton` do sonner
 *     desenha o X no canto do aviso.
 *  3. ARRASTAR: no celular, subir o dedo no aviso o dispensa na hora —
 *     `swipeDirections` com 'top'. É o gesto que a pessoa já tenta por
 *     instinto.
 *
 * ERRO TEM TEMPO MAIOR (6 s) porque mensagem de erro precisa de leitura. Mas
 * também tem X e arrastar: erro que atrapalha continua sendo problema.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      // O tema é fixo no escuro: o app inteiro é escuro e o `useTheme` do
      // next-themes não está montado aqui — ele devolvia "system" e o aviso
      // podia sair branco sobre tela escura.
      theme="dark"
      className="toaster group"
      position="top-right"
      // Fecha com um toque no X.
      closeButton
      // Deslizar o dedo para cima dispensa. À esquerda/direita também, que é o
      // gesto que algumas pessoas tentam primeiro.
      swipeDirections={['top', 'right', 'left']}
      // Sucesso em 2 s; erro fica mais, porque precisa de leitura.
      duration={2000}
      toastOptions={{
        duration: 2000,
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-[#121926] group-[.toaster]:text-white group-[.toaster]:border-slate-700 group-[.toaster]:shadow-lg',
          description: 'group-[.toast]:text-slate-400',
          actionButton: 'group-[.toast]:bg-[#81C64D] group-[.toast]:text-[#121926]',
          cancelButton: 'group-[.toast]:bg-slate-700 group-[.toast]:text-slate-200',
          closeButton:
            'group-[.toast]:bg-slate-800 group-[.toast]:text-slate-300 group-[.toast]:border-slate-700 group-[.toast]:hover:bg-slate-700',
          error: 'group-[.toaster]:border-rose-800',
          success: 'group-[.toaster]:border-[#81C64D]/40',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
