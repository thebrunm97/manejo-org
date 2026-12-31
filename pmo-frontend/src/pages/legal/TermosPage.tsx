import React from 'react';
import { Link } from 'react-router-dom';
import LegalLayout from './LegalLayout';
import { CONTROLADOR } from './legalConfig';

/** Termos de Uso (LGPD e contrato de uso; auditoria do piloto pago, B5). */
const TermosPage: React.FC = () => (
    <LegalLayout titulo="Termos de Uso">
        <p>
            Estes termos são as regras para usar o ManejoORG: o assistente pelo WhatsApp e o site. Ao responder
            "ACEITO" ao assistente, ou ao criar conta no site, você concorda com eles e com a{' '}
            <Link to="/privacidade">Política de Privacidade</Link>.
        </p>

        <h2>1. O serviço</h2>
        <p>
            O ManejoORG ajuda produtores a registrar o caderno de campo, montar o Plano de Manejo Orgânico (PMO) e
            tirar dúvidas técnicas, por mensagens de texto e áudio. Ele é prestado por{' '}
            {[CONTROLADOR.nome, CONTROLADOR.documento].filter(Boolean).join(', ')}.
        </p>

        <h2>2. Sua conta</h2>
        <ul>
            <li>A conta é pessoal e ligada ao seu número de WhatsApp. Avise se trocar de número ou perder o aparelho.</li>
            <li>Você é responsável pelas informações que registra e por mantê-las corretas.</li>
            <li>Se você participa de uma organização (cooperativa, associação, OPAC ou OCS) que contratou o serviço, a coordenação dela pode ver e exportar os registros das propriedades vinculadas à organização.</li>
        </ul>

        <h2>3. Inteligência artificial e conferência dos registros</h2>
        <p>
            O assistente usa inteligência artificial para entender as mensagens e transformar em registros. Ela
            pode errar. Antes de gravar algo importante, o assistente mostra um resumo para você confirmar; confira
            sempre. Os registros e o PMO servem de apoio, mas a responsabilidade pelo que é apresentado à
            certificadora ou à organização de controle social continua sendo do produtor.
        </p>
        <p>
            As orientações técnicas do assistente são informativas e não substituem a avaliação de um agrônomo ou
            técnico que conheça a sua propriedade, nem as normas da produção orgânica.
        </p>

        <h2>4. Uso correto</h2>
        <p>Não é permitido usar o serviço para:</p>
        <ul>
            <li>registrar informação falsa para obter certificação ou enganar compradores;</li>
            <li>tentar acessar dados de outros produtores ou atrapalhar o funcionamento do sistema;</li>
            <li>enviar conteúdo ilegal, ofensivo ou que não tenha relação com a produção.</li>
        </ul>
        <p>Nesses casos a conta pode ser suspensa.</p>

        <h2>5. Disponibilidade</h2>
        <p>
            Trabalhamos para manter o serviço sempre no ar e fazemos cópia de segurança diária dos dados, mas ele
            depende do WhatsApp, da internet e de outros fornecedores, e pode ficar indisponível de vez em quando.
            Se algo importante não for registrado, mande de novo ou registre pelo site.
        </p>

        <h2>6. Seus dados</h2>
        <p>
            Os registros que você faz são seus. Você pode pedir uma cópia ou a exclusão a qualquer momento, nos
            termos da <Link to="/privacidade">Política de Privacidade</Link>, respeitados os prazos que a
            certificação orgânica obriga a guardar.
        </p>

        <h2>7. Encerramento</h2>
        <p>
            Você pode parar de usar o serviço quando quiser e pedir o encerramento da conta pelo contato abaixo.
            Podemos encerrar o serviço com aviso prévio de 30 dias, com prazo para você exportar seus dados.
        </p>

        <h2>8. Mudanças nos termos</h2>
        <p>
            Se estes termos mudarem de forma importante, o assistente vai pedir o seu aceite de novo antes de
            continuar.
        </p>

        <h2>9. Contato</h2>
        <p>
            Dúvidas sobre estes termos: <a href={`mailto:${CONTROLADOR.email}`}>{CONTROLADOR.email}</a>.
        </p>
    </LegalLayout>
);

export default TermosPage;
