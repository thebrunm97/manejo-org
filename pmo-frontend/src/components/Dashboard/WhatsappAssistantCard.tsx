import React from 'react';
import { Smartphone, Link, MessageCircle, Wifi, WifiOff, Loader2, Leaf, Wheat, DollarSign, ShoppingCart, PlusCircle } from 'lucide-react';
import { cn } from '../../utils/cn';
import { BotStatus, getEffectiveStatus, fetchRecentBotActivities, BotActivity, formatRelativeTime } from '../../services/botStatusService';
import { formatarTelefone } from '../../utils/formatters';

interface WhatsappAssistantCardProps {
  telefone?: string;
  whatsappStatus: BotStatus | null;
  onConnect: () => void;
  onUnlink: () => void;
  isLoading?: boolean;
}

const WhatsappAssistantCard: React.FC<WhatsappAssistantCardProps> = ({
  telefone,
  whatsappStatus,
  onConnect,
  onUnlink,
  isLoading,
}) => {
  const [activities, setActivities] = React.useState<BotActivity[]>([]);
  const [isFeedLoading, setIsFeedLoading] = React.useState(false);

  const { status: effectiveStatus } = getEffectiveStatus(whatsappStatus);
  const isConnected = !!telefone;

  const loadActivities = React.useCallback(async () => {
    if (!isConnected || !telefone) return;
    setIsFeedLoading(true);
    const data = await fetchRecentBotActivities(telefone);
    setActivities(data);
    setIsFeedLoading(false);
  }, [isConnected, telefone]);

  React.useEffect(() => {
    loadActivities();
    const interval = setInterval(loadActivities, 60000); // 60s polling
    return () => clearInterval(interval);
  }, [loadActivities]);

  const getStatusConfig = () => {
    switch (effectiveStatus) {
      case 'CONNECTED':
        return {
          label: 'ONLINE',
          color: 'bg-emerald-100 text-emerald-700',
          dotColor: 'bg-emerald-500',
          icon: <Wifi size={14} />,
          ping: true,
        };
      case 'WAITING_QR':
        return {
          label: 'AGUARDANDO QR',
          color: 'bg-amber-100 text-amber-700',
          dotColor: 'bg-amber-500',
          icon: <Loader2 size={14} className="animate-spin" />,
          ping: false,
        };
      case 'DISCONNECTED':
      default:
        return {
          label: 'OFFLINE',
          color: 'bg-slate-200 text-slate-800',
          dotColor: 'bg-slate-500',
          icon: <WifiOff size={14} />,
          ping: false,
        };
    }
  };

  const getActivityConfig = (tipo: string) => {
    const t = tipo.toUpperCase();
    if (t === 'ASSISTANT' || t === 'ASSISTANTE' || t === 'BOT') {
      return { icon: <MessageCircle size={12} />, label: 'Assistente', color: 'text-emerald-500' };
    }
    if (t === 'USER' || t === 'USUARIO' || t === 'PRODUTOR' || t === 'VOCE' || t === 'VOCÊ') {
      return { icon: <MessageCircle size={12} />, label: 'Você', color: 'text-slate-400' };
    }
    if (t === 'PLANTIO') return { icon: <PlusCircle size={12} />, label: 'Plantio', color: 'text-emerald-500' };
    if (t === 'COLHEITA') return { icon: <Wheat size={12} />, label: 'Colheita', color: 'text-amber-600' };
    if (t === 'MANEJO') return { icon: <Leaf size={12} />, label: 'Manejo', color: 'text-green-600' };
    if (t === 'VENDA') return { icon: <DollarSign size={12} />, label: 'Venda', color: 'text-blue-600' };
    if (t === 'COMPRA') return { icon: <ShoppingCart size={12} />, label: 'Compra', color: 'text-purple-600' };
    if (t === 'DUVIDA') return { icon: <MessageCircle size={12} />, label: 'Dúvida', color: 'text-slate-600' };
    return { icon: <MessageCircle size={12} />, label: tipo, color: 'text-slate-400' };
  };

  const config = getStatusConfig();

  const handleSpeakWithAssistant = () => {
    const botNumber = import.meta.env.VITE_WHATSAPP_BOT_NUMBER || '553497202727';
    window.open(`https://wa.me/${botNumber}`, '_blank');
  };

  if (isLoading) {
    return <div className="h-full bg-stone-200/60 rounded-2xl animate-pulse border border-stone-200" />;
  }

  return (
    <div className="bg-white rounded-2xl border border-stone-200 p-5 lg:p-6 flex flex-col h-full transition-colors hover:border-stone-400">
      {/* Cabeçalho */}
      <div data-guia="whatsapp" className="flex flex-col gap-4">
        <div className="flex justify-between items-start">
          <div className={cn(
            "p-2.5 rounded-xl border transition-colors",
            isConnected ? "bg-emerald-50 border-emerald-200/70 text-emerald-700" : "bg-stone-100 border-stone-200 text-stone-500"
          )}>
            <Smartphone size={22} />
          </div>
          
          <div className={cn(
            "flex items-center gap-2 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider",
            config.color
          )}>
            <div className="relative flex items-center justify-center">
              <span className={cn("w-2 h-2 rounded-full", config.dotColor)} />
              {config.ping && (
                <span className={cn("absolute w-2 h-2 rounded-full animate-ping opacity-75", config.dotColor)} />
              )}
            </div>
            {config.label}
          </div>
        </div>

        <div>
          <h4 className="font-outfit text-xl font-bold text-stone-900 leading-tight">
            Assistente de I.A.
          </h4>
          <p className="text-sm font-medium text-stone-600 mt-1">
            {formatarTelefone(telefone) || "Vincule seu WhatsApp"}
          </p>
        </div>
      </div>

      {/* Mini-Feed de Atividades */}
      {isConnected && (
        <div className="mt-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">Atividade Recente</span>
            {isFeedLoading && <Loader2 size={12} className="animate-spin text-stone-400" />}
          </div>
          
          <div className="flex flex-col gap-2.5">
            {(activities || []).length > 0 ? (
              (activities || []).map((act) => {
                const actConfig = getActivityConfig(act.tipo);
                return (
                  <div key={act.id} className="flex items-start gap-3">
                    <div className={cn("mt-0.5 p-1 rounded-md bg-stone-100", actConfig.color)}>
                      {actConfig.icon}
                    </div>
                    <div className="flex-1 min-w-0 border-l border-stone-200 pl-3">
                      <p className="text-xs font-semibold text-stone-900 truncate">
                        {act.descricao}
                      </p>
                      <p className="text-[11px] font-medium text-stone-500">
                        {actConfig.label} • {formatRelativeTime(act.created_at)}
                      </p>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs font-medium text-stone-500 italic py-1">
                Aguardando sua primeira interação via WhatsApp.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Action Section */}
      <div className="mt-auto pt-5">
        {!isConnected ? (
          <button
            onClick={onConnect}
            className="w-full min-h-11 flex items-center justify-center gap-2 px-5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-semibold transition-colors"
          >
            <Link size={17} />
            Conectar WhatsApp
          </button>
        ) : (
          <div className="space-y-2">
            <button
              onClick={handleSpeakWithAssistant}
              className="w-full min-h-11 flex items-center justify-center gap-2 px-5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-sm font-semibold transition-colors"
            >
              <MessageCircle size={17} />
              Falar com Assistente
            </button>
            <button
              onClick={onUnlink}
              className="w-full min-h-10 py-1.5 text-xs font-semibold text-stone-500 hover:text-red-700 transition-colors"
            >
              Desconectar Conta
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default WhatsappAssistantCard;
