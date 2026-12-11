# Piloto independente de GPS

Este ambiente roda com Node.js 24 e SQLite, no computador para USB ou em uma VM independente para HTTPS. A candidata HTTPS pública continua sendo a demonstração. No endereço do backend autenticado, as rotas comerciais de Operação, Presidente, Proprietário, Fiscal, Motorista e TV mostram o mapa de GPS real com a identidade Interliga Coop. As permissões e a consulta de posições são aplicadas no servidor.

## Computador e Android 16 via USB

Abra o PowerShell na pasta da candidata extraída. Use a depuração USB apenas para a sessão de homologação. O computador precisa permanecer ligado. A instalação é do APK assinado para teste.

```powershell
node infra-real/setup.mjs setup-privado.json
node infra-real/server.mjs setup-privado.json
```

Guarde o arquivo de configuração em pasta privada. Ele contém senhas geradas para este piloto. O servidor armazena hashes de senha. O arquivo de configuração com as senhas iniciais permanece no caminho que você escolheu. Na próxima inicialização com o mesmo banco, basta executar `node infra-real/server.mjs`.

Em outro PowerShell, com o telefone conectado e a autorização de depuração USB aceita no aparelho:

```powershell
$adb = "$env:LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
& $adb devices -l
& $adb install -r "C:/caminho/interliga-coop-motorista-homologacao.apk"
& $adb reverse tcp:8741 tcp:8741
```

- No computador, abra `http://127.0.0.1:8741`. Entre como `proprietario` com a senha gerada, autorize um turno atual para veículo `PILOTO-01` e usuário `motorista`, e saia. Entre como `operacao` ou `tv` para monitorar.
- No telefone, abra **Interliga Coop Motorista**. Mantenha `http://127.0.0.1:8741`, informe a conta `motorista` e a senha gerada, toque em **Iniciar transmissão GPS** e conceda localização precisa e notificações.
- Em local com visão do céu, confira no computador o prefixo, as coordenadas, a precisão e a hora. O mapa de fundo é opcional. Ativá-lo requisita imagens da região ao OpenStreetMap. Faça o teste de movimento a pé ou como passageiro. Registre uma leitura com a tela bloqueada e compare os horários.
- Para ensaiar interrupção, execute `& $adb reverse --remove tcp:8741` após a primeira posição. Sem encerrar a coleta, aguarde uma nova amostra e execute `& $adb reverse tcp:8741 tcp:8741` antes do fim do turno. Verifique horários e duplicidades. Encerre o teste pelo botão **Parar transmissão**.

## Limites da homologação

- O APK mantém serviço de localização em primeiro plano com notificação enquanto a tela pode estar bloqueada. Uma interrupção de rede dentro do turno aciona fila privada local e novas tentativas. O aplicativo para ao expirar a sessão ou o turno. Após parada forçada, reinício ou morte do processo, a retomada exige abrir o aplicativo e autenticar novamente.
- O modo USB testa a interrupção da conexão com o servidor. Para homologar perda de rede móvel e reconexão sem USB, hospede o servidor independente atrás de HTTPS. HTTP do APK fica limitado ao endereço de loopback para o ensaio USB.
- O servidor mantém os seis perfis nos painéis autenticados de GPS. O ambiente demonstrativo permanece separado. Filas, cobrança e fiscalização administrativa ainda ficam fora do backend de GPS.
- O APK 0.2 verifica a autorização no servidor a cada minuto enquanto houver conexão. Após dois minutos sem confirmar a autorização, suspende novas amostras até reconectar. Uma revogação confirmada encerra a coleta e descarta o saldo local da fila; o vencimento do turno também encerra a coleta no aparelho. Próximo ao ponto de controle do turno, o intervalo-alvo é 5 s; em movimento, 15 s; parado, 45 s. O Android pode atrasar as leituras em função do aparelho, do GPS e da energia.
- Amostras idempotentes são aceitas na janela do turno. A posição antiga ou de turno encerrado aparece como última posição conhecida. A retenção local do servidor é de 24 horas. Dados são recebidos de um cliente autenticado, sem atestado de integridade de hardware. Este piloto não deve fundamentar penalidades.
- Antes de acesso remoto real, são necessários TLS no proxy, provisionamento e recuperação de contas, auditoria persistente, revisão de retenção, operação e backup. Por padrão, o servidor escuta apenas em loopback.

## VM independente e ensaio por rede móvel

O pacote inclui Dockerfile, Compose e Caddy. Antes de usar, obtenha autorização para uma VM gratuita e um hostname exclusivo, aponte o hostname para a VM e permita TCP 80/443. Configure `GPS_HOSTNAME` com o hostname real e mantenha o arquivo inicial de contas em pasta privada.

```sh
export GPS_HOSTNAME=HOSTNAME_DO_PILOTO
node infra-real/setup.mjs setup-privado.json
docker compose -f infra-real/compose.yaml build gps
docker compose -f infra-real/compose.yaml run --rm -T --no-deps gps node infra-real/server.mjs --bootstrap - < setup-privado.json
docker compose -f infra-real/compose.yaml up -d
```

Antes do ensaio físico, acesse o HTTPS pelo navegador e abra uma sessão autenticada de Operação. Autorize um turno curto no perfil proprietário, com sentido e chegada programada, e configure o host HTTPS no Android. Retire o USB e desligue o Wi-Fi. Use somente os dados móveis com o telefone guardado durante o deslocamento. Confira pontos válidos com a tela bloqueada, interrompa e retome os dados móveis dentro de dois minutos e confirme reenvio único. Em seguida, encerre o turno pelo painel e confira se cessam as amostras e se o marcador passa a fora de turno. Faça em outra sessão um teste de expiração local sem conexão.
