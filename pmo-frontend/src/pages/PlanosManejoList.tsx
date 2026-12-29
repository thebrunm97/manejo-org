/**
 * @file PlanosManejoList.tsx
 * @description View para listagem de PMOs (Planos de ManejoOrg).
 *
 * ✅ REFACTORED: Toda lógica extraída para usePlanosListLogic hook.
 * ✅ Sestilo: Tailwind CSS (SaaS Moderno).
 */

import React, { useState } from "react";
import { useNavigate } from "react-router-dom";

// Hook com toda a lógica
import { usePlanosListLogic } from "../hooks/pmo/usePlanosListLogic";
import { useAuthProfile } from "../context/AuthProfileContext";

// Domain Types
import type { PmoListItem } from "../domain/pmo/pmoTypes";

// Ícones (Lucide)
import {
  Plus,
  FileText,
  CheckCircle,
  Hourglass,
  Edit,
  AlertCircle,
  Trash2,
  BookOpen,
  Power,
  FileQuestion,
  ShieldAlert,
  Settings,
} from "lucide-react";
import { ProductTour } from '../components/Common/ProductTour';

// ==================================================================
// ||                    COMPONENTS HELPERS                        ||
// ==================================================================

const Spinner = ({
  size = "small",
  color = "border-emerald-700",
}: {
  size?: "small" | "medium";
  color?: string;
}) => {
  const dim = size === "small" ? "h-4 w-4" : "h-8 w-8";
  return (
    <div
      className={`animate-spin rounded-full ${dim} border-b-2 ${color}`}
    ></div>
  );
};

// ==================================================================
// ||                    CARD COMPONENT                            ||
// ==================================================================

interface PmoCardProps {
  pmo: PmoListItem;
  isActive: boolean;
  isActivating: boolean;
  isDeleting: boolean;
  onActivate: (pmoId: string) => void;
  onDelete: (pmo: PmoListItem) => void;
}

const PmoCard: React.FC<PmoCardProps> = ({
  pmo,
  isActive,
  isActivating,
  isDeleting,
  onActivate,
  onDelete,
}) => {
  const navigate = useNavigate();

  const statusConfig: Record<
    string,
    { label: string; bg: string; text: string; icon: React.ElementType }
  > = {
    RASCUNHO: {
      label: "Rascunho",
      bg: "bg-stone-100",
      text: "text-stone-700",
      icon: Edit,
    },
    CONCLUÍDO: {
      label: "Concluído",
      bg: "bg-sky-50",
      text: "text-sky-800",
      icon: Hourglass,
    },
    APROVADO: {
      label: "Aprovado",
      bg: "bg-emerald-50",
      text: "text-emerald-800",
      icon: CheckCircle,
    },
    REPROVADO: {
      label: "Reprovado",
      bg: "bg-red-50",
      text: "text-red-700",
      icon: AlertCircle,
    },
  };
  const currentStatus = statusConfig[pmo.status] || statusConfig["RASCUNHO"];
  const StatusIcon = currentStatus.icon;

  // Actions disabled
  const isBusy = isActivating || isDeleting;

  return (
    <div
      className={`
            bg-white rounded-2xl border border-stone-200 p-5
            hover:border-stone-400 transition-colors
            flex flex-col h-full min-w-0
            ${isActive ? "ring-2 ring-emerald-700 border-emerald-700" : ""}
            ${isBusy ? "opacity-70 pointer-events-none" : ""}
        `}
    >
      {/* Header: Icon + Title + Status */}
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`
                        p-2.5 rounded-xl flex-shrink-0 border
                        ${isActive ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-stone-100 border-stone-200 text-stone-500"}
                    `}
          >
            <FileText size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <h3
              className="font-outfit text-lg font-bold text-stone-900 truncate pr-2"
              title={pmo.nome_identificador}
            >
              {pmo.nome_identificador}
            </h3>
            <p className="text-sm text-stone-600">Versão {pmo.version || "1"}</p>
          </div>
        </div>
      </div>

      {/* Badges / Info */}
      <div className="mb-4 space-y-2">
        {isActive && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
            ✓ ATIVO NO ZAP
          </span>
        )}

        <div className="flex">
          <span
            className={`
                        inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border
                        ${currentStatus.bg} ${currentStatus.text} border-transparent
                    `}
          >
            <StatusIcon size={12} />
            {currentStatus.label}
          </span>
        </div>
      </div>

      {/* Date */}
      <div className="mt-auto">
        <p className="text-xs text-stone-500 mb-3 pt-3 border-t border-stone-200">
          Criado em: {new Date(pmo.created_at).toLocaleDateString("pt-BR")}
        </p>

        {/* Actions Footer */}
        <div className="flex items-center gap-1.5 pt-1">
          {/* Primary Actions */}
          <button
            onClick={() => navigate(`/pmo/${pmo.id}/editar?aba=caderno`)}
            className="flex h-10 w-10 items-center justify-center text-stone-600 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors"
            title="Abrir Caderno de Campo"
            disabled={isBusy}
          >
            <BookOpen size={19} />
          </button>

          <button
            data-guia="planos-ativar"
            onClick={() => onActivate(pmo.id)}
            className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors ${isActive
                ? "text-emerald-700 cursor-default"
                : "text-stone-500 hover:text-emerald-700 hover:bg-emerald-50"
              }`}
            title={isActive ? "Plano Ativo" : "Ativar no WhatsApp"}
            disabled={isActive || isBusy}
          >
            {isActivating ? <Spinner /> : <Power size={19} />}
          </button>

          <div className="flex-1"></div>

          {/* Secondary Actions */}
          <button
            data-guia="planos-editar"
            onClick={() => navigate(`/pmo/${pmo.id}/editar`)}
            className="flex h-10 w-10 items-center justify-center text-stone-700 hover:text-emerald-800 hover:bg-stone-100 rounded-lg transition-colors"
            title="Editar Plano"
            disabled={isBusy}
          >
            <Edit size={19} />
          </button>

          <button
            onClick={() => onDelete(pmo)}
            className="flex h-10 w-10 items-center justify-center text-stone-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
            title="Excluir Plano"
            disabled={isBusy}
          >
            {isDeleting ? (
              <Spinner color="border-red-600" />
            ) : (
              <Trash2 size={19} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

// ==================================================================
// ||                    PAGE COMPONENT                            ||
// ==================================================================

const PlanosManejoList: React.FC = () => {
  const navigate = useNavigate();

  // Hook Data
  const {
    pmos,
    activePmoId,
    listLoading,
    activatingId,
    deletingId,
    handleActivatePmo,
    handleDeletePmo,
  } = usePlanosListLogic();

  const { currentPropriedade } = useAuthProfile();

  // Regra de Negócio: Ocultar para Convencional
  const isConvencional = currentPropriedade?.modalidade_predominante === 'CONVENCIONAL';

  // Local State (Modal)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [pmoToDelete, setPmoToDelete] = useState<PmoListItem | null>(null);

  const handleOpenDeleteDialog = (pmo: PmoListItem) => {
    setPmoToDelete(pmo);
    setDeleteDialogOpen(true);
  };

  const handleCloseDeleteDialog = () => {
    setDeleteDialogOpen(false);
    setPmoToDelete(null);
  };

  const handleConfirmDelete = async () => {
    if (pmoToDelete) {
      await handleDeletePmo(pmoToDelete.id);
    }
    handleCloseDeleteDialog();
  };

  // Removed early return for listLoading to allow the header to render before the skeletons

  return (
    <div className="p-4 md:p-8 min-h-full pb-20">
      <ProductTour tela="planos" ready={!listLoading} />
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-8">
        <div>
          <h1 className="font-outfit text-2xl md:text-3xl font-bold text-stone-900 tracking-tight">
            Gerenciar Planos
          </h1>
          <p className="text-stone-600 text-sm mt-1">
            Visualize, edite ou crie novos planos digitais.
          </p>
        </div>
        {!isConvencional && (
          <button
            data-guia="planos-novo"
            onClick={() => navigate("/pmo/novo")}
            className="
                          inline-flex min-h-11 items-center justify-center gap-2 
                          px-4 rounded-lg 
                          bg-emerald-700 hover:bg-emerald-800 
                          text-white text-sm font-semibold transition-colors
                          w-full md:w-auto
                      "
          >
            <Plus size={18} />
            Novo Plano
          </button>
        )}
      </div>

      {/* List */}
      {isConvencional ? (
        // Blocked State for Conventional
        <div className="flex flex-col items-center justify-center py-16 px-6 bg-white border-2 border-dashed border-stone-300 rounded-2xl text-center">
          <div className="w-16 h-16 bg-amber-50 rounded-2xl flex items-center justify-center mb-5 border border-amber-200">
            <ShieldAlert className="h-8 w-8 text-amber-600" />
          </div>
          <h2 className="font-outfit text-xl sm:text-2xl font-bold text-stone-900 mb-3">
            Recurso Exclusivo
          </h2>
          <p className="text-stone-600 text-sm max-w-lg mx-auto leading-relaxed mb-6">
            O <strong>Plano de ManejoOrg (PMO)</strong> é uma ferramenta essencial para propriedades em transição agroecológica, certificação orgânica ou produção sustentável.
            <br />
            Sua propriedade atual está configurada na modalidade <strong>Convencional</strong>.
          </p>
          <button
            data-guia="planos-bloqueado"
            onClick={() => navigate("/propriedade")}
            className="inline-flex min-h-11 items-center gap-2 px-5 bg-white border border-stone-300 text-stone-800 rounded-lg hover:bg-stone-100 text-sm font-semibold transition-colors"
          >
            <Settings size={18} className="text-stone-500" />
            Configurações da Propriedade
          </button>
        </div>
      ) : listLoading ? (
        /* ---------------- SKELETON LOADER ---------------- */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-5 w-full min-w-0 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="bg-white rounded-2xl border border-stone-200 p-5 h-[200px] flex flex-col"
            >
              <div className="flex items-start gap-3 mb-4">
                <div className="w-11 h-11 bg-stone-200 rounded-xl flex-shrink-0"></div>
                <div className="flex-1">
                  <div className="h-5 bg-stone-200 rounded w-3/4 mb-2"></div>
                  <div className="h-3 bg-stone-200 rounded w-1/4"></div>
                </div>
              </div>
              <div className="h-4 bg-stone-200 rounded w-1/3 mb-4"></div>
              <div className="mt-auto flex gap-2">
                <div className="h-8 w-8 bg-stone-200 rounded-lg"></div>
                <div className="h-8 w-8 bg-stone-200 rounded-lg"></div>
              </div>
            </div>
          ))}
        </div>
      ) : pmos.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-5 w-full min-w-0">
          {pmos.map((pmo) => (
            <PmoCard
              key={pmo.id}
              pmo={pmo}
              isActive={activePmoId === pmo.id}
              isActivating={activatingId === pmo.id}
              isDeleting={deletingId === pmo.id}
              onActivate={handleActivatePmo}
              onDelete={handleOpenDeleteDialog}
            />
          ))}
        </div>
      ) : (
        // Empty State
        <div className="text-center py-14 px-4 border-2 border-dashed border-stone-300 rounded-2xl bg-white">
          <div className="mx-auto flex items-center justify-center h-14 w-14 rounded-2xl bg-stone-100 mb-4">
            <FileQuestion className="h-7 w-7 text-stone-400" />
          </div>
          <h3 data-guia="planos-vazio" className="font-outfit text-lg font-bold text-stone-900">
            Nenhum plano encontrado
          </h3>
          <p className="mt-1 text-sm text-stone-600 max-w-sm mx-auto">
            Você ainda não tem nenhum Plano de ManejoOrg cadastrado.
          </p>
          <div className="mt-5">
            <button
              onClick={() => navigate("/pmo/novo")}
              className="inline-flex min-h-11 items-center gap-2 px-5 border border-stone-300 text-stone-800 bg-white rounded-lg hover:bg-stone-100 text-sm font-semibold transition-colors"
            >
              <Plus size={18} className="text-emerald-700" />
              Criar meu primeiro plano
            </button>
          </div>
        </div>
      )}

      {/* Delete Modal (Native-ish Tailwind) */}
      {deleteDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl border border-stone-200 shadow-xl w-full max-w-md p-6">
            <h3 className="font-outfit text-lg font-bold text-stone-900 mb-2">
              Confirmar Exclusão
            </h3>
            <p className="text-sm text-stone-600 mb-6">
              Tem certeza que deseja excluir{" "}
              <strong className="text-stone-900">"{pmoToDelete?.nome_identificador}"</strong>?
              <br />
              <span className="text-sm text-red-600 mt-1 block">
                Esta ação não pode ser desfeita.
              </span>
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={handleCloseDeleteDialog}
                className="min-h-11 px-4 rounded-lg text-sm text-stone-800 bg-white border border-stone-300 hover:bg-stone-100 font-semibold transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmDelete}
                className="min-h-11 px-4 rounded-lg text-sm text-white bg-red-600 hover:bg-red-700 font-semibold transition-colors"
              >
                Excluir Permanentemente
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PlanosManejoList;
