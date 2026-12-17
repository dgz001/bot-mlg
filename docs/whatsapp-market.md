# Integração Somador MLG — negociações via WhatsApp

O Bot usa a base original Somador MLG (Pink Notebook), projeto `vitidrbvzxjdscdwblhx`. A primeira versão integra empréstimos confirmados: o Bot organiza a mensagem, associa a resposta positiva à proposta exata e o backend faz o lançamento dos dois clubes numa transação idempotente.

## Configuração do runtime

Defina no Render:
- `SOMADOR_SUPABASE_URL=https://vitidrbvzxjdscdwblhx.supabase.co`
- `SOMADOR_SUPABASE_PUBLISHABLE_KEY` — chave publishable ou anon pública do projeto Pink Notebook. Nunca use service_role no processo do Bot.
- `SOMADOR_BOT_TOKEN` — token privado de integração, apenas no gerenciador de segredos.

## Fluxo de empréstimo

A mensagem precisa informar clube de origem (quem envia), jogador, clube de destino (quem recebe) e valor. Duração/data de validade são ignoradas. O Bot exige confirmação positiva vinculada à mensagem e enviada por outro participante. Mais de um confirmador ou campos ambíguos bloqueiam o lançamento.

A Edge Function valida o token e chama `somador_bot_record_loan`. A transação grava:
- clube de origem: `emprestimo_saida` com valor positivo em milhões;
- clube de destino: `emprestimo_entrada` com valor negativo em milhões.

Uma chave SHA-256 por grupo + mensagem da proposta impede lançamentos duplicados, inclusive em novas tentativas após falha de rede. O registro adicional mantém os JIDs, mensagens e IDs dos dois lançamentos para auditoria.

## Cartões de jogadores

O OCR procura nome e semana A–I. A leitura de semana F–I não atribui preço porque a tabela atual de preço em código só tem A–E. Nome/semana incertos ou conflitantes são pendências, nunca palpites financeiros.

## Limites desta fase

O fluxo de empréstimo está preparado. Modelos de compra, venda e troca ainda precisam ser validados com os formulários reais. Registro manual pelo grupo administrativo também não está nesta primeira etapa. Não ativar a integração no Render antes do CI passar, da migração SQL ser aplicada e dos segredos serem configurados.