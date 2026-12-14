# V9.11 · Cobertura de auditoria das rotas

Base de revisão `684747e`. O inventário cobre 101 declarações explícitas de POST, PUT e DELETE nos 40 módulos de rotas. Inclui o prefixo de mobile push e as rotas internas de conferência. A contagem exclui GET, o atendimento genérico de SIP Trace, WebSocket e rotinas em segundo plano.

**Transacional** indica que o caminho de escrita usa o mecanismo de auditoria na transação do banco. A garantia depende do usuário autenticado, da conexão e das tabelas usadas. Ainda é preciso testar cada fluxo, incluindo as coleções filhas e casos de erro. **Revisar** identifica rotas sem confirmação desse mecanismo na inspeção inicial. Algumas têm auditoria observacional, outras são operações internas ou de sessão. A coluna de efeito indica o foco da revisão.

| Operação | Módulo | Auditoria | Efeito principal |
|---|---|---|---|
| `PUT /admin/audit/retention` | admin-audit.js | Transacional via serviço | MariaDB |
| `POST /admin/tenant-links` | admin-tenants.js | Revisar | MariaDB |
| `DELETE /admin/tenant-links` | admin-tenants.js | Revisar | MariaDB |
| `POST /admin/users` | admin-users.js | Revisar | MariaDB |
| `POST /admin/users/:id/delete` | admin-users.js | Revisar | MariaDB |
| `POST /admin/users/:id/role` | admin-users.js | Transacional | MariaDB |
| `PUT /admin/users/:id` | admin-users.js | Transacional | MariaDB |
| `POST /audios/:tipo` | audios.js | Revisar | MariaDB e arquivos |
| `PUT /audios/:audio_identifier` | audios.js | Revisar | MariaDB |
| `DELETE /audios/:audio_identifier` | audios.js | Revisar | MariaDB e arquivos |
| `POST /audit-log` | audit.js | Revisar | Sessão ou registro legado |
| `POST /ramal-auth/login` | auth-web.js | Revisar | Sessão ou registro legado |
| `POST /ramal-auth/refresh` | auth-web.js | Revisar | Sessão ou registro legado |
| `POST /ramal-auth/logout` | auth-web.js | Revisar | Sessão ou registro legado |
| `POST /auth/login` | auth.js | Revisar | Sessão ou registro legado |
| `POST /auth/logout` | auth.js | Revisar | Sessão ou registro legado |
| `POST /blacklist` | blacklist.js | Transacional | MariaDB |
| `PUT /blacklist/:destino/:regra/:tipo` | blacklist.js | Transacional | MariaDB |
| `DELETE /blacklist/:destino/:regra/:tipo` | blacklist.js | Transacional | MariaDB |
| `POST /clientes` | clientes.js | Revisar | MariaDB |
| `PUT /clientes/:id` | clientes.js | Transacional | MariaDB e AMI |
| `PUT /clientes/:id/configuracoes` | clientes.js | Transacional | MariaDB |
| `DELETE /clientes/:id` | clientes.js | Revisar | MariaDB e AMI |
| `POST /conferencias-controle/:tipo/:id/mute` | confbridge-controle.js | Revisar | Operação de telefonia ou integração |
| `POST /api/internal/conferencias/temporaria` | conferencia-internal.routes.js | Revisar | Operação de telefonia ou integração |
| `POST /conferencias-softphone/mute` | conferencia-softphone.js | Revisar | Operação de telefonia ou integração |
| `POST /conferencias-softphone/convidar` | conferencia-softphone.js | Revisar | Operação de telefonia ou integração |
| `POST /conferencias-softphone/temporaria` | conferencia-softphone.js | Revisar | Operação de telefonia ou integração |
| `POST /conferencias` | conferencia.js | Transacional | MariaDB |
| `PUT /conferencias/:id` | conferencia.js | Transacional | MariaDB |
| `DELETE /conferencias/:id` | conferencia.js | Transacional | MariaDB |
| `PUT /config-geral/:chave` | config-geral.js | Transacional | MariaDB |
| `POST /admin/diagnostics/alerts/:id/ack` | diagnostics.js | Revisar | Diagnóstico, estado local ou canal externo |
| `PUT /admin/diagnostics/notification-settings` | diagnostics.js | Revisar | Diagnóstico, estado local ou canal externo |
| `POST /admin/diagnostics/notifications/:id/read` | diagnostics.js | Revisar | Diagnóstico, estado local ou canal externo |
| `POST /admin/diagnostics/notifications/test` | diagnostics.js | Revisar | Diagnóstico, estado local ou canal externo |
| `POST /admin/diagnostics/notification-baileys/connect` | diagnostics.js | Revisar | Diagnóstico, estado local ou canal externo |
| `POST /admin/diagnostics/notification-baileys/disconnect` | diagnostics.js | Revisar | Diagnóstico, estado local ou canal externo |
| `POST /filas/:name/agentes` | fila-agente.js | Transacional | MariaDB e verificação AMI separada |
| `DELETE /filas/agentes/:id` | fila-agente.js | Transacional | MariaDB e verificação AMI separada |
| `PUT /filas/agentes/:id` | fila-agente.js | Transacional | MariaDB e verificação AMI separada |
| `POST /filas` | fila.js | Revisar | MariaDB e AMI |
| `PUT /filas/:name` | fila.js | Transacional | MariaDB e AMI |
| `DELETE /filas/:name` | fila.js | Transacional | MariaDB e AMI |
| `PUT /filas/:name/ativo` | fila.js | Revisar | MariaDB e AMI |
| `POST /firewall` | firewall.js | Revisar | MariaDB e firewall |
| `DELETE /firewall/:id` | firewall.js | Revisar | MariaDB e firewall |
| `PUT /horario-ramais/:regra/membros` | horario-ramais-membros.js | Transacional | MariaDB |
| `POST /horario-ramais` | horario-ramais.js | Transacional | MariaDB |
| `PUT /horario-ramais/:regra` | horario-ramais.js | Transacional | MariaDB |
| `DELETE /horario-ramais/:regra` | horario-ramais.js | Transacional | MariaDB |
| `POST /ia` | ia.js | Transacional | MariaDB |
| `PUT /ia/:id` | ia.js | Transacional | MariaDB |
| `DELETE /ia/:id` | ia.js | Transacional | MariaDB |
| `POST /ia-voices` | ia.js | Transacional | MariaDB |
| `PUT /ia-voices/:id` | ia.js | Transacional | MariaDB |
| `DELETE /ia-voices/:id` | ia.js | Transacional | MariaDB |
| `POST /integracoes` | integracoes.js | Transacional | MariaDB |
| `PUT /integracoes/:id` | integracoes.js | Transacional | MariaDB e possível encerramento Baileys |
| `DELETE /integracoes/:id` | integracoes.js | Transacional | MariaDB e possível encerramento Baileys |
| `POST /integracoes/:id/baileys/conectar` | integracoes.js | Revisar | Sessão ou envio externo |
| `POST /integracoes/:id/baileys/desconectar` | integracoes.js | Revisar | Sessão ou envio externo |
| `POST /integracoes/:id/baileys/testar` | integracoes.js | Revisar | Sessão ou envio externo |
| `POST /api/internal/cdr-updated` | interno.js | Revisar | Operação de telefonia ou integração |
| `POST /api/internal/fallback-whatsapp` | interno.js | Revisar | Operação de telefonia ou integração |
| `POST /api/internal/web-hook-whatsapp` | interno.js | Revisar | Operação de telefonia ou integração |
| `POST /api/internal/mobile-push/test-call` | interno.js | Revisar | Operação de telefonia ou integração |
| `POST /api/internal/conferencias/convidar` | interno.js | Revisar | Operação de telefonia ou integração |
| `PUT /api/mobile-push/devices` | mobilePush.js | Revisar | MariaDB |
| `DELETE /api/mobile-push/devices/:deviceId` | mobilePush.js | Revisar | MariaDB |
| `POST /pesquisa-satisfacao` | pesquisa-satisfacao.js | Transacional | MariaDB |
| `PUT /pesquisa-satisfacao/:id` | pesquisa-satisfacao.js | Transacional | MariaDB |
| `DELETE /pesquisa-satisfacao/:id` | pesquisa-satisfacao.js | Transacional | MariaDB |
| `POST /ramais` | ramal.js | Revisar | MariaDB e AMI |
| `POST /ramais/lote` | ramal.js | Transacional | MariaDB e AMI |
| `PUT /ramais/:endpoint_id` | ramal.js | Transacional | MariaDB |
| `DELETE /ramais/lote` | ramal.js | Transacional | MariaDB e AMI |
| `DELETE /ramais/:endpoint_id` | ramal.js | Transacional | MariaDB e AMI |
| `POST /ramais/generate-password` | ramal.js | Transacional | MariaDB |
| `POST /regra-horario` | regra-horario.js | Transacional | MariaDB |
| `PUT /regra-horario/:regra_identifier` | regra-horario.js | Transacional | MariaDB |
| `DELETE /regra-horario/:regra_identifier` | regra-horario.js | Transacional | MariaDB |
| `POST /regras` | regras.js | Revisar | MariaDB |
| `POST /regras/predefinidas` | regras.js | Revisar | MariaDB |
| `PUT /regras/:id` | regras.js | Transacional | MariaDB |
| `DELETE /regras/lote` | regras.js | Transacional | MariaDB |
| `DELETE /regras/:id` | regras.js | Transacional | MariaDB |
| `POST /roteamento` | roteamento.js | Transacional | MariaDB |
| `PUT /roteamento/:numero` | roteamento.js | Transacional | MariaDB |
| `DELETE /roteamento/:numero` | roteamento.js | Transacional | MariaDB |
| `POST /tenants` | tenant.js | Revisar | MariaDB |
| `POST /troncos` | tronco.js | Revisar | MariaDB e AMI |
| `PUT /troncos/:pjsip` | tronco.js | Transacional | MariaDB e AMI |
| `DELETE /troncos/:pjsip` | tronco.js | Transacional | MariaDB e AMI |
| `POST /uras/:ura_identifier/opcoes` | ura-opcoes.js | Transacional | MariaDB |
| `PUT /uras/:ura_identifier/opcoes/:id` | ura-opcoes.js | Transacional | MariaDB |
| `DELETE /uras/:ura_identifier/opcoes/:id` | ura-opcoes.js | Transacional | MariaDB |
| `POST /uras` | ura.js | Revisar | MariaDB |
| `PUT /uras/:ura_identifier` | ura.js | Transacional | MariaDB |
| `DELETE /uras/:ura_identifier` | ura.js | Transacional | MariaDB |
| `PUT /uras/:ura_identifier/ativo` | ura.js | Transacional | MariaDB |

## Pontos de homologação

- Horários de ramais usam uma transação por envio do formulário. Omitir a coleção na edição preserva vínculos. Enviar uma lista vazia os remove. Testar renomeação, substituição sem mudar a quantidade e remoção no tenant de teste. Validar rollback e concorrência em MariaDB isolado. Verificar também vínculos órfãos na exclusão individual e em lote de ramais.
- Agentes de fila têm chave única por cliente, fila e interface. A inclusão, a remoção e a prioridade geram um evento transacional referente ao MariaDB. Após o commit, uma consulta QueueStatus com ActionID próprio verifica presença e prioridade ou ausência. Um segundo evento `queue_members.verify` registra a confirmação ou o resultado não verificado em regime de melhor esforço. Se a consulta completa divergir, há uma tentativa de correção condicionada à releitura do banco. Timeout não confirma remoção. A serialização é local ao processo e não há fila durável de novas tentativas. Homologar com fila isolada, incluindo reconexão, prioridade zero e falha parcial.
- O CRUD de integrações compara a configuração do provedor sem gravar os valores ou o resumo criptográfico na auditoria. O encerramento local do Baileys ocorre após o commit e pode falhar separadamente. Validar preservação de credenciais e vínculos de DIDs em ambiente isolado. Não enviar mensagens durante testes sem destinatário autorizado.
- As operações com AMI, arquivos, firewall e canais externos precisam de tratamento próprio para falhas depois do commit. Uma confirmação da transação cobre apenas o banco.
