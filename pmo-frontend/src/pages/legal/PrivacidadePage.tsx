import React from 'react';
import { Link } from 'react-router-dom';
import LegalLayout from './LegalLayout';
import { CONTROLADOR } from './legalConfig';

/**
 * Política de Privacidade (LGPD, auditoria do piloto pago, B5).
 *
 * A lista de fornecedores reflete o que o código usa de fato (bot em Go e
 * site); quem incluir um fornecedor novo que recebe dado pessoal precisa
 * atualizar esta página e subir a versão em legalConfig.ts e no bot.
 */
const PrivacidadePage: React.FC = () => (
    <LegalLayout titulo="Política de Privacidade">
        <p>
            Esta política explica quais dados o ManejoORG coleta quando você usa o assistente pelo WhatsApp
            ou o site, para que eles servem, com quem são compartilhados e quais são os seus direitos. Ela
            segue a Lei Geral de Proteção de Dados (Lei nº 13.709/2018, a LGPD).
        </p>

        <h2>1. Quem é o responsável</h2>
        <p>
            O responsável pelo tratamento dos seus dados (controlador) é{' '}
            {[CONTROLADOR.nome, CONTROLADOR.documento, CONTROLADOR.endereco].filter(Boolean).join(', ')}, que mantém o
            ManejoORG. Para qualquer assunto sobre os seus dados, escreva para{' '}
            <a href={`mailto:${CONTROLADOR.email}`}>{CONTROLADOR.email}</a>.
        </p>

        <h2>2. Que dados coletamos</h2>
        <ul>
            <li><strong>Identificação e contato:</strong> nome, número de WhatsApp e, se você criar conta no site, e-mail.</li>
            <li><strong>Mensagens:</strong> textos, áudios e fotos que você manda ao assistente, e as respostas dele.</li>
            <li><strong>Voz:</strong> os áudios contêm a sua voz. Eles são usados só para virar texto (transcrição).</li>
            <li><strong>Propriedade e produção:</strong> nome e localização da propriedade, desenho dos talhões, plantios, manejos, insumos, colheitas, vendas e despesas que você registra, e o seu Plano de Manejo Orgânico (PMO).</li>
            <li><strong>Uso do sistema:</strong> registros técnicos de funcionamento e erros, para manter o serviço no ar e corrigir falhas.</li>
        </ul>

        <h2>3. Para que usamos</h2>
        <ul>
            <li>Registrar o seu caderno de campo e montar o seu PMO, que é o motivo de o serviço existir (execução do contrato, LGPD art. 7º, V).</li>
            <li>Guardar os registros de produção orgânica pelo prazo que a certificação exige (cumprimento de obrigação legal, art. 7º, II; Portaria MAPA nº 52/2021).</li>
            <li>Responder às suas perguntas técnicas e mostrar previsão do tempo para a sua localização.</li>
            <li>Se você participa de uma organização (cooperativa, associação, OPAC ou OCS) que contratou o serviço, permitir que a coordenação dela veja e exporte os registros das propriedades vinculadas.</li>
            <li>Manter a segurança do sistema e corrigir erros.</li>
        </ul>
        <p>Não vendemos seus dados e não os usamos para publicidade.</p>

        <h2>4. Com quem compartilhamos</h2>
        <p>Para funcionar, o serviço usa empresas que tratam dados em nosso nome (operadores):</p>
        <ul>
            <li><strong>Meta (WhatsApp):</strong> entrega das mensagens entre você e o assistente.</li>
            <li><strong>Groq:</strong> transcrição dos áudios em texto.</li>
            <li><strong>Google (Gemini) e OpenRouter:</strong> inteligência artificial que lê as fotos e interpreta as mensagens já em texto para registrar as atividades e responder perguntas.</li>
            <li><strong>Supabase:</strong> banco de dados onde os registros ficam guardados.</li>
            <li><strong>Hostinger:</strong> servidor onde o assistente roda.</li>
            <li><strong>Google Drive:</strong> cópia de segurança diária do banco, cifrada antes de sair do nosso servidor.</li>
            <li><strong>Open-Meteo e serviços de mapas:</strong> recebem a localização da propriedade para previsão do tempo e imagens de satélite, sem o seu nome.</li>
            <li><strong>Sentry:</strong> relatórios de erro do site. A gravação da sua sessão no site só acontece se você aceitar no aviso que aparece lá.</li>
        </ul>
        <p>
            Alguns desses fornecedores ficam fora do Brasil, o que é uma transferência internacional de dados
            (LGPD art. 33). Escolhemos fornecedores que se comprometem contratualmente com a proteção dos dados.
        </p>
        <p>
            Também podemos compartilhar dados quando a lei ou uma autoridade exigir, ou com a certificadora ou
            organização de controle social quando você pedir.
        </p>

        <h2>5. Por quanto tempo guardamos</h2>
        <ul>
            <li>Registros do caderno de campo, PMO e documentos de rastreabilidade: pelo menos 3 anos, como exige a regulamentação da produção orgânica.</li>
            <li>Conversas e áudios: pelo tempo necessário para o serviço funcionar. Os áudios não são mandados para a inteligência artificial; só o texto transcrito é.</li>
            <li>Fotos: são enviadas à inteligência artificial para leitura. Guardamos o texto lido, não a imagem.</li>
            <li>Cópias de segurança: 30 dias.</li>
        </ul>
        <p>Depois disso, os dados são apagados ou anonimizados.</p>

        <h2>6. Seus direitos</h2>
        <p>Você pode, a qualquer momento e sem custo:</p>
        <ul>
            <li>saber se tratamos dados seus e receber uma cópia deles;</li>
            <li>corrigir dados errados ou desatualizados;</li>
            <li>pedir a portabilidade, a anonimização, o bloqueio ou a eliminação de dados desnecessários;</li>
            <li>saber com quem compartilhamos seus dados;</li>
            <li>retirar o seu consentimento e pedir que os dados tratados com base nele sejam apagados, sabendo que os registros que a certificação obriga a guardar continuam pelo prazo legal.</li>
        </ul>
        <p>
            Para exercer esses direitos, escreva para <a href={`mailto:${CONTROLADOR.email}`}>{CONTROLADOR.email}</a>.
            Respondemos em até 15 dias. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).
        </p>

        <h2>7. Segurança</h2>
        <p>
            O acesso aos dados é restrito por conta e por propriedade: cada produtor vê só o que é seu, e a
            coordenação de uma organização vê só as propriedades vinculadas a ela. As conexões são cifradas, e as
            cópias de segurança também. Se acontecer um incidente que possa trazer risco a você, avisaremos você e
            a ANPD.
        </p>

        <h2>8. Produtores de Moçambique</h2>
        <p>
            Para quem usa o serviço a partir de Moçambique, valem também as regras de proteção de dados de
            Moçambique, e os mesmos direitos acima podem ser pedidos pelo mesmo contato.
        </p>

        <h2>9. Mudanças nesta política</h2>
        <p>
            Se esta política mudar de forma importante, o assistente vai pedir o seu aceite de novo antes de
            continuar. As condições de uso do serviço estão nos <Link to="/termos">Termos de Uso</Link>.
        </p>
    </LegalLayout>
);

export default PrivacidadePage;
