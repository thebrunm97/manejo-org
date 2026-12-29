/** Estados do Brasil e províncias de Moçambique (código ISO, o mesmo que o assistente grava em propriedades.uf). */
export const ESTADOS: Record<string, string> = {
    AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo',
    GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná',
    PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima',
    SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};

export const PROVINCIAS: Record<string, string> = {
    P: 'Cabo Delgado', MPM: 'Cidade de Maputo', G: 'Gaza', I: 'Inhambane', B: 'Manica', L: 'Maputo (província)', N: 'Nampula', A: 'Niassa',
    S: 'Sofala', T: 'Tete', Q: 'Zambézia',
};

export const paisDaUf = (uf: string): 'BR' | 'MZ' => (uf in PROVINCIAS ? 'MZ' : 'BR');
