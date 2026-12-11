# Interliga Coop · piloto Cloudflare Free

O Worker tem seu próprio endereço HTTPS, banco D1, autenticação e painéis reais. A demonstração estática de 30 veículos continua no endereço da candidata e mantém seu armazenamento demonstrativo. A interface compartilhada consulta o estado real a cada 15 segundos e mantém o login separado.

## Implantação permanente sem faturamento

Use uma conta autenticada no plano **Workers Free**. Crie somente o D1 dedicado ao piloto e copie o identificador para cloudflare/wrangler.toml, a partir de wrangler.example.toml. Os identificadores de limite de frequência no exemplo devem ser exclusivos na conta. Mantenha um hostname workers.dev independente. Os comandos pressupõem uma conta autenticada e preservam o plano gratuito.

```sh
node cloudflare/prepare.mjs
npx wrangler d1 create interliga-coop-piloto-gps
# Configure cloudflare/wrangler.toml com o database_id do banco recém-criado.
npx wrangler d1 migrations apply DB --remote --config cloudflare/wrangler.toml
node cloudflare/provision.mjs /pasta-privada/credenciais.json /pasta-privada/contas.sql
npx wrangler d1 execute DB --remote --file /pasta-privada/contas.sql --config cloudflare/wrangler.toml
npx wrangler deploy --config cloudflare/wrangler.toml
```

Guarde arquivos de credenciais, SQL de contas e coordenadas em local privado. As senhas são geradas com 192 bits de entropia. O D1 guarda apenas o digest da senha e da sessão. O acesso individual usa oito contas iniciais: os seis papéis comerciais e dois motoristas adicionais. Para operação contratada, revise MFA, recuperação de credenciais, auditoria e política de acesso.

Antes de autorizar um turno real, confirme em **Workers & Pages → Triggers** que o cron está ativo, confira o plano gratuito e faça os ensaios de escopo, cancelamento do turno e exclusão automática com base fictícia descartável. O piloto depende da rotina de limpeza para descarte físico.

## Limites

- O D1 recusa um quarto veículo cadastrado. O teto é de 3.000 pontos únicos aceitos por veículo por dia UTC, aplicado no banco. Reenvios idênticos não consomem novo ponto. Ao atingir a cota, o servidor responde HTTP 429.
- Retenção entre 1 e 24 horas via RETENTION_HOURS, com padrão de 24 h. Após a janela, posições ficam invisíveis na API e o cron exclui em lotes de até 500 registros a cada cinco minutos.
- O painel de Operação e Presidente mostra o consumo do dia por veículo e sinaliza uso a partir de 80%. Acompanhe os contadores reais de requisições, CPU e linhas gravadas no painel da Cloudflare.
- Os limites de frequência da Cloudflare por localização são aproximados. O teto de pontos no banco é distinto. O provedor pode negar requisições se esgotar a cota gratuita.
- Estimativa conservadora para três veículos: 9.000 pontos, 1.440 verificações de turno e 12.480 consultas de seis painéis e cotas em 8 h, aproximadamente 22.920 solicitações/dia antes de logins e novas tentativas. Inserções, índices, contadores e expiração podem somar na ordem de 81 mil linhas gravadas/dia em carga contínua próxima ao teto. Verifique as métricas na implantação. A capacidade deste piloto é de três veículos no total.

## Ensaio físico exclusivamente por rede móvel

Instale o APK 0.2 homologação. No Android, retire o USB e desligue o Wi-Fi. Aceite iniciar a coleta somente após abrir a URL autenticada workers.dev no computador, confirmar o cron e autorizar um turno curto no perfil Proprietário. No aplicativo, use a URL HTTPS do Worker e a conta individual do motorista. Confirme posição recente, movimento e tela bloqueada. Interrompa e retome os dados móveis em até dois minutos para observar a fila e o reenvio. Encerre o turno no painel. Confira ausência de novas posições e, em outro turno, a suspensão durante perda prolongada. Use exclusivamente o endereço autenticado do Worker para enviar coordenadas.
