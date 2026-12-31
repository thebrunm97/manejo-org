/**
 * Dados do responsável pelos dados (controlador, LGPD art. 5º VI) usados nos
 * Termos de Uso e na Política de Privacidade.
 *
 * Responsável pessoa física, sem CNPJ: a LGPD pede identificar o controlador e
 * dar um canal de contato; CPF e endereço ficam de fora da página (vazios).
 * Campo entre colchetes = ainda não preenchido: enquanto houver algum, as
 * páginas mostram o aviso de versão preliminar.
 *
 * O e-mail é encaminhado (Forward Email, DNS do fyto.io) para a caixa do
 * projeto.
 *
 * TERMOS_VERSAO precisa ser igual à do bot (TERMOS_VERSAO /
 * TermosVersaoPadrao em pmo-bot-go/internal/state/termos.go): é a versão
 * registrada em cada aceite. Mudou o texto de forma relevante, mude a versão
 * nos dois lugares, e todos aceitam de novo.
 */
export const TERMOS_VERSAO = '2026-12-11';

export const CONTROLADOR = {
    nome: 'Bruno Soares',
    documento: '',
    endereco: '',
    email: 'privacidade@fyto.io',
};

export const LEGAL_PRELIMINAR = Object.values(CONTROLADOR).some((v) => v.startsWith('['));

export function dataDaVersao(): string {
    const [ano, mes, dia] = TERMOS_VERSAO.split('-');
    return `${dia}/${mes}/${ano}`;
}
