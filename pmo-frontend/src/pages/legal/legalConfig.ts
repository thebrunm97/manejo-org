/**
 * Dados do responsável pelos dados (controlador, LGPD art. 5º VI) usados nos
 * Termos de Uso e na Política de Privacidade.
 *
 * Os campos entre colchetes AINDA NÃO FORAM PREENCHIDOS: enquanto houver
 * algum, as páginas mostram o aviso de versão preliminar. Preencher antes de
 * ligar TERMOS_EXIGIR_ACEITE no bot.
 *
 * TERMOS_VERSAO precisa ser igual à do bot (TERMOS_VERSAO /
 * TermosVersaoPadrao em pmo-bot-go/internal/state/termos.go): é a versão
 * registrada em cada aceite. Mudou o texto de forma relevante, mude a versão
 * nos dois lugares, e todos aceitam de novo.
 */
export const TERMOS_VERSAO = '2026-12-11';

export const CONTROLADOR = {
    nome: '[NOME OU RAZÃO SOCIAL DO RESPONSÁVEL]',
    documento: '[CPF OU CNPJ]',
    endereco: '[ENDEREÇO PARA CORRESPONDÊNCIA]',
    email: 'contato@manejo.org',
};

export const LEGAL_PRELIMINAR = Object.values(CONTROLADOR).some((v) => v.startsWith('['));

export function dataDaVersao(): string {
    const [ano, mes, dia] = TERMOS_VERSAO.split('-');
    return `${dia}/${mes}/${ano}`;
}
