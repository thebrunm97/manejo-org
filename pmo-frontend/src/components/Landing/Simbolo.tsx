import React from 'react';

// A folha da logo, sem o nome embaixo: recorta o círculo do próprio ícone do app,
// que fica no alto da imagem (centro em 50% da largura e 39,5% da altura).
const Simbolo: React.FC<{ className?: string }> = ({ className = '' }) => (
    <span
        aria-hidden
        className={`shrink-0 rounded-full bg-white bg-no-repeat ${className}`}
        style={{ backgroundImage: 'url(/icon-192x192.png)', backgroundSize: '175%', backgroundPosition: '50% 25.4%' }}
    />
);

export default Simbolo;
