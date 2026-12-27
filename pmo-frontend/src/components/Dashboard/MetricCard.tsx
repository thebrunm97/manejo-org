import React, { ReactNode } from 'react';
import { Scale } from 'lucide-react';

interface MetricCardProps {
    icon?: ReactNode;
    value: string;
    unit: string;
    label: string;
    extraUnits?: string | null;
}

const MetricCard: React.FC<MetricCardProps> = ({
    icon,
    value,
    unit,
    label,
    extraUnits,
}) => {
    return (
        <div className="bg-white rounded-2xl border border-stone-200 p-5 transition-colors hover:border-stone-400 flex flex-col gap-2">
            {/* Icon container */}
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700">
                {icon || <Scale size={20} />}
            </div>

            {/* Value + Unit */}
            <div className="mt-2">
                <div className="font-outfit text-3xl font-bold text-stone-900 leading-none tracking-tight">
                    {value}
                    <span className="font-sans text-sm font-semibold text-stone-600 ml-1">
                        {unit}
                    </span>
                </div>

                {/* Extra units (e.g., "+ 30 maço") */}
                {extraUnits && (
                    <p className="text-xs text-stone-600 font-semibold mt-1.5 block">
                        + {extraUnits}
                    </p>
                )}
            </div>

            {/* Label */}
            <p className="text-xs font-semibold text-stone-600 uppercase tracking-wider whitespace-nowrap overflow-hidden text-ellipsis mt-1">
                {label}
            </p>
        </div>
    );
};

export default MetricCard;
