// Serve os ícones PNG do aplicativo com bytes de verdade.
//
// Por que este arquivo existe: o editor do projeto grava apenas texto, então os
// PNG dos ícones ficam aqui em base64 e são convertidos em bytes nesta rota.
// O iOS, ao criar o atalho na tela inicial, busca o ícone por URL e exige um PNG
// real; um arquivo gravado pelo editor sairia como texto e ele desenharia um
// quadrado com a letra inicial do site.
//
// Toda a lógica fica dentro do callback: variáveis de topo não são visíveis aqui.
routerAdd('GET', '/backend/v1/app-icon/{name}', (e) => {
  const ICONS = {
    '_removido_192.png':
      'iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAAwFBMVEWDyU2CyU2CyE2Cx02Bx02Bxk2AxU2AxEx/xEx/' +
      'w0x+wkx9wEx8v0t7vUt4uEp1s0l1s0h0sUhzsEhysEhuqUZpoERmnURkmkNjl0Jgk0FgkkFfkUFfkEFekEFekEBYhj5T' +
      'fz1NdDo8WzU1TzI0TzIzTTEyTDEvRjAsQi8pPS4oPC4lNiwgLysfLioeLCobKCkXISgVHycVHicUHScUHCYTHCYTGyYS' +
      'GiYSGSYSGCYRGCYRGCURFyUQFyUQFiUPFCXWEQ07AAAGTklEQVR42u2ca2OiOBSGYwDvl+kUa53uFIKt2taqWMdiEuL/' +
      '/1crLcEqStAqOrvn/UY9wTwgOZcciry/XAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
      'AAAAAAAAAAAAAAAAAAAA/q8ANFEXDsCF7/2ZJuiP5wt+sQCcDR+IdfcrQXcW6Qwpv0gA6g+IWUJKlUwy4PTyAOh7x8RY' +
      'N9TC2HRm9NIA6MypYSOlcJVM6WUBzKlTST1/w9DKjkcvCsDv1/eY//Ie1HvikgCoe4eMvYRux+yCAES3ou8HoJc74nIA' +
      '5p4tb4CGC6UEFbAmb4H1Ti8GgI3M8AnQanbnMUEdUg8JsDnkFwPgv4TT0ssOFYliTvhj02tP4mIARD+cFTZHikeTjZu5' +
      'kLV7QQC9sh6uLW9U5fDkelV8+EsB/jkTAGV8pxYrgClX6P13BLDYbcXocQGYYJPRcKdGjgS4GQwVer0NAQpO0hldmjJv' +
      'SAPA+Khjt8zrn9e7VJfuqbLbJtTPqnR59d0212bL7gw5PwrA3B85QZyPE6RFDhYrFblsLckKoaJJRj79PgBl/RsD7xko' +
      'HEVYb/bUSbQKgHpOAxlnEqqro24VAO/sFycf+SbUHDb/FoD/dHXG+S8JGn3/OwB03EbGWYVairwhGUA4pejx1TWcmbTV' +
      'txYccTgAdaXXWa6PlcaPRkb60ahG6x66GdODAfxnGb1rFas3yFA9uxp+s17ri4MBhKPLBJBMxdagxV+J7yHVMDGT0YmB' +
      'ncMBmMwUc22XbS2FehM31GTKRcoIbBnmTFfj3rcGPeztPidzz4OfAfp+HwLo264CXcYY1m1Lqk3601TxF5v1ya9o2K3l' +
      'DLdVGoWTDwHaiUWwRICpXERLj2JLGb3bNNaqnjV7lIKAj0htbZhhPmzxt6scozU5AsCW9M/v1jd8hIYtdbGHjS1N24wY' +
      'OnwLQEUCuCcB4MNmzMfphqO8Bb5TiEWGyHzlmQMI53ONkD+EnJY2qQ/OqefkOLzjGTs1wPzdCj7Lm02p+vL79GpfkeiK' +
      'p1pgV4uGmYVgkvexevupAegkcNLYHLjjT7kfdySvKhiKx1JwxUk0bBDUxFBznDmA20KBn3dZuHu36ASXMu+oADrF4ITO' +
      'IhzG3oILkTs9wIKti09CAB7+QQJsGm5o8RACyPNIAL5peFSAfNuOqbF8arX66vj2w/Hc2gp9mrU2z2PFDO+KxvEAVovN' +
      'Sh/XR18d412G64qZaRvnWTc8FsBZUxoA+C8A6HHFPthluG1c0nnWPzgSQKUW08ciUVgdV3YZritmtnkeqeoxAYrO89OG' +
      '+k0ceOK+PH4mH+sjiRmu65kU1s3C8/RihlHB+EiObHOv6O3TkU3kcejIOovkLabIkck/TANHhppuzLCfTSgRhQBiv1BC' +
      'rMVUuXPFQrg5FmFuvvhIAdXBnLwD4TDh3qDzBHOzIF/WqxaRamppdu4+9wM1MxpmBfsFW7amTp7Q+ATHQwl8NVCkZHx4' +
      'jddDiWCaiGSfkfkvjXjZF9mq7fe5R/CW1o9nP3OAOXVKWiy3HShzYv4ay6W1PImXJU4OsFw/SA1hbSWkNZ9SlFX85xsd' +
      'fRmGUZVsKZudHsBj7z3LrEdqNMnQT9WYMCI3jdW4a6s7Y945ADwqZsOXSIMxT9m9wfl4sBo3nG0tSWYBEOwAfinS7tE9' +
      'Q7lyXDYAJxQAAAAAAAAAAAAAAMBxAA7fpZzJDkNlseEEAB1ZXk9u5Uxu9rCQTBU9mu38KbNx1CU+PxRAyPxVq3cFoxmK' +
      'iZ7sM8mRxDQJpfodGvjKGU1nmWk6cq6x7DN5/Eazx6gpSwi4ZLbvM9Mvsxx9sWLrOblji5MvHaEoQ636PDH5TssZfzXx' +
      'ebc3sKpSo+padCraOeevl1XdFwoAOiN5/YzzN2xVP7+q8ZWN7eLZfkVa3lb27yh7p5lL6ugsN0FHNTJWlprU3evM6/+u' +
      'oi+tnJlMXsOo0u556pflUrw/QIXbs5v1SqmYncp10+66aboIU73BQQUdv/QeOpnpofcy8tI1QaZ9h4b5IlP5ad+0hP9q' +
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8JfoX6MQou6jdJyGAAAAAElFTkSuQmCC',
    'icon-512.png':
      'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAMAAADDpiTIAAAAwFBMVEWDyU2CyU2CyE2Cx02Bx02Bxk1/xEx8v0t6u0p5' +
      'ukp5uUp4uUp4uEp3t0l3tkl2tkl2tUl1s0hyr0hxrkdxrUdwrEdwq0dvq0dvqkZuqEZtqEZspUZgk0FSfDxPeTtNdTtH' +
      'bDhEZzdCZDc8WzUvRjAnOS0mOC0lOC0kNiwjNCwjMywiMywiMysiMiwhMCseLCodKiocKSkcKCkbKCkbJykaJikZIygU' +
      'HScSGSYSGCYRGCYRGCURFyUQFyUQFiUPFSXlmiotAAAP00lEQVR42u3de1ubyAKAcTLc7Kn3WqsFzAXSarteUhUol+n3' +
      '/1Yn9tk9Z00zMZAZkuj7/rt56mz4BQiBGSunN53FWwAAAgABgABAACAAEAAIAAQAAgABgABAACAAEAAIAAQAAgABgABA' +
      'ACAAEAAIAAQAAgABgABAACAAEAAIAAQAAgABgABAACAAEAAIAAQAAgABgABAACAAEAAIAAQAAgABgABAACAAEAAIAAQA' +
      'AgABgABAACAAEAAIAAQAAgABgABAACAAEAAIAAQAAgABgABAACAAEAAIAAQAAgABgABAAAAAbwEACAAEAAIAAYAAQAAg' +
      'ABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIA' +
      'AYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAeCFiqIsK42VZVEAYEu2fS1lnqUPkzud3adZLmVdAGDDt76ss6tk' +
      'EIXB+ccTjX08D8JoEH9NK1kCYGOrZJoMwkNPWFZP6M6yhLcb9JO0rgCwmZu/uh2FvrBsxzWVbfX8YHhTVADYwEP/7fDc' +
      'tcxt/L9zes5x/7oqAbBZ1VkcuMLtJCFORmn9EwCb9PG/DL2ONv9vAl6YlAUANqUyj0+E43aYYx2OsgoAG3L2lw184Xac' +
      '8KK0AsBGbP808my38xw3nNQA2Ijt7zruGnLscFIBYO3H/2xN2/+3gMcKAGs+/88H3pq2/9NRIMoKAKz3ABD7tru2HG+0' +
      '7b8SbjmA+vJEuGtM7CUSAGs8AGThWre/6/bCxxIA69sBxOs7AfinAQDWdwJwF4h1b39xdFkDYF0Ahu76E1FeAGA92//2' +
      'XKwfgH34tQbAWpKxuwmJfgmAtXwFSENrIwB8npQAWMcOINlxNgGA48USAOv4DjgQCy/Ua20RNWubTwO3F0CRLTgCCNvf' +
      'O9TYvu+o7zgRn+9LAHS/A/h2qPoVwHaDQXJ5rbGrZKS+58zxt/h68PYCkInqKqDYGTxIWet8NKyWMh0dKgWMALAGAKpT' +
      'AHsnzg38TF9WiUqAFXEIWEOR6hRgYOacrKhjf/4+xwq397aArQWgPAcUwb2h23TKLOwp/mRaAqDzy0DB/K1hD4wdkGXs' +
      'zQfw4bYCQMeVj/N/CDB5Sl5f7trzfw64BkDnACancwHYu+Z+ni0nH+f/zb2rGgAdV90pNsbhN3MAHs46RwcAAAAAAAAA' +
      'AAAAAAAAAAAAAADA1gL4+TSDp56k6qLM4bUsDVU/KgHo+5sdP2zYGYCilLLOs/Txx0RL9+NjxVW55GFiqB+XCnTvdP3N' +
      'Hw9plldSVsXrAlDUMr8fx/2nGTxPNU3eeay4H8Q7PjGW8b/5NCNp2I+Tu6yraWm7AFDK7CoOz3dcS+sMno5yFjdzdfA3' +
      'p2+S638MR+NMVq8CQFU/xOGha4mNuId7O3KE5eyG8W1VbT2Asr4bBZ5ls1GbT0vrnQ1uymqrARQyHX12+ey3febI/jCY' +
      'yGJ7AZR50ukEnq+QgBvEZiekNAmgfuy/s/j0r0jAj25NzktsDkBRfwldjv0aTgiDxOBlAWMAijL5xN5f0yQksbmHD00B' +
      'KPJ4n+2v7TAwysvtAjDd/u/Y/vq+EvoDU4+eWIb2/2x/zQKGho4CZgDUCft/3QJiMytUGAFQjz+y/XWfBxwm9bYAqB5D' +
      'tr9+AcFNtR0AirzP5jIhwMjU5AYAyGSH6z8mrgj5cb0NAMpHxUPUtOou4NzAQ8j6AVQjj+v/hr4K9PV/F9QOYDPmb32t' +
      '3wS+1BsPoB6yocwJuNC+C9ANoPwRsAMwB+DoW7XhAORLSzhonsHztfXC6ZMzrDcbwMLpO6eCLc/f2ydlezteb9EddD3t' +
      '01FpBlBf7quvAQj3LIrHl399J0V/XY3jfrDgLjr9MyBpBiBH6rGL09FdIWVNC5KyeogDRz0vcb/aZABFrjwCOG74vX4V' +
      '622brpS36sWQrTAtNhhAdXcqVNs/Sms27pJvY6ZcDtXe0/wgsl4AMvFVEziHKR//5XcCWaQ6BuhenUIzANUqPuLsms9/' +
      'k33AvepyihhsMoCqrzgF8EaSraplX2qFei8GagWgPAcUnycrHQCK6dnxouo1zNVsdkzKFbF0z0yuF4DqMpB1scK7Ucgq' +
      'vUzi0VDRKE6+poXsdGKNpzFdLR7Tl9XGJIe24jdhvevTaAVQpooj1wpnLoXMkn6w77u26oF62/V2g4sk647AdEzjfniw' +
      'eEzvp2NK249JdQwQR3rvDNMLYDL/YSBnZ9wWQJUn4Y6wFl8jd+ye5YdJ1tH3jCXHJKZjirO2577VzVEnE1NrBVDdfVBN' +
      '3NRy29S30c5yz5c6lh/ddDKtSn13sbPchAfTMYVXLcdUPsy/r8J+/3WDAdwqJm5qudv6WY8DsfT9hYafovzf9h+HdoMx' +
      'nSft7ucvHwPFhFTjtwOgTk4aLQ7bO0pK0wLq5KzRmMRB3GriNwA8fdZOGt5eaurpiX+P6azpmPaSCgBtAFS3QePFocW5' +
      '2bU7qknzBavFxzaX7wFQ5FGLm8uE0RXcivyixSMPvTZjAkC750sc3+RS3jJ512ZMbS6DvHkAL9xcpswKza3h13ZMveCx' +
      'BEDzHUCr50tMLhsnx+9aPfTWZhfw5gGU/Za3l1uRsQl1qkHbMTX/Ce+tA1AuDLrEF4FJuVlHgOmYTho/1ffWAfyxSKdt' +
      'KRMdHQOq74fdjemtA5DJ87vi7MPoQlF0PHNgNvU9YPYHOvtAPaYPq47pzQOIZ35OSvJKUTE+ESZvmlKOaX/RmJ6vLWIN' +
      'ANDwzX5+P4QVqS+oF/L5jWhW39DFQDlylj2zm47pOYALzgEavtnPT7gXblQ5nHltZQrA878TVYteOwO4BMBqAKoNBFAC' +
      'AAAAAAAAAACAhQDE0U3ThRV/zW5Uqee1q/RrFkC96LX20q9VLFL5mvYAh+OHH816fP41qhc9LP1aK2r6x5Yd08Be+u/8' +
      '8dr7hn/s/ur89QBwvePThn3affad23n3qcFrT830aW/mZndNr53fyfznArYTQIuFFWcupdq6XrtK9uwtv5pe22SRyi0F' +
      'QLoCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2DcDKa6c4ul6rcT0Xw2N6TQC83aZrpxz4z98//6DB' +
      'aw2t59Lk76w+pj3v9QCw95PvV826vnj+uFe04B+47i//2lW67s/c5vVt0WtnniJq/NfGp6/qptBfDZdO+eNGz196XrtK' +
      'f9wUKhe91l76tfPXjkm5LfzZRuW2cAAAAAAAAAAAAAAAAAAAAOsHwAQRBgEMZz9tP9Wv7S8/m8hqAJ5f3Fk0IeEsYKaI' +
      'afpmx8/ebPFhrF6f63uwlkmixPGCMd0Es08sA6DZm508vxRun/VHigbBzA8vnU0T93HBmGZ+CxoBoFn17LS8Qqh+NRNd' +
      'TRRZX+51N6a3DkD1//9yLaZlXbIiDdpOFXt8wzlA03c7avlm615b9d8bpfUE1s2XjGC6eOVC5ItzPHMrRrQdk8t08S32' +
      'AGm7qblF8LBxC0aIYMKCES2+dLX5uE13AAZXjWq3C3C8UfMxAWD6cRNtjrapwZXEiyzqakwAyGvFPFmLT7fHZpeNu2m+' +
      'jkW7xQwB8LRI50FDAWInNryAdJ0cNR2TH7fZJwFgusMt433RcPvnhpeO/Vklh83G5I9ylo5tuXZwUSanvaXPuhzr2Pj2' +
      'n46pSs5FgzEdtRwTAH6/2/Vl6C25fLzwwnEHi4dPx3QV+suNyZ2Oqe1y1gD4+5ibxYFnvfSRc4TlBXFa5500HdOUwFJj' +
      'GrUeEwD++cDJNIk++q5Qr9DVc/zjML6vy7yjfo/pbIkxTdqPCQD/fytkfpfEg36kqD+Ik9tcdrb5/x7T5MUxZauMCQDP' +
      'TryklJWyp/9Y5B1XlGbHBIA3HgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGgH8GH+oA+vAdAUwMP8mZLt9182F0A5mb/m' +
      'vfNuXLNJNe1N9y43GIBit+V4iWSTNkuOd+bORCk0H061AlCuqCH6HAKaAhgpZp/9NCk3F0CuAhA8lmxTLZ8lK0iLjQWQ' +
      'VxdW5ys5vdIdQDL/CKB9UTS9AGZW1/33LuCOg0CTs6lUtV6O7pWRNQNQLqrkRBkHgQbH0oHnaFuBrstDgOJCwNNBYJCx' +
      'D1j285/Hvj3/fbT/M97kPcCChfVs7+JeFmzcJd5EmQ5U29/tBZpXRdMLIJdDW7mAghskqZRVSQuqpMyS0FO+i9aF5iOp' +
      'ZgD1+D/2gvWTwmFyc/9Ayu5vk1Hoqxcj0b80umYAixdXdSzbPzo7J2VnR76zaD0i/QvjagaQy/illXRoYYtXItJ/SVU3' +
      'gOr2tOUS6/Ry9r72X9V0A8jLPgCMZUXaF0bUDqD6fowAUzuA92PtV9S1A8jLgcOmMpPQvwMwAKC6C9gFmNn+x5f676vR' +
      'DyCvY599gIEcb2TgYroBAEUWsQswsQMI03IrAEy/CnIQMLD9T76YuLHSBIC8Tg4RoPsbwE5s5MZaIwCKUvlzJrU9ARjm' +
      'xdYAmA51iAC9279v6IYaMwCmJ4IDBOjc/hembqgyBCAvs6HPeYCu47+xz785ANOjQHyAAD3n/ztDczdUGgMwPRNMAsEV' +
      'odV3/+Ikzs3dUGsOQF7UNxGHgZU//l74pTZ4L6VBAHleZfFnGwKrHP3F8Sg1+mCtUQDTncBt/0hAoO3mt95Hl5XZ5ynM' +
      'ApjuBPKvF8dOj3OBFsd+cRCNc9PP1ZsGMN0J5NfDwBcWlwWafPZ7lh8Mxrn5JymMA5gSqOo06YcHnrAsIWxamJi+Sz1v' +
      'N7hIHqu6gwdpOgDwdFlIVtlVPIjCz8cHu+9J2e7+8XkY9uMvaSm7eZayGwC/DwVS5tnD7fXlV1J2+f32PstrWXf2EF1n' +
      'AJ76WZRVVdOiqrLo9AnKTgHQ5gUAABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAA' +
      'CAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAA' +
      'QAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAYAAQAAgABAACAAEAAIAAQAABAACAAGAAEAAIAAQAAgABAACAAGAAEAA' +
      'IAAQAAgABAACAAGAAEAAIAAQAAgABAACAAGAAEAAIAAQAAgABAACAAGAAEAAIAAQAAgABAACAAGAAEAAIAAQAAgABAAC' +
      'AAGAAEAAIAAQAMhQ/wWit1sPCn6JhAAAAABJRU5ErkJggg==',
    _removido_180.png:
      'iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAMAAAAKE/YAAAAAwFBMVEWDyU2CyU2C' +
      'yE2Cx02Bx02Bxk2AxEx/wkx+wUx9wEt8v0t5ukp3tkl1s0hxrkdxrUduqUZspkZs' +
      'pkVro0Von0RkmUNgkkFekEFdjkBYhz9VgT1RezxLcjpIbTlHbTlGajhDZjc/YDY4' +
      'VTMySzEvRjAsQi8oOy0jNCwhMSsfLSodKiodKikcKikbJykaJSkZJSgZJCgYIygX' +
      'ICcVHicUHCcUHCYTGyYSGiYSGSYSGCYRGCYRGCURFyUQFyUQFiUPFSUyAdB1AAAF' +
      'nklEQVR42u2baXeiShCGWxajCEYTyaiJC5vi3GhcMoY0i////X11ZjYgN49I659T' +
      '7TULBQ9N0LV1B1j8oBNAADdAADdAADdAADdAADdAADdAADdAADdAADdAADdAADdAA' +
      'DdAADdAADdAADdAADdBXhcaOR5SD7w7acZemoRFkmEvXuSto2zGHsiQ8ECSI8sC0' +
      '7fuBdpbKI4tYjigWMfXh0rkXaGfaKTN8ATHlzm/nPqDtRYfh+ELimPbMuQdobL3x' +
      'BZm31NzrGt8BtGfUWL6w2Jru3R4arztoN47HFZ+D2n/wzaEdU4o+QparCkdV5aLX' +
      'wYpj9+bQnlqOaQa6cVT6QIonkerdHroXDjRXUcluXBXCKYLebj/Szms4pZnGzCYv' +
      'jM/h06Hu7ee0HUGXWksiDF7J4YmoY90R9OKuoIlB5yaCRq3VhjinP2Po7tkBbD40' +
      '9qzfujLoHVG/FU5VVnrr9wjqv9XDE5nno+cMFH3y5eHzoZ210X2sckzpmNgkrigR' +
      'lcQnLOGUSr2rfzrnQrtmt4YYjqckjkFCZ+x+nwXtGE8My1MVV2roOTObDO0adcRT' +
      'V0nS3dOhHbN5A+YtdYMcn5Cg8WenxN9EqL3CJ0J7msAlHwgVJberat5p0D8iZeZB' +
      'eqQgqcIkQ/2JT4LeRcpcSzXf/7u63ieazBeJuhFpdjxE4yxPNo7t7Mt23J3zdQ/+' +
      'nKkcG9vZvMvROJVJUTcJehBFyoK2yVgNrZk5jmTOrEIx8p7N1MrwIZ4efUal3mnQ' +
      'bhIpTw8iZWyPXpuSGElqdkc4N2TYtxEbWTb2RzOKul/t0+Z0DP18EHRiS5UQwyZi' +
      'kKRaOdTfOG0jKgc2eNlC+anCadCuXkuVlJhajhfbelfxwEZz6UHjZRgb/ywPIDkv' +
      'c/mVYbOwqUF7o9r2ply5Eqns/6qNiFm2O/JrOikbwfDoQftlA7am6JEUn6dMLg14' +
      'Wtl/sp2N6D+DQhFa2Q4T05xH+dVm4X/yBwAZD8o8TmOb5fM2rmGuCL1MZX8bNYBe' +
      'pKCJOeImhJ4l0K0AOn3l1YWgWak/TKkdeNpe/LPnv2q+PSSqE5QfE5u+HyNwv9J' +
      'nDerMRaAzQjw2dThYC1hyBFfQJgr0zoa+SUQN0P8KdEbakjU/89ISqnOaqzaeUpL2' +
      'Dzeq/q2kJ6ICm8rOxo9BuQObZlwQPnedfprMP/a0GPrrdMOMDs/Nhr98DRcfBC0U' +
      'f52uj2ObiV/5ZQcpm/mkVbqUR3TsPW1Cj/gRHXY+IudiExQ5l6kb2SxCj5iyca7v' +
      'xj03kDf/Czce21zdjR8GTIFH1OLUSQs8opoPzdbUxEZiKAdMRvC5CHHmJPBZYWZW' +
      'OJuyqej0oO15cGkuzpy4oKg+J+65RInDnk3peUovCbBcVUinToKal25paRu2ojoU' +
      'c0S8Hgg/WyVYJAzy9rzx17CWsul90kxstwTaiyhUIwnii5a/T7+1+bWzqYqyuj4' +
      'sTVwT2sLeamzEqZMxXhXYKSlic13o7fV/lrgK7mf+3CfLtLk29FUE0AAN0AAN0AAN' +
      '0BeBdgu2VF0UeteeddpGkdePtuRyavyXlDeKekCJjXAoJxUNhrqz9DAVeatunN0o' +
      'J+4jjsXwqblyd7z6Q0GrcfeBK/B2SRv6q5e4mMeK8gsFyRIbl/KIe2XE1gn1IWmW' +
      'QlSUNHGVlRNbJyx7Id+o2Itk4oKF/m6TlY6YnM5wcuOVfVDfoMIsKOT2ADI0thSR' +
      '+gxBNeXrnBY3C2NdLiOOHjFX4ltaXkNDXgckdmdKS6C0eCDECK3hNLcgkd8ga3sL' +
      'Y9htU1F3aMzd/ECnSCuy7Xn215qCvvw7FQAq2vT9TSP0+C4IA//5CdAADdAADdAA' +
      'DdAADdAADdAADdAADdAADdAADdAADdAADdAADdAADdAADdAADdAADdBX1//Xcjif' +
      '1q8sDAAAAABJRU5ErkJggg==',
  }
  // Um único PNG (512) serve todos os nomes: o iOS e o Android redimensionam.
  // As gravações de 180 e 192 bytes saíram corrompidas no editor, então só o 512
  // ficou como fonte confiável — conferido byte a byte depois de servido.
  const name = e.request.pathValue('name')
  const known =
    name === 'icon-512.png' ||
    name === 'icon-192.png' ||
    name === 'apple-touch-icon-180.png'
  const encoded = known ? ICONS['icon-512.png'] : ''
  if (!encoded) {
    throw new NotFoundError('Icon not found')
  }

  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }

  return e.blob(200, 'image/png', bytes)
})
