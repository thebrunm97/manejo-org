// src/components/admin/KnowledgeBaseTab.tsx

import React, { useState } from 'react';
import { DocumentsPanel } from './knowledge/DocumentsPanel';
import { PlaygroundPanel } from './knowledge/PlaygroundPanel';
import { PlaygroundHistory } from './knowledge/PlaygroundHistory';

// Note: Future tabs like RulesEditor and Telemetry will be added here in subsequent phases.
type ActiveTab = 'documents' | 'rules' | 'playground' | 'history' | 'telemetry';

const ABAS: { id: ActiveTab; rotulo: string }[] = [
    { id: 'documents', rotulo: 'Documentos' },
    { id: 'playground', rotulo: 'Testar' },
    { id: 'history', rotulo: 'Histórico' },
];

const KnowledgeBaseTab: React.FC = () => {
    const [activeTab, setActiveTab] = useState<ActiveTab>('documents');

    return (
        <div className="space-y-4 md:space-y-6">
            {/* Header */}
            <div>
                <h2 className="text-xl md:text-2xl font-serif font-bold text-agro-floresta tracking-tight">
                    Base de conhecimento
                </h2>
                <p className="text-sm text-agro-floresta/70 mt-1">
                    Cartilhas e documentos que o assistente usa para responder.
                </p>
            </div>

            {/* Modular Navigation */}
            <div className="grid grid-cols-3 gap-1.5 border-b border-agro-ouro/20 pb-3 md:flex md:items-center md:gap-2 md:pb-4">
                {ABAS.map(({ id, rotulo }) => (
                    <button
                        key={id}
                        type="button"
                        onClick={() => setActiveTab(id)}
                        aria-current={activeTab === id ? 'page' : undefined}
                        className={`min-h-11 min-w-0 rounded-xl px-2 py-2 text-sm font-semibold transition-colors md:px-4 ${
                            activeTab === id
                                ? 'bg-agro-floresta text-agro-ouro shadow-md'
                                : 'text-agro-floresta/70 hover:bg-agro-floresta/5'
                        }`}
                    >
                        {rotulo}
                    </button>
                ))}
            </div>

            {/* Content Area */}
            <div className="md:pt-4">
                {activeTab === 'documents' && <DocumentsPanel />}
                {activeTab === 'playground' && <PlaygroundPanel />}
                {activeTab === 'history' && <PlaygroundHistory />}
                {/* Future components will be rendered here */}
            </div>
        </div>
    );
};

export default KnowledgeBaseTab;
