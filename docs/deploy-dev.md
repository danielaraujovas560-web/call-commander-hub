# Deploy do frontend DEV

Procedimento verificado com o commit `9217979263dd0a74b808c4002b58b95b1f9639f9`.

## Ambiente

- Checkout remoto `/home/daniel/call-commander-hub-dev`.
- Branch `feat/diagnostics-center`.
- Frontend `https://pabxvirtualdev.duckdns.org`, servido pelo Vite em modo desenvolvimento na porta `8082`. O script `bun run start` executa `vite dev --port 8082`.
- A publicação verificada ocorreu pela atualização dos arquivos do checkout, com recarga automática do Vite. O DEV não tinha `.output`, e a consulta de unidades systemd DEV não identificou um serviço dedicado ao frontend.

## Publicação

1. No clone local, instale as dependências quando necessário, execute `bun run build` e as verificações relevantes. Publique o commit autorizado e anote o SHA completo.
2. Com autorização de deploy, execute os comandos abaixo pelo MCP do PABX Virtual, substituindo `<SHA_ESPERADO>` pelo SHA testado. Confira a branch e a árvore limpa, inclusive eventuais avisos de permissão do Git.

   ```bash
   git -C /home/daniel/call-commander-hub-dev status --short --branch
   git -C /home/daniel/call-commander-hub-dev rev-parse HEAD
   git -C /home/daniel/call-commander-hub-dev fetch origin feat/diagnostics-center
   git -C /home/daniel/call-commander-hub-dev rev-parse origin/feat/diagnostics-center
   git -C /home/daniel/call-commander-hub-dev status --short --branch
   git -C /home/daniel/call-commander-hub-dev diff --name-only HEAD origin/feat/diagnostics-center
   ```

3. Confirme que a ponta remota é o SHA esperado e que o escopo corresponde ao deploy autorizado. Aplique o fast-forward pelo SHA completo e confirme o resultado.

   ```bash
   git -C /home/daniel/call-commander-hub-dev merge --ff-only <SHA_ESPERADO>
   git -C /home/daniel/call-commander-hub-dev rev-parse HEAD
   git -C /home/daniel/call-commander-hub-dev status --short --branch
   ```

4. No navegador, confira `/auth`, `/copyright` e o destino do link de copyright no rodapé. Valide também o fluxo específico da alteração.

Se a atualização exigir novas dependências, mudanças na execução do Vite ou migração, confirme as etapas com o ambiente DEV antes de aplicar a mudança. Para alterações de código como a do copyright, o fast-forward foi suficiente, sem build remoto ou restart. Caso seja necessário recarregar o frontend, identifique e confirme o processo responsável antes da operação.

## Retorno à versão anterior

Se for necessário desfazer uma alteração já publicada, faça um commit de reversão no clone local (`git revert <SHA_DO_COMMIT>`), valide e publique pela mesma branch. Aplique o novo SHA no DEV com o procedimento acima e verifique novamente as rotas afetadas. Esse retorno não foi executado durante o piloto.
