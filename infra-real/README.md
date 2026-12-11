# Piloto independente de GPS

Este piloto roda no computador com Node.js 24 e o banco SQLite local. A candidata HTTPS continua sendo a demonstração comercial. O APK usa identidade própria e envia somente ao servidor informado no aplicativo. O painel do piloto exige conta individual inclusive para TV. As permissões e a consulta de posições são aplicadas no servidor.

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
- O servidor mantém os seis perfis no painel de GPS. As telas da demonstração comercial permanecem independentes. Este piloto não sincroniza filas, cobrança e fiscalização administrativa do ambiente comercial.
- Amostras idempotentes são aceitas na janela do turno. A posição antiga ou de turno encerrado aparece como última posição conhecida. A retenção local do servidor é de 24 horas. Dados são recebidos de um cliente autenticado, sem atestado de integridade de hardware. Este piloto não deve fundamentar penalidades.
- Antes de acesso remoto real, são necessários TLS no proxy, provisionamento e recuperação de contas, auditoria persistente, revisão de retenção, operação e backup. O servidor deste pacote escuta apenas em loopback.
