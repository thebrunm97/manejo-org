// src/pages/DashboardPage.tsx

import { diaLocal } from '../utils/datas';
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ProductTour } from "../components/Common/ProductTour";
import ProfileIncompleteAlert from "../components/Common/ProfileIncompleteAlert";
import { useAuth } from "../context/AuthContext";

import HarvestDashboard from "../components/Dashboard/HarvestDashboard";
import IconeClima from "../components/Dashboard/IconeClima";
import SemPrevisao, { type SituacaoDoClima } from "../components/Dashboard/SemPrevisao";
import PlanoAtualCard from "../components/Dashboard/PlanoAtualCard";
import ManualRecordDialog from "../components/Dashboard/ManualRecordDialog";
import WhatsappConnectDialog from "../components/Dashboard/WhatsappConnectDialog";
import WhatsappAssistantCard from "../components/Dashboard/WhatsappAssistantCard";
import {
  Plus,
  Settings,
  MapPin,
} from "lucide-react";

import { useDashboardLogic } from "../hooks/dashboard/useDashboardLogic";
import { WeatherData } from "../services/weatherService";
import { unlinkWhatsapp } from "../services/whatsappService";
import {
  obterSaudacao,
} from "../utils/formatters";

// Weather Widget (Real integration via Supabase)
const WeatherWidget: React.FC<{
  weather: WeatherData | null;
  situacao: SituacaoDoClima;
}> = ({ weather, situacao }) => {
  if (!weather) return <SemPrevisao situacao={situacao} />;

  const { current, forecast } = weather;
  const temp = Math.round(current.temperature);
  const humidity = current.humidity;
  
  const hojeLocal = diaLocal();
  const RAIN_CHANCE_THRESHOLD = 5;

  const isWeatherStale = !forecast || !forecast.some((f: any) => f.date === hojeLocal);
  const lastUpdatedAt = weather.atualizadoEm
    ? new Date(weather.atualizadoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : 'desconhecida';

  const diasSemana = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

  const forecastList = [0, 1, 2].map((offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    const dateStr = diaLocal(d);
    const f = (forecast || []).find((item: any) => item.date === dateStr);
    
    const dayStr = offset === 0 ? "Hoje" : offset === 1 ? "Amanhã" : diasSemana[d.getDay()];

    if (!f) return { day: dayStr, min: null, max: null, rain: null, condicao: null };

    const chance = f.day.daily_chance_of_rain;
    return {
      day: dayStr,
      min: Math.round(f.day.mintemp_c),
      max: Math.round(f.day.maxtemp_c),
      rain: (chance >= RAIN_CHANCE_THRESHOLD) ? `${chance}%` : null,
      condicao: f.day.condition?.text as string | undefined
    };
  });

  return (
    <div className="flex flex-col h-full col-span-1 xl:col-span-2">
      {isWeatherStale && (
        <div className="flex items-center gap-2 mb-3 px-4 py-2 bg-amber-50 border border-amber-200 rounded-2xl text-xs font-bold text-amber-800">
          <span className="flex h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
          Dados desatualizados. Última atualização: {lastUpdatedAt}
        </div>
      )}

      <div className="rounded-2xl p-5 lg:p-6 bg-gradient-to-br from-cyan-50/70 to-white border border-stone-200 relative overflow-hidden flex flex-col xl:flex-row flex-1 min-h-[220px] transition-colors hover:border-stone-400">
        <div className="flex-1 flex flex-col justify-between pr-0 xl:pr-8 border-b xl:border-b-0 border-stone-200/80 pb-5 xl:pb-0 mb-5 xl:mb-0 xl:border-r">
          <div className="flex justify-between items-start mb-5">
            <div>
              <h3 className="font-outfit text-5xl font-bold text-stone-900 tracking-tight">{temp}°C</h3>
              <div className="flex items-center gap-1.5 mt-2 text-emerald-800 font-semibold bg-emerald-50 border border-emerald-200/70 w-fit px-2.5 py-1 rounded-lg">
                <MapPin size={14} />
                <span className="text-[11px] font-bold uppercase tracking-wider">Na propriedade</span>
              </div>
            </div>
            <div className="flex flex-col items-end text-right text-sm font-semibold text-stone-700">
              <IconeClima condicao={current.conditionText} className="w-14 h-14" />
              <span aria-hidden>{current.conditionText}</span>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500">Umidade</span>
              <span className="text-base font-bold text-stone-900">{humidity}%</span>
            </div>
          </div>
        </div>
        
        <div className="flex-1 flex flex-col justify-between pl-0 xl:pl-8">
          <div className="grid grid-cols-3 gap-2">
            {forecastList.map((f, i) => (
              <div key={i} className="text-center p-2 rounded-xl hover:bg-white/80 transition-colors">
                <span className="block text-[11px] font-semibold uppercase text-stone-600 mb-1">{f.day}</span>
                {f.max === null ? <div className="text-xs text-stone-500">sem previsão</div> : <>
                  <IconeClima condicao={f.condicao} className="w-8 h-8 mx-auto mb-1" />
                  <div className="text-sm font-bold text-stone-900">{f.max}° <span className="font-medium text-stone-500">{f.min}°</span></div>
                </>}
                {f.rain && <span className="text-xs font-semibold text-sky-700">{f.rain} de chuva</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  
  const {
    weather,
    weatherStatus,
    harvestStats,
    recentActivities,
    pmoName,
    pmoVersion,
    userProfile,
    whatsappStatus,
    isLoading,
    dataError,
    refreshDashboard,
  } = useDashboardLogic();

  const [openRecordDialog, setOpenRecordDialog] = useState(false);
  const [recordToEdit, setRecordToEdit] = useState<any>(null);
  const [openWhatsappDialog, setOpenWhatsappDialog] = useState(false);

  const hoje = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="py-2 sm:p-4 lg:p-6 max-w-[1600px] mx-auto min-h-screen bg-slate-50">
      <ProfileIncompleteAlert show={!userProfile?.telefone} />
      <ProductTour ready={!isLoading} />
      
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-8">
        <div data-guia="boas-vindas" className="space-y-1">
          <h2 className="font-outfit text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight">
            {obterSaudacao()}, <span className="text-emerald-700">{profile?.nome?.split(' ')[0] || 'Produtor'}</span>!
          </h2>
          <p className="text-sm text-stone-600 font-medium first-letter:uppercase">{hoje}</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex">
          <button type="button" onClick={() => navigate("/planos")} className="flex min-h-11 items-center justify-center gap-2 px-3 py-2 text-left leading-tight sm:px-4 rounded-lg border border-stone-300 bg-white text-sm text-stone-800 font-semibold hover:bg-stone-100 transition-colors">
            <Settings size={17} /> Gerenciar Planos
          </button>
          <button data-guia="novo-registro" onClick={() => { setRecordToEdit(null); setOpenRecordDialog(true); }} type="button" className="flex min-h-11 items-center justify-center gap-2 px-3 py-2 text-left leading-tight sm:px-5 rounded-lg bg-emerald-700 text-sm text-white font-semibold hover:bg-emerald-800 transition-colors">
            <Plus size={18} /> Novo Registro
          </button>
        </div>
      </div>

      {dataError && <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700">{dataError}</div>}

      {isLoading ? (
        <div className="h-64 bg-stone-200/60 rounded-2xl animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 mb-8 w-full">
          <PlanoAtualCard nomePlano={pmoName} versao={pmoVersion || 1} status="Em andamento" onVer={() => navigate("/caderno")} onEditar={() => navigate("/planos")} />
          <WeatherWidget weather={weather} situacao={weatherStatus} />

          <WhatsappAssistantCard
            telefone={userProfile?.telefone}
            whatsappStatus={whatsappStatus as any}
            onConnect={() => setOpenWhatsappDialog(true)}
            onUnlink={async () => {
              if (window.confirm("Desconectar WhatsApp?")) {
                await unlinkWhatsapp(user?.id || "");
                refreshDashboard();
              }
            }}
          />

          <div className="col-span-1 md:col-span-2 xl:col-span-2">
            <HarvestDashboard harvestStats={harvestStats || {}} recentActivity={recentActivities || []} onEditRecord={(record) => { setRecordToEdit(record); setOpenRecordDialog(true); }} />
          </div>
        </div>
      )}

      <ManualRecordDialog open={openRecordDialog} recordToEdit={recordToEdit} onClose={() => setOpenRecordDialog(false)} onRecordSaved={refreshDashboard} />
      <WhatsappConnectDialog open={openWhatsappDialog} onClose={() => setOpenWhatsappDialog(false)} userId={user?.id || ""} onSuccess={refreshDashboard} />
    </div>
  );
};

export default DashboardPage;
