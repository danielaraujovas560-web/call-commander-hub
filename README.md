# Call Commander Hub

Painel web do PABX Virtual para administrar e monitorar uma operação de telefonia Asterisk. O painel separa os acessos de administração e de clientes e usa o `pabx-agent` para consultar dados e executar operações no PABX.

## Funcionalidades

- Gestão por cliente de ramais, troncos, filas e agentes, URAs, áudios, roteamento e regras de horário.
- Webphone integrado com JsSIP e WebRTC, além de APIs de autenticação, agenda e conferências para o Softphone.
- Conferências com monitoramento de participantes, convites e controle de microfone no ConfBridge. O Softphone pode consultar quem está em uma sala interna ativa antes de entrar.
- Relatórios de chamadas com exportação de CDR geral e por fila, conforme os módulos habilitados para o cliente.
- Auditoria de operações, diagnóstico de telefonia, SIP Trace e exportação de métricas.

## Arquitetura

| Componente | Responsabilidade |
| --- | --- |
| Painel web | React, TypeScript e TanStack Start. O Nitro gera o servidor Node.js a partir do build do Vite. |
| `pabx-agent/` | API Express que integra o painel ao MariaDB e ao Asterisk por AMI e ARI. Também atende rotas e WebSockets do Softphone. |
| MariaDB | Dados de telefonia, cadastros, vínculos de acesso e auditoria usados pelo agente. |
| Asterisk e Core | Serviços da instalação do PABX. O Asterisk executa as chamadas, e o Core atende fluxos de telefonia via FastAGI. |
| Nginx | Entrada HTTPS e WSS para o painel e para as rotas públicas necessárias ao Softphone. |

O servidor do painel assina as requisições ao agente com HMAC. O agente valida as sessões JWT e aplica as regras de acesso ao tenant. As rotas diretas do Softphone seguem o escopo da sessão de ramal.

## Desenvolvimento

Use Node.js 22.13 ou superior na linha 22, ou Node.js 24, com suporte a `node:sqlite`. Use Bun para instalar as dependências do painel e npm para as do agente. Os fluxos de telefonia precisam de um ambiente DEV com MariaDB preparado, Asterisk e as credenciais correspondentes.

Na raiz do repositório:

```bash
bun install --frozen-lockfile
npm --prefix pabx-agent ci
cp -n .env.example .env
cp -n pabx-agent/.env.example pabx-agent/.env
```

Configure o endereço do agente DEV em `PABX_AGENT_URL` no painel e ajuste a porta correspondente no agente. `JWT_SECRET` e `PABX_AGENT_SECRET` devem coincidir entre os dois processos dentro do mesmo ambiente. Preencha as configurações de MariaDB, AMI, ARI e WSS no [exemplo do agente](pabx-agent/.env.example). Mantenha os segredos nos arquivos locais ou no ambiente dos serviços.

Com a configuração DEV pronta, execute em terminais separados:

```bash
cd pabx-agent
npm start
```

```bash
bun run start
```

O comando do painel serve a aplicação em `http://127.0.0.1:8082`. O arquivo de exemplo do agente usa a porta `8787`. Neste projeto, o DEV usa a porta `8788`.

## Build e verificações

Na raiz do repositório:

```bash
bun run build
bun run lint
node --test pabx-agent/services/access.test.js pabx-agent/middleware/hmac.test.js
```

O build do painel gera `.output/server/index.mjs`, que pode ser iniciado com `node .output/server/index.mjs` no ambiente configurado.

Para homologar mudanças de telefonia no DEV, confira o registro de um ramal de teste, o áudio nos dois sentidos e o fluxo específico da alteração. Em conferências, valide a consulta de participantes, os eventos do monitor e o isolamento entre tenants.

## Fluxo de entrega

Faça as mudanças em uma branch, publique o commit e atualize o checkout DEV com `git pull --ff-only`. Rode as verificações do componente alterado. Quando a mudança exigir recarregar o agente, reinicie apenas o `pabx-agent-dev.service` e confira o estado e os logs. Produção, Asterisk e Core seguem seu próprio processo de mudança.

## Documentação complementar

- [Variáveis do painel](.env.example) e [variáveis do agente](pabx-agent/.env.example)
- [Notas históricas sobre migração de banco](MIGRAR-PARA-SEU-BANCO.md)
- [Notas históricas sobre o layout compacto](LEIA-ME.md)
