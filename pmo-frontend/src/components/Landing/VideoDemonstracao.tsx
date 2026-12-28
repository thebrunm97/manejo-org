import React, { useState } from 'react';

// Em pé no celular, deitado no computador. Só baixa quando a pessoa aperta o play.
// Os vídeos saem de marketing-videos (Reel-demo-site e Reel-demo-site-deitado).
const VideoDemonstracao: React.FC = () => {
    const [largo] = useState(() => window.matchMedia?.('(min-width: 768px)').matches ?? false);
    const arquivo = largo ? '/video/demo-computador' : '/video/demo-celular';

    return (
        <video
            controls
            playsInline
            preload="none"
            poster={`${arquivo}.jpg`}
            src={`${arquivo}.mp4`}
            width={largo ? 1280 : 720}
            height={largo ? 720 : 1280}
            aria-label="Demonstração do ManejoORG: da mensagem no WhatsApp ao caderno de campo"
            className="block w-full h-auto max-h-[85vh] object-contain rounded-xl bg-agro-floresta"
        />
    );
};

export default VideoDemonstracao;
